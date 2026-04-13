"""
Flask REST API for Face Authentication System.
Provides endpoints for user registration, authentication, and management.
"""

import os
import sys
import base64
import numpy as np
import threading
from datetime import datetime
from flask import Flask, request, jsonify
from flask_cors import CORS
from io import BytesIO
from PIL import Image
import cv2
from facenet_pytorch import MTCNN

# Add parent directory to path for imports
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from database import Database
from extension_db import ExtensionDatabase
from face_recognition_module import FaceRecognition
from liveness_detection import LivenessDetector

# Initialize Flask app
app = Flask(__name__)
CORS(app)

# Initialize components
db = Database(os.path.join(os.path.dirname(__file__), 'face_auth.db'))
ext_db = ExtensionDatabase(os.path.join(os.path.dirname(__file__), 'extension.db'))
face_recognition = None  # Lazy initialization
multi_face_detector = None  # Lazy initialization
liveness_detector = LivenessDetector()
proctoring_lock = threading.Lock()
proctoring_users = {}
proctoring_sessions = {}
next_proctoring_session_id = 1


def get_face_recognition():
    """Lazy initialization of face recognition model."""
    global face_recognition
    if face_recognition is None:
        print("Loading face recognition model...")
        face_recognition = FaceRecognition()
        print("Model loaded successfully!")
    return face_recognition


def get_multi_face_detector():
    """Lazy initialization of keep-all MTCNN detector."""
    global multi_face_detector
    if multi_face_detector is None:
        fr = get_face_recognition()
        multi_face_detector = MTCNN(
            image_size=160,
            margin=20,
            min_face_size=40,
            thresholds=[0.6, 0.7, 0.7],
            factor=0.709,
            post_process=True,
            device=fr.device,
            keep_all=True
        )
    return multi_face_detector


def decode_base64_image(image_data: str) -> np.ndarray:
    """
    Decode base64 image string to numpy array.
    
    Args:
        image_data: Base64 encoded image string
        
    Returns:
        BGR numpy array
    """
    # Remove data URL prefix if present
    if ',' in image_data:
        image_data = image_data.split(',')[1]
    
    # Decode base64
    image_bytes = base64.b64decode(image_data)
    
    # Convert to PIL Image
    pil_image = Image.open(BytesIO(image_bytes))
    
    # Convert to numpy array (RGB)
    rgb_array = np.array(pil_image)
    
    # Convert RGB to BGR for OpenCV
    if len(rgb_array.shape) == 3 and rgb_array.shape[2] == 3:
        bgr_array = cv2.cvtColor(rgb_array, cv2.COLOR_RGB2BGR)
    else:
        bgr_array = rgb_array
    
    return bgr_array


def detect_faces_for_proctoring(image: np.ndarray):
    """Detect all high-confidence faces and return tensors plus boxes."""
    detector = get_multi_face_detector()
    rgb_image = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    pil_image = Image.fromarray(rgb_image)

    boxes, probs = detector.detect(pil_image)
    face_tensors = detector(pil_image)

    if boxes is None or probs is None or face_tensors is None:
        return []

    if hasattr(face_tensors, 'dim') and face_tensors.dim() == 3:
        face_tensors = face_tensors.unsqueeze(0)

    detections = []
    for box, prob, face_tensor in zip(boxes, probs, face_tensors):
        if prob is None or prob < 0.9 or face_tensor is None:
            continue
        detections.append({
            'box': [float(value) for value in box],
            'probability': float(prob),
            'face_tensor': face_tensor
        })
    return detections


def make_session_event(event_type: str, message: str, **extra):
    """Build a timestamped proctoring session event."""
    event = {
        'type': event_type,
        'timestamp': datetime.utcnow().isoformat(timespec='seconds') + 'Z',
        'message': message
    }
    event.update(extra)
    return event


def utc_timestamp():
    """Return a compact UTC timestamp string."""
    return datetime.utcnow().isoformat(timespec='seconds') + 'Z'


def get_proctoring_user(username: str):
    """Resolve a proctoring identity from cache first, then the permanent database."""
    cached_user = proctoring_users.get(username)
    if cached_user:
        return {
            'id': None,
            'ext_user_id': cached_user.get('ext_user_id'),
            'username': username,
            'embedding': cached_user['embedding'],
            'created_at': cached_user['created_at'],
            'source': 'temporary'
        }

    target_user = db.get_user_by_username(username)
    if target_user:
        target_user['source'] = 'database'
        # Resolve ext_user_id from extension DB
        ext_user = ext_db.get_user_by_username(username)
        target_user['ext_user_id'] = ext_user['user_id'] if ext_user else None
    return target_user


def clone_proctoring_session(session: dict) -> dict:
    """Return a response-safe copy of a cached proctoring session."""
    return {
        'session_id': session['session_id'],
        'user_id': session['user_id'],
        'ext_user_id': session.get('ext_user_id'),
        'username': session['username'],
        'status': session['status'],
        'warnings_count': session['warnings_count'],
        'max_warnings': session['max_warnings'],
        'check_interval_seconds': session['check_interval_seconds'],
        'termination_reason': session['termination_reason'],
        'target_origin': session.get('target_origin'),
        'event_log': list(session['event_log']),
        'start_time': session['start_time'],
        'end_time': session['end_time']
    }


def get_cached_proctoring_session(session_id: int):
    """Fetch one cached proctoring session by id."""
    session = proctoring_sessions.get(session_id)
    return clone_proctoring_session(session) if session else None


def list_cached_proctoring_sessions(limit: int = 100):
    """List cached proctoring sessions in reverse-creation order."""
    sessions = sorted(
        proctoring_sessions.values(),
        key=lambda item: item['session_id'],
        reverse=True
    )
    return [clone_proctoring_session(session) for session in sessions[:limit]]


def create_proctoring_session(username: str, identity: dict, max_warnings: int, check_interval_seconds: int, target_origin: str = None):
    """Create and cache an in-memory proctoring session, and persist to extension DB."""
    global next_proctoring_session_id

    # Persist to extension DB
    ext_user_id = identity.get('ext_user_id')
    if ext_user_id:
        success, msg, db_session_id = ext_db.start_proctoring_session(
            user_id=ext_user_id,
            username=username,
            max_warnings=max_warnings,
            check_interval_seconds=check_interval_seconds,
            target_origin=target_origin
        )
    else:
        db_session_id = None

    with proctoring_lock:
        # Use the DB session ID if available, otherwise use in-memory counter
        if db_session_id is not None:
            session_id = db_session_id
            next_proctoring_session_id = max(next_proctoring_session_id, session_id + 1)
        else:
            session_id = next_proctoring_session_id
            next_proctoring_session_id += 1

        session = {
            'session_id': session_id,
            'user_id': identity['id'],
            'ext_user_id': ext_user_id,
            'username': username,
            'user_source': identity.get('source', 'database'),
            'status': 'active',
            'warnings_count': 0,
            'max_warnings': max_warnings,
            'check_interval_seconds': check_interval_seconds,
            'termination_reason': None,
            'target_origin': target_origin,
            'event_log': [
                make_session_event('session_started', 'Proctoring session started')
            ],
            'start_time': utc_timestamp(),
            'end_time': None
        }
        proctoring_sessions[session_id] = session
        return clone_proctoring_session(session)


def update_cached_proctoring_session(
    session_id: int,
    warnings_count: int,
    status: str = None,
    termination_reason: str = None,
    event: dict = None
):
    """Update a cached proctoring session."""
    with proctoring_lock:
        session = proctoring_sessions.get(session_id)
        if not session:
            return None

        session['warnings_count'] = warnings_count
        if status is not None:
            session['status'] = status
        if termination_reason is not None:
            session['termination_reason'] = termination_reason
        if event:
            session['event_log'].append(event)
        if session['status'] != 'active' and session['end_time'] is None:
            session['end_time'] = utc_timestamp()
        return clone_proctoring_session(session)


def end_cached_proctoring_session(session_id: int, status: str, termination_reason: str = None, event: dict = None):
    """Mark a cached session as ended and clean up temporary users."""
    with proctoring_lock:
        session = proctoring_sessions.get(session_id)
        if not session:
            return None

        session['status'] = status
        if termination_reason is not None:
            session['termination_reason'] = termination_reason
        if event:
            session['event_log'].append(event)
        if session['end_time'] is None:
            session['end_time'] = utc_timestamp()

        if session.get('user_source') == 'temporary':
            proctoring_users.pop(session['username'], None)

        return clone_proctoring_session(session)


def delete_cached_proctoring_session(session_id: int):
    """Delete one cached session."""
    with proctoring_lock:
        removed = proctoring_sessions.pop(session_id, None)
        return removed is not None


def clear_cached_proctoring_sessions():
    """Delete all cached sessions."""
    with proctoring_lock:
        deleted = len(proctoring_sessions)
        proctoring_sessions.clear()
        return deleted


@app.route('/api/health', methods=['GET'])
def health_check():
    """Health check endpoint."""
    return jsonify({
        'status': 'healthy',
        'message': 'Face Authentication API is running',
        'users_registered': db.user_count()
    })


@app.route('/api/register', methods=['POST'])
def register_user():
    """
    Register a new user with facial embedding.
    
    Expected JSON body:
    {
        "username": "string",
        "image": "base64_encoded_image"
    }
    """
    try:
        data = request.get_json()
        
        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400
        
        username = data.get('username', '').strip()
        image_data = data.get('image', '')
        
        if not username:
            return jsonify({'success': False, 'message': 'Username is required'}), 400
        
        if not image_data:
            return jsonify({'success': False, 'message': 'Image is required'}), 400
        
        # Check if username already exists
        existing_user = db.get_user_by_username(username)
        if existing_user:
            return jsonify({
                'success': False, 
                'message': f"Username '{username}' already exists"
            }), 409
        
        # Decode image
        try:
            image = decode_base64_image(image_data)
        except Exception as e:
            return jsonify({
                'success': False, 
                'message': f'Invalid image data: {str(e)}'
            }), 400
        
        # Get face recognition model
        fr = get_face_recognition()
        
        # Check for multiple faces
        detections = detect_faces_for_proctoring(image)
        if len(detections) > 1:
            return jsonify({
                'success': False,
                'message': f'Multiple faces detected ({len(detections)}). Only one person should be visible during registration.'
            }), 400
        
        # Detect face and get bounding box
        face_tensor, face_box = fr.detect_face(image)
        
        if face_tensor is None:
            return jsonify({
                'success': False, 
                'message': 'No face detected in image. Please ensure your face is clearly visible.'
            }), 400
        
            # Check liveness
        if face_box is not None:
            is_live, liveness_results = liveness_detector.check_liveness(image, face_box)
            
            # For registration, check texture to ensure it's not a printed photo
            # Use safe access with .get to prevent crashes if structure changes
            texture_check = liveness_results.get('checks', {}).get('texture', {})
            if not texture_check.get('passed', False):
                return jsonify({
                    'success': False,
                    'message': 'Liveness check failed. Please use a real camera, not a photo.',
                    'liveness_details': liveness_results
                }), 400
        
        # Extract embedding
        embedding = fr.get_embedding_from_tensor(face_tensor)
        
        # Save to database
        success, message = db.add_user(username, embedding)
        
        if success:
            return jsonify({
                'success': True,
                'message': f"User '{username}' registered successfully",
                'user_id': db.get_user_by_username(username)['id']
            }), 201
        else:
            return jsonify({'success': False, 'message': message}), 400
            
    except Exception as e:
        return jsonify({
            'success': False, 
            'message': f'Registration failed: {str(e)}'
        }), 500


@app.route('/api/authenticate', methods=['POST'])
def authenticate_user():
    """
    Authenticate a user using facial recognition.
    
    Expected JSON body:
    {
        "image": "base64_encoded_image"
    }
    
    Optional:
    {
        "username": "string"  # For 1:1 verification instead of 1:N identification
    }
    """
    try:
        data = request.get_json()
        
        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400
        
        image_data = data.get('image', '')
        target_username = data.get('username')  # Optional
        
        if not image_data:
            return jsonify({'success': False, 'message': 'Image is required'}), 400
        
        # Decode image
        try:
            image = decode_base64_image(image_data)
        except Exception as e:
            return jsonify({
                'success': False, 
                'message': f'Invalid image data: {str(e)}'
            }), 400
        
        # Get face recognition model
        fr = get_face_recognition()
        
        # Detect face
        face_tensor, face_box = fr.detect_face(image)
        
        if face_tensor is None:
            return jsonify({
                'success': False, 
                'message': 'No face detected. Please position your face in front of the camera.',
                'authenticated': False
            }), 400
        
        # Check liveness (strict for authentication)
        if face_box is not None:
            is_live, liveness_results = liveness_detector.check_liveness(image, face_box)
            
            if not is_live:
                return jsonify({
                    'success': False,
                    'message': f"Liveness check failed: {liveness_results['message']}",
                    'authenticated': False,
                    'liveness_details': liveness_results
                }), 401
        
        # Extract embedding
        query_embedding = fr.get_embedding_from_tensor(face_tensor)
        
        # 1:1 Verification (if username provided)
        if target_username:
            target_user = db.get_user_by_username(target_username)
            if not target_user:
                return jsonify({
                    'success': False,
                    'message': f"User '{target_username}' not found",
                    'authenticated': False
                }), 404
            
            is_match, similarity = fr.verify_face(query_embedding, target_user['embedding'])
            
            if is_match:
                return jsonify({
                    'success': True,
                    'message': f"User '{target_username}' verified successfully",
                    'authenticated': True,
                    'user': {
                        'id': target_user['id'],
                        'username': target_user['username'],
                        'similarity': float(similarity)
                    }
                }), 200
            else:
                return jsonify({
                    'success': False,
                    'message': 'Face does not match the registered user',
                    'authenticated': False,
                    'similarity': float(similarity)
                }), 401
        
        # 1:N Identification
        stored_embeddings = db.get_all_embeddings()
        
        if not stored_embeddings:
            return jsonify({
                'success': False,
                'message': 'No registered users found',
                'authenticated': False
            }), 404
        
        matched_user, similarity = fr.find_match(query_embedding, stored_embeddings)
        
        if matched_user:
            return jsonify({
                'success': True,
                'message': f"User '{matched_user['username']}' authenticated successfully",
                'authenticated': True,
                'user': {
                    'id': matched_user['id'],
                    'username': matched_user['username'],
                    'similarity': float(similarity)
                }
            }), 200
        else:
            return jsonify({
                'success': False,
                'message': 'Face not recognized. User not registered.'+str(float(similarity)),
                'authenticated': False,
                'best_similarity': float(similarity)
            }), 401
            
    except Exception as e:
        return jsonify({
            'success': False, 
            'message': f'Authentication failed: {str(e)}',
            'authenticated': False
        }), 500


@app.route('/api/proctoring/start', methods=['POST'])
def start_proctoring():
    """Start a proctoring session for a temporary or permanently registered user."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400

        username = data.get('username', '').strip()
        if not username:
            return jsonify({'success': False, 'message': 'Username is required'}), 400

        target_user = get_proctoring_user(username)
        if not target_user:
            return jsonify({'success': False, 'message': f"User '{username}' not found"}), 404

        # Ensure ext_user_id exists
        if not target_user.get('ext_user_id'):
            ext_uid, _ = ext_db.get_or_create_user(username)
            target_user['ext_user_id'] = ext_uid

        max_warnings = max(1, int(data.get('max_warnings', 5)))
        check_interval_seconds = max(2, int(data.get('check_interval_seconds', 3)))
        target_origin = data.get('target_origin', '').strip() or None
        session = create_proctoring_session(
            username,
            target_user,
            max_warnings=max_warnings,
            check_interval_seconds=check_interval_seconds,
            target_origin=target_origin
        )
        return jsonify({
            'success': True,
            'message': 'Proctoring session started',
            'session': session
        }), 201
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Failed to start proctoring session: {str(e)}'
        }), 500


@app.route('/api/proctoring/register', methods=['POST'])
def register_proctoring_user():
    """Register a proctoring user interface and save the identity securely."""
    try:
        data = request.get_json()

        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400

        username = data.get('username', '').strip()
        image_data = data.get('image', '')

        if not username:
            return jsonify({'success': False, 'message': 'Username is required'}), 400
        if not image_data:
            return jsonify({'success': False, 'message': 'Image is required'}), 400

        try:
            image = decode_base64_image(image_data)
        except Exception as e:
            return jsonify({
                'success': False,
                'message': f'Invalid image data: {str(e)}'
            }), 400

        fr = get_face_recognition()

        # Check for multiple faces
        detections = detect_faces_for_proctoring(image)
        if len(detections) > 1:
            return jsonify({
                'success': False,
                'message': f'Multiple faces detected ({len(detections)}). Only one person should be visible during registration.'
            }), 400

        face_tensor, face_box = fr.detect_face(image)

        if face_tensor is None:
            return jsonify({
                'success': False,
                'message': 'No face detected in image. Please ensure your face is clearly visible.'
            }), 400

        if face_box is not None:
            is_live, liveness_results = liveness_detector.check_liveness(image, face_box)
            texture_check = liveness_results.get('checks', {}).get('texture', {})
            if not texture_check.get('passed', False):
                return jsonify({
                    'success': False,
                    'message': 'Liveness check failed. Please use a real camera, not a photo.',
                    'liveness_details': liveness_results
                }), 400

        embedding = fr.get_embedding_from_tensor(face_tensor)

        # Create extension user with UUID
        ext_user_id, _ = ext_db.get_or_create_user(username)

        with proctoring_lock:
            proctoring_users[username] = {
                'embedding': embedding,
                'created_at': utc_timestamp(),
                'ext_user_id': ext_user_id
            }

        return jsonify({
            'success': True,
            'message': f"Proctoring user '{username}' registered",
            'user': {
                'id': None,
                'user_id': ext_user_id,
                'username': username,
                'created_at': proctoring_users[username]['created_at'],
                'scope': 'session'
            }
        }), 201
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Proctoring registration failed: {str(e)}'
        }), 500


@app.route('/api/proctoring/verify', methods=['POST'])
def verify_proctoring_frame():
    """Verify a single frame for an active proctoring session."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400

        session_id = data.get('session_id')
        username = data.get('username', '').strip()
        image_data = data.get('image', '')

        if session_id is None:
            return jsonify({'success': False, 'message': 'session_id is required'}), 400
        if not username:
            return jsonify({'success': False, 'message': 'Username is required'}), 400
        if not image_data:
            return jsonify({'success': False, 'message': 'Image is required'}), 400

        session = get_cached_proctoring_session(int(session_id))
        if not session:
            return jsonify({'success': False, 'message': 'Proctoring session not found'}), 404
        if session['status'] != 'active':
            return jsonify({
                'success': False,
                'message': f"Session is already {session['status']}",
                'session': session
            }), 409
        if session['username'] != username:
            return jsonify({
                'success': False,
                'message': 'Session user does not match the requested username'
            }), 400

        try:
            image = decode_base64_image(image_data)
        except Exception as e:
            return jsonify({
                'success': False,
                'message': f'Invalid image data: {str(e)}'
            }), 400

        detections = detect_faces_for_proctoring(image)
        warning_reason = None
        similarity = None
        face_box = None
        face_probability = None
        status = 'active'

        if len(detections) == 0:
            warning_reason = 'no_face'
        elif len(detections) > 1:
            warning_reason = 'multiple_faces'
        else:
            fr = get_face_recognition()
            target_user = get_proctoring_user(username)
            if not target_user:
                return jsonify({
                    'success': False,
                    'message': f"User '{username}' not found for this proctoring session"
                }), 404
            face_detection = detections[0]
            face_box = face_detection['box']
            face_probability = face_detection['probability']
            query_embedding = fr.get_embedding_from_tensor(face_detection['face_tensor'])
            is_match, similarity = fr.verify_face(query_embedding, target_user['embedding'])

            if not is_match:
                warning_reason = 'wrong_face'

        if warning_reason is None:
            event = make_session_event(
                'verification_passed',
                f'Frame verified for {username}',
                similarity=float(similarity) if similarity is not None else None
            )
            updated_session = update_cached_proctoring_session(
                int(session_id),
                session['warnings_count'],
                event=event
            )
            if not updated_session:
                return jsonify({'success': False, 'message': 'Proctoring session not found'}), 404
            return jsonify({
                'success': True,
                'verified': True,
                'message': 'User verified successfully',
                'reason': None,
                'similarity': float(similarity),
                'bounding_box': face_box,
                'probability': face_probability,
                'session': updated_session,
                'should_terminate': False
            }), 200

        next_warnings = session['warnings_count'] + 1
        reached_limit = next_warnings >= session['max_warnings']
        if reached_limit:
            status = 'terminated'

        event = make_session_event(
            'verification_failed',
            f'Verification warning: {warning_reason}',
            reason=warning_reason,
            warnings_count=next_warnings
        )
        updated_session = update_cached_proctoring_session(
            int(session_id),
            next_warnings,
            status=status,
            termination_reason=warning_reason if reached_limit else session['termination_reason'],
            event=event
        )
        if not updated_session:
            return jsonify({'success': False, 'message': 'Proctoring session not found'}), 404

        # Sync to extension DB
        ext_db.update_proctoring_session(
            int(session_id),
            warnings_count=next_warnings,
            status=status,
            termination_reason=warning_reason if reached_limit else None,
            event=event
        )

        return jsonify({
            'success': True,
            'verified': False,
            'message': 'Proctoring verification failed',
            'reason': warning_reason,
            'similarity': float(similarity) if similarity is not None else None,
            'session': updated_session,
            'should_terminate': reached_limit
        }), 200
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Proctoring verification failed: {str(e)}'
        }), 500


@app.route('/api/proctoring/end', methods=['POST'])
def end_proctoring():
    """End a proctoring session manually or after termination."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400

        session_id = data.get('session_id')
        if session_id is None:
            return jsonify({'success': False, 'message': 'session_id is required'}), 400

        session = get_cached_proctoring_session(int(session_id))
        if not session:
            return jsonify({'success': False, 'message': 'Proctoring session not found'}), 404

        requested_status = data.get('status', '').strip() or session['status']
        if requested_status == 'active':
            requested_status = 'completed_pass'

        termination_reason = data.get('termination_reason')
        event_message = (
            'Session terminated after warning limit reached'
            if requested_status == 'terminated'
            else 'Session ended manually'
        )
        event = make_session_event(
            'session_ended',
            event_message,
            final_status=requested_status,
            termination_reason=termination_reason
        )

        updated_session = end_cached_proctoring_session(
            int(session_id),
            requested_status,
            termination_reason=termination_reason,
            event=event
        )
        if not updated_session:
            return jsonify({'success': False, 'message': 'Proctoring session not found'}), 404

        # Sync to extension DB
        ext_db.end_proctoring_session(
            int(session_id),
            status=requested_status,
            termination_reason=termination_reason,
            event=event
        )

        return jsonify({
            'success': True,
            'message': 'Proctoring session ended',
            'session': updated_session
        }), 200
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Failed to end proctoring session: {str(e)}'
        }), 500


@app.route('/api/proctoring/warn', methods=['POST'])
def warn_proctoring():
    """Add a warning to an active proctoring session programmatically (e.g., tab switch)."""
    try:
        data = request.get_json()
        if not data:
            return jsonify({'success': False, 'message': 'No data provided'}), 400

        session_id = data.get('session_id')
        reason = data.get('reason', 'unknown').strip()
        message = data.get('message', '').strip()

        if session_id is None:
            return jsonify({'success': False, 'message': 'session_id is required'}), 400

        session = get_cached_proctoring_session(int(session_id))
        if not session:
            return jsonify({'success': False, 'message': 'Proctoring session not found'}), 404
        if session['status'] != 'active':
            return jsonify({
                'success': False,
                'message': f"Session is already {session['status']}",
                'session': session
            }), 409

        next_warnings = session['warnings_count'] + 1
        reached_limit = next_warnings >= session['max_warnings']
        status = 'terminated' if reached_limit else 'active'

        event = make_session_event(
            'warning_issued',
            message or f'Warning: {reason}',
            reason=reason,
            warnings_count=next_warnings
        )
        updated_session = update_cached_proctoring_session(
            int(session_id),
            next_warnings,
            status=status,
            termination_reason=reason if reached_limit else session['termination_reason'],
            event=event
        )
        if not updated_session:
            return jsonify({'success': False, 'message': 'Proctoring session not found'}), 404

        # Sync to extension DB
        ext_db.update_proctoring_session(
            int(session_id),
            warnings_count=next_warnings,
            status=status,
            termination_reason=reason if reached_limit else None,
            event=event
        )

        return jsonify({
            'success': True,
            'message': f'Warning added: {reason}',
            'reason': reason,
            'session': updated_session,
            'should_terminate': reached_limit
        }), 200
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Failed to add warning: {str(e)}'
        }), 500


@app.route('/api/proctoring/sessions', methods=['GET'])
def list_proctoring_sessions():
    """List proctoring sessions from the extension database."""
    try:
        limit = max(1, min(int(request.args.get('limit', 100)), 500))
        sessions = ext_db.list_proctoring_sessions(limit=limit)
        return jsonify({
            'success': True,
            'sessions': sessions,
            'count': len(sessions)
        }), 200
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Failed to fetch proctoring sessions: {str(e)}'
        }), 500


@app.route('/api/proctoring/sessions/<int:session_id>', methods=['DELETE'])
def delete_proctoring_session(session_id: int):
    """Delete a proctoring session from cache and database."""
    try:
        delete_cached_proctoring_session(session_id)
        success, message = ext_db.delete_proctoring_session(session_id)
        status = 200 if success else 404
        return jsonify({'success': success, 'message': message}), status
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Failed to delete proctoring session: {str(e)}'
        }), 500


@app.route('/api/proctoring/sessions', methods=['DELETE'])
def delete_all_proctoring_sessions():
    """Delete all proctoring sessions from cache and database."""
    try:
        clear_cached_proctoring_sessions()
        success, message, deleted = ext_db.delete_all_proctoring_sessions()
        return jsonify({
            'success': True,
            'message': 'All proctoring sessions deleted',
            'deleted': deleted
        }), 200
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Failed to delete all proctoring sessions: {str(e)}'
        }), 500


@app.route('/api/users', methods=['GET'])
def list_users():
    """List all registered users (without embeddings)."""
    try:
        users = db.get_all_users()
        
        # Remove embeddings from response
        user_list = [
            {
                'id': user['id'],
                'username': user['username'],
                'created_at': user['created_at']
            }
            for user in users
        ]
        
        return jsonify({
            'success': True,
            'users': user_list,
            'count': len(user_list)
        }), 200
        
    except Exception as e:
        return jsonify({
            'success': False, 
            'message': f'Failed to list users: {str(e)}'
        }), 500


@app.route('/api/users/<int:user_id>', methods=['DELETE'])
def delete_user(user_id: int):
    """Delete a user by ID."""
    try:
        success, message = db.delete_user(user_id)
        
        if success:
            return jsonify({'success': True, 'message': message}), 200
        else:
            return jsonify({'success': False, 'message': message}), 404
            
    except Exception as e:
        return jsonify({
            'success': False, 
            'message': f'Failed to delete user: {str(e)}'
        }), 500


@app.route('/api/users/username/<username>', methods=['DELETE'])
def delete_user_by_username(username: str):
    """Delete a user by username."""
    try:
        success, message = db.delete_user_by_username(username)
        
        if success:
            return jsonify({'success': True, 'message': message}), 200
        else:
            return jsonify({'success': False, 'message': message}), 404
            
    except Exception as e:
        return jsonify({
            'success': False, 
            'message': f'Failed to delete user: {str(e)}'
        }), 500


@app.route('/api/detect', methods=['POST'])
def detect_face():
    """
    Detect faces in an image without authentication.
    Useful for UI feedback.
    
    Expected JSON body:
    {
        "image": "base64_encoded_image"
    }
    """
    try:
        data = request.get_json()
        
        if not data or not data.get('image'):
            return jsonify({'success': False, 'message': 'Image is required'}), 400
        
        # Decode image
        image = decode_base64_image(data['image'])
        
        # Get face recognition model
        fr = get_face_recognition()
        
        # Detect face
        face_tensor, face_box = fr.detect_face(image)
        
        if face_tensor is not None:
            # Check liveness
            is_live, liveness_results = liveness_detector.check_liveness(image, face_box)
            
            return jsonify({
                'success': True,
                'face_detected': True,
                'bounding_box': face_box.tolist() if face_box is not None else None,
                'liveness': {
                    'is_live': is_live,
                    'details': liveness_results
                }
            }), 200
        else:
            return jsonify({
                'success': True,
                'face_detected': False,
                'bounding_box': None,
                'liveness': None
            }), 200
            
    except Exception as e:
        return jsonify({
            'success': False, 
            'message': f'Detection failed: {str(e)}'
        }), 500


# ── Collection Endpoints ───────────────────────────────────────────

@app.route('/api/collections', methods=['GET'])
def list_collections():
    """List all collections."""
    try:
        collections = db.get_all_collections()
        return jsonify({'success': True, 'collections': collections}), 200
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/collections', methods=['POST'])
def create_collection():
    """Create a new collection."""
    try:
        data = request.get_json()
        name = data.get('name', '').strip() if data else ''
        if not name:
            return jsonify({'success': False, 'message': 'Collection name is required'}), 400
        
        success, message, cid = db.create_collection(name)
        if success:
            return jsonify({'success': True, 'message': message, 'collection_id': cid}), 201
        return jsonify({'success': False, 'message': message}), 409
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/collections/<int:collection_id>', methods=['DELETE'])
def delete_collection(collection_id: int):
    """Delete a collection."""
    try:
        success, message = db.delete_collection(collection_id)
        status = 200 if success else 404
        return jsonify({'success': success, 'message': message}), status
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/collections/<int:collection_id>/members', methods=['GET'])
def list_collection_members(collection_id: int):
    """List members of a collection."""
    try:
        members = db.get_collection_members(collection_id)
        return jsonify({'success': True, 'members': members}), 200
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/collections/<int:collection_id>/members', methods=['POST'])
def add_collection_member(collection_id: int):
    """Add a user to a collection."""
    try:
        data = request.get_json()
        user_id = data.get('user_id') if data else None
        if user_id is None:
            return jsonify({'success': False, 'message': 'user_id is required'}), 400
        
        success, message = db.add_user_to_collection(collection_id, int(user_id))
        status = 200 if success else 409
        return jsonify({'success': success, 'message': message}), status
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/collections/<int:collection_id>/members/<int:user_id>', methods=['DELETE'])
def remove_collection_member(collection_id: int, user_id: int):
    """Remove a user from a collection."""
    try:
        success, message = db.remove_user_from_collection(collection_id, user_id)
        status = 200 if success else 404
        return jsonify({'success': success, 'message': message}), status
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


# ── Surveillance Endpoint ──────────────────────────────────────────

@app.route('/api/surveillance/match', methods=['POST'])
def surveillance_match():
    """
    Detect all faces in an image and match each against a collection.
    
    Expected JSON body:
    {
        "image": "base64_encoded_image",
        "collection_id": 1,
        "threshold": 0.78   // optional, defaults to 0.78
    }
    """
    try:
        data = request.get_json()
        if not data or not data.get('image'):
            return jsonify({'success': False, 'message': 'Image is required'}), 400
        
        collection_id = data.get('collection_id')
        if collection_id is None:
            return jsonify({'success': False, 'message': 'collection_id is required'}), 400
        
        threshold = float(data.get('threshold', 0.78))
        
        # Decode image
        image = decode_base64_image(data['image'])
        
        # Get face recognition model
        fr = get_face_recognition()
        
        # Convert to RGB for MTCNN
        rgb_image = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
        pil_image = Image.fromarray(rgb_image)
        
        # Detect ALL faces with keep_all
        from facenet_pytorch import MTCNN as MTCNN_All
        mtcnn_all = MTCNN_All(
            image_size=160, margin=20, min_face_size=40,
            thresholds=[0.6, 0.7, 0.7], factor=0.709,
            post_process=True, device=fr.device, keep_all=True
        )
        
        boxes, probs = mtcnn_all.detect(pil_image)
        face_tensors = mtcnn_all(pil_image)
        
        if boxes is None or face_tensors is None:
            return jsonify({
                'success': True,
                'faces': [],
                'total_faces': 0,
                'matches': 0
            }), 200
        
        # Get collection embeddings
        collection_embeddings = db.get_collection_embeddings(int(collection_id))
        
        results = []
        match_count = 0
        
        for i, (box, prob) in enumerate(zip(boxes, probs)):
            if prob < 0.9:
                continue
            
            # Get embedding for this face
            face_tensor = face_tensors[i]
            if face_tensor is None:
                continue
            
            embedding = fr.get_embedding_from_tensor(face_tensor)
            
            # Match against collection with custom threshold
            best_match = None
            best_similarity = 0.0
            
            for user_id, username, stored_emb in collection_embeddings:
                similarity = fr.calculate_similarity(embedding, stored_emb)
                if similarity > best_similarity:
                    best_similarity = similarity
                    if similarity >= threshold:
                        best_match = {'user_id': user_id, 'username': username}
            
            face_result = {
                'box': [float(b) for b in box],
                'probability': float(prob),
                'matched': best_match is not None,
                'similarity': float(best_similarity)
            }
            
            if best_match:
                face_result['user_id'] = best_match['user_id']
                face_result['username'] = best_match['username']
                match_count += 1
            
            results.append(face_result)
        
        return jsonify({
            'success': True,
            'faces': results,
            'total_faces': len(results),
            'matches': match_count
        }), 200
        
    except Exception as e:
        return jsonify({
            'success': False,
            'message': f'Surveillance match failed: {str(e)}'
        }), 500


# ── Extension Endpoints ────────────────────────────────────────────

@app.route('/api/extension/admin', methods=['GET'])
def get_extension_admin():
    """Get the current admin user."""
    try:
        admin = ext_db.get_admin()
        return jsonify({
            'success': True,
            'admin': admin
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/extension/admin', methods=['POST'])
def set_extension_admin():
    """Set the admin user. Creates the user if needed."""
    try:
        data = request.get_json()
        username = data.get('username', '').strip() if data else ''
        if not username:
            return jsonify({'success': False, 'message': 'Username is required'}), 400

        success, message, user_id = ext_db.set_admin(username)
        if success:
            admin = ext_db.get_admin()
            return jsonify({
                'success': True,
                'message': message,
                'admin': admin
            }), 200
        return jsonify({'success': False, 'message': message}), 500
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/extension/users', methods=['POST'])
def create_extension_user():
    """Create or get an extension user by username. Returns the user_id."""
    try:
        data = request.get_json()
        username = data.get('username', '').strip() if data else ''
        if not username:
            return jsonify({'success': False, 'message': 'Username is required'}), 400

        user_id, was_created = ext_db.get_or_create_user(username)
        user = ext_db.get_user(user_id)
        return jsonify({
            'success': True,
            'user': user,
            'created': was_created
        }), 201 if was_created else 200
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/extension/users', methods=['GET'])
def list_extension_users():
    """List all extension users."""
    try:
        users = ext_db.get_all_users()
        return jsonify({
            'success': True,
            'users': users,
            'count': len(users)
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/extension/protected-sites', methods=['GET'])
def list_protected_sites():
    """List all protected sites."""
    try:
        sites = ext_db.get_protected_sites()
        sites_map = ext_db.get_protected_sites_map()
        return jsonify({
            'success': True,
            'sites': sites,
            'protectedSites': sites_map,
            'count': len(sites)
        }), 200
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/extension/protected-sites', methods=['POST'])
def add_protected_site():
    """Add a protected site."""
    try:
        data = request.get_json()
        origin = data.get('origin', '').strip() if data else ''
        added_by = data.get('added_by', '').strip() if data else None
        if not origin:
            return jsonify({'success': False, 'message': 'Origin is required'}), 400

        success, message = ext_db.add_protected_site(origin, added_by=added_by or None)
        if success:
            sites_map = ext_db.get_protected_sites_map()
            return jsonify({
                'success': True,
                'message': message,
                'protectedSites': sites_map
            }), 201
        return jsonify({'success': False, 'message': message}), 409
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


@app.route('/api/extension/protected-sites', methods=['DELETE'])
def remove_protected_site_endpoint():
    """Remove a protected site by origin."""
    try:
        data = request.get_json()
        origin = data.get('origin', '').strip() if data else ''
        if not origin:
            return jsonify({'success': False, 'message': 'Origin is required'}), 400

        success, message = ext_db.remove_protected_site(origin)
        if success:
            sites_map = ext_db.get_protected_sites_map()
            return jsonify({
                'success': True,
                'message': message,
                'protectedSites': sites_map
            }), 200
        return jsonify({'success': False, 'message': message}), 404
    except Exception as e:
        return jsonify({'success': False, 'message': str(e)}), 500


if __name__ == '__main__':
    print("=" * 50)
    print("Face Authentication API Server")
    print("=" * 50)
    print(f"Registered users: {db.user_count()}")
    print("Starting server on http://localhost:5000")
    print("=" * 50)
    
    # Run the server
    app.run(host='0.0.0.0', port=5000, debug=True)
