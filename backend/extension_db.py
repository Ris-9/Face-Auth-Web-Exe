"""
Extension Database module for the Chrome Extension features.
Stores extension users (with UUID), protected sites, and proctoring sessions
in a dedicated SQLite database separate from the face authentication database.
"""

import sqlite3
import json
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional, List, Tuple


class ExtensionDatabase:
    """SQLite database handler for Chrome extension features."""

    def __init__(self, db_path: str = "extension.db"):
        """Initialize database connection and create tables if needed."""
        self.db_path = Path(db_path)
        self.conn = None
        self._init_db()

    def _init_db(self):
        """Create database and tables if they don't exist."""
        self.conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        self.conn.row_factory = sqlite3.Row
        cursor = self.conn.cursor()
        cursor.execute('PRAGMA foreign_keys = ON')

        # Extension users with UUID-based user_id
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS ext_users (
                user_id TEXT PRIMARY KEY,
                username TEXT NOT NULL,
                is_admin INTEGER NOT NULL DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_ext_users_username
            ON ext_users(username)
        ''')

        # Protected sites
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS protected_sites (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                origin TEXT UNIQUE NOT NULL,
                added_by TEXT,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY (added_by) REFERENCES ext_users(user_id) ON DELETE SET NULL
            )
        ''')

        cursor.execute('''
            CREATE UNIQUE INDEX IF NOT EXISTS idx_protected_sites_origin
            ON protected_sites(origin)
        ''')

        # Proctoring sessions
        cursor.execute('''
            CREATE TABLE IF NOT EXISTS ext_proctoring_sessions (
                session_id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id TEXT NOT NULL,
                username TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                warnings_count INTEGER NOT NULL DEFAULT 0,
                max_warnings INTEGER NOT NULL DEFAULT 5,
                check_interval_seconds INTEGER NOT NULL DEFAULT 3,
                termination_reason TEXT,
                target_origin TEXT,
                event_log TEXT NOT NULL DEFAULT '[]',
                start_time TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                end_time TIMESTAMP,
                FOREIGN KEY (user_id) REFERENCES ext_users(user_id) ON DELETE CASCADE
            )
        ''')

        cursor.execute('''
            CREATE INDEX IF NOT EXISTS idx_ext_proctor_user_status
            ON ext_proctoring_sessions(user_id, status)
        ''')

        self.conn.commit()

    # ── Helpers ─────────────────────────────────────────────────────────

    @staticmethod
    def _generate_user_id() -> str:
        """Generate a new UUID for a user."""
        return str(uuid.uuid4())

    @staticmethod
    def _load_event_log(event_log_str: Optional[str]) -> list:
        """Parse event log JSON safely."""
        if not event_log_str:
            return []
        try:
            parsed = json.loads(event_log_str)
            return parsed if isinstance(parsed, list) else []
        except json.JSONDecodeError:
            return []

    @staticmethod
    def _serialize_event_log(events: list) -> str:
        """Serialize event log to JSON."""
        return json.dumps(events)

    def _format_session_row(self, row) -> dict:
        """Convert a session row into a response-friendly dict."""
        return {
            'session_id': row['session_id'],
            'user_id': row['user_id'],
            'username': row['username'],
            'status': row['status'],
            'warnings_count': row['warnings_count'],
            'max_warnings': row['max_warnings'],
            'check_interval_seconds': row['check_interval_seconds'],
            'termination_reason': row['termination_reason'],
            'target_origin': row['target_origin'],
            'event_log': self._load_event_log(row['event_log']),
            'start_time': row['start_time'],
            'end_time': row['end_time']
        }

    # ── User Methods ───────────────────────────────────────────────────

    def create_user(self, username: str, is_admin: bool = False) -> Tuple[bool, str, Optional[str]]:
        """Create a new extension user with a UUID.
        Returns (success, message, user_id)."""
        try:
            user_id = self._generate_user_id()
            cursor = self.conn.cursor()
            cursor.execute(
                'INSERT INTO ext_users (user_id, username, is_admin) VALUES (?, ?, ?)',
                (user_id, username, 1 if is_admin else 0)
            )
            self.conn.commit()
            return True, f"User '{username}' created", user_id
        except Exception as e:
            return False, f"Error creating user: {str(e)}", None

    def get_or_create_user(self, username: str) -> Tuple[str, bool]:
        """Get an existing user by username or create a new one.
        Returns (user_id, was_created).
        Note: if multiple users share the same name, this returns the first one found."""
        cursor = self.conn.cursor()
        cursor.execute(
            'SELECT user_id FROM ext_users WHERE username = ? LIMIT 1',
            (username,)
        )
        row = cursor.fetchone()
        if row:
            return row['user_id'], False

        user_id = self._generate_user_id()
        cursor.execute(
            'INSERT INTO ext_users (user_id, username, is_admin) VALUES (?, ?, 0)',
            (user_id, username)
        )
        self.conn.commit()
        return user_id, True

    def get_user(self, user_id: str) -> Optional[dict]:
        """Get user by user_id."""
        cursor = self.conn.cursor()
        cursor.execute('SELECT * FROM ext_users WHERE user_id = ?', (user_id,))
        row = cursor.fetchone()
        if row:
            return {
                'user_id': row['user_id'],
                'username': row['username'],
                'is_admin': bool(row['is_admin']),
                'created_at': row['created_at']
            }
        return None

    def get_user_by_username(self, username: str) -> Optional[dict]:
        """Get user by username (returns first match)."""
        cursor = self.conn.cursor()
        cursor.execute('SELECT * FROM ext_users WHERE username = ? LIMIT 1', (username,))
        row = cursor.fetchone()
        if row:
            return {
                'user_id': row['user_id'],
                'username': row['username'],
                'is_admin': bool(row['is_admin']),
                'created_at': row['created_at']
            }
        return None

    def get_all_users(self) -> List[dict]:
        """Get all extension users."""
        cursor = self.conn.cursor()
        cursor.execute('SELECT * FROM ext_users ORDER BY created_at DESC')
        return [
            {
                'user_id': row['user_id'],
                'username': row['username'],
                'is_admin': bool(row['is_admin']),
                'created_at': row['created_at']
            }
            for row in cursor.fetchall()
        ]

    # ── Admin Methods ──────────────────────────────────────────────────

    def get_admin(self) -> Optional[dict]:
        """Get the admin user (there should be at most one)."""
        cursor = self.conn.cursor()
        cursor.execute('SELECT * FROM ext_users WHERE is_admin = 1 LIMIT 1')
        row = cursor.fetchone()
        if row:
            return {
                'user_id': row['user_id'],
                'username': row['username'],
                'is_admin': True,
                'created_at': row['created_at']
            }
        return None

    def set_admin(self, username: str) -> Tuple[bool, str, Optional[str]]:
        """Set a user as admin. Clears any previous admin.
        Creates the user if they don't exist.
        Returns (success, message, user_id)."""
        try:
            cursor = self.conn.cursor()
            # Clear existing admin
            cursor.execute('UPDATE ext_users SET is_admin = 0 WHERE is_admin = 1')

            # Check if user exists
            cursor.execute('SELECT user_id FROM ext_users WHERE username = ? LIMIT 1', (username,))
            row = cursor.fetchone()

            if row:
                user_id = row['user_id']
                cursor.execute('UPDATE ext_users SET is_admin = 1 WHERE user_id = ?', (user_id,))
            else:
                user_id = self._generate_user_id()
                cursor.execute(
                    'INSERT INTO ext_users (user_id, username, is_admin) VALUES (?, ?, 1)',
                    (user_id, username)
                )

            self.conn.commit()
            return True, f"Admin set to '{username}'", user_id
        except Exception as e:
            return False, f"Error setting admin: {str(e)}", None

    # ── Protected Sites Methods ────────────────────────────────────────

    def get_protected_sites(self) -> List[dict]:
        """Get all protected sites."""
        cursor = self.conn.cursor()
        cursor.execute('''
            SELECT ps.id, ps.origin, ps.added_by, ps.created_at, eu.username as added_by_username
            FROM protected_sites ps
            LEFT JOIN ext_users eu ON ps.added_by = eu.user_id
            ORDER BY ps.origin
        ''')
        return [
            {
                'id': row['id'],
                'origin': row['origin'],
                'added_by': row['added_by'],
                'added_by_username': row['added_by_username'],
                'created_at': row['created_at']
            }
            for row in cursor.fetchall()
        ]

    def get_protected_sites_map(self) -> dict:
        """Get protected sites as a dict keyed by origin (for quick lookup)."""
        sites = self.get_protected_sites()
        return {
            site['origin']: {
                'origin': site['origin'],
                'updatedAt': site['created_at']
            }
            for site in sites
        }

    def add_protected_site(self, origin: str, added_by: str = None) -> Tuple[bool, str]:
        """Add a protected site. Returns (success, message)."""
        try:
            cursor = self.conn.cursor()
            cursor.execute(
                'INSERT INTO protected_sites (origin, added_by) VALUES (?, ?)',
                (origin, added_by)
            )
            self.conn.commit()
            return True, f"Protected site '{origin}' added"
        except sqlite3.IntegrityError:
            return False, f"Protected site '{origin}' already exists"
        except Exception as e:
            return False, f"Error adding protected site: {str(e)}"

    def remove_protected_site(self, origin: str) -> Tuple[bool, str]:
        """Remove a protected site by origin. Returns (success, message)."""
        try:
            cursor = self.conn.cursor()
            cursor.execute('DELETE FROM protected_sites WHERE origin = ?', (origin,))
            if cursor.rowcount > 0:
                self.conn.commit()
                return True, f"Protected site '{origin}' removed"
            return False, f"Protected site '{origin}' not found"
        except Exception as e:
            return False, f"Error removing protected site: {str(e)}"

    def is_site_protected(self, origin: str) -> bool:
        """Check if a site origin is protected."""
        cursor = self.conn.cursor()
        cursor.execute('SELECT 1 FROM protected_sites WHERE origin = ?', (origin,))
        return cursor.fetchone() is not None

    # ── Proctoring Session Methods ─────────────────────────────────────

    def start_proctoring_session(
        self,
        user_id: str,
        username: str,
        max_warnings: int = 5,
        check_interval_seconds: int = 3,
        target_origin: str = None
    ) -> Tuple[bool, str, Optional[int]]:
        """Create a new proctoring session. Returns (success, message, session_id)."""
        try:
            events = [{
                'type': 'session_started',
                'timestamp': datetime.utcnow().isoformat(timespec='seconds') + 'Z',
                'message': 'Proctoring session started'
            }]
            cursor = self.conn.cursor()
            cursor.execute(
                '''
                INSERT INTO ext_proctoring_sessions (
                    user_id, username, status, warnings_count, max_warnings,
                    check_interval_seconds, target_origin, event_log
                )
                VALUES (?, ?, 'active', 0, ?, ?, ?, ?)
                ''',
                (
                    user_id,
                    username,
                    max_warnings,
                    check_interval_seconds,
                    target_origin,
                    self._serialize_event_log(events)
                )
            )
            self.conn.commit()
            return True, 'Proctoring session started', cursor.lastrowid
        except Exception as e:
            return False, f'Error starting proctoring session: {str(e)}', None

    def get_proctoring_session(self, session_id: int) -> Optional[dict]:
        """Get a single proctoring session."""
        cursor = self.conn.cursor()
        cursor.execute(
            'SELECT * FROM ext_proctoring_sessions WHERE session_id = ?',
            (session_id,)
        )
        row = cursor.fetchone()
        return self._format_session_row(row) if row else None

    def update_proctoring_session(
        self,
        session_id: int,
        warnings_count: int = None,
        status: str = None,
        termination_reason: str = None,
        event: dict = None
    ) -> Tuple[bool, str]:
        """Update a proctoring session. Returns (success, message)."""
        try:
            session = self.get_proctoring_session(session_id)
            if not session:
                return False, 'Proctoring session not found'

            next_warnings = warnings_count if warnings_count is not None else session['warnings_count']
            next_status = status or session['status']
            next_reason = termination_reason if termination_reason is not None else session['termination_reason']

            events = session['event_log']
            if event:
                events.append(event)

            next_end_time = session['end_time']
            if next_status != 'active' and next_end_time is None:
                next_end_time = datetime.utcnow().isoformat(sep=' ', timespec='seconds')

            cursor = self.conn.cursor()
            cursor.execute(
                '''
                UPDATE ext_proctoring_sessions
                SET warnings_count = ?,
                    status = ?,
                    termination_reason = ?,
                    event_log = ?,
                    end_time = ?
                WHERE session_id = ?
                ''',
                (
                    next_warnings,
                    next_status,
                    next_reason,
                    self._serialize_event_log(events),
                    next_end_time,
                    session_id
                )
            )
            self.conn.commit()
            return True, 'Proctoring session updated'
        except Exception as e:
            return False, f'Error updating proctoring session: {str(e)}'

    def end_proctoring_session(
        self,
        session_id: int,
        status: str,
        termination_reason: str = None,
        event: dict = None
    ) -> Tuple[bool, str]:
        """Mark a proctoring session as completed or terminated."""
        try:
            session = self.get_proctoring_session(session_id)
            if not session:
                return False, 'Proctoring session not found'

            events = session['event_log']
            if event:
                events.append(event)

            cursor = self.conn.cursor()
            cursor.execute(
                '''
                UPDATE ext_proctoring_sessions
                SET status = ?,
                    termination_reason = ?,
                    event_log = ?,
                    end_time = CURRENT_TIMESTAMP
                WHERE session_id = ?
                ''',
                (
                    status,
                    termination_reason if termination_reason is not None else session['termination_reason'],
                    self._serialize_event_log(events),
                    session_id
                )
            )
            self.conn.commit()
            return True, 'Proctoring session ended'
        except Exception as e:
            return False, f'Error ending proctoring session: {str(e)}'

    def list_proctoring_sessions(self, limit: int = 100) -> List[dict]:
        """List recent proctoring sessions."""
        cursor = self.conn.cursor()
        cursor.execute(
            '''
            SELECT * FROM ext_proctoring_sessions
            ORDER BY session_id DESC
            LIMIT ?
            ''',
            (limit,)
        )
        return [self._format_session_row(row) for row in cursor.fetchall()]

    def delete_proctoring_session(self, session_id: int) -> Tuple[bool, str]:
        """Delete a single proctoring session."""
        try:
            cursor = self.conn.cursor()
            cursor.execute(
                'DELETE FROM ext_proctoring_sessions WHERE session_id = ?',
                (session_id,)
            )
            if cursor.rowcount > 0:
                self.conn.commit()
                return True, 'Proctoring session deleted'
            return False, 'Proctoring session not found'
        except Exception as e:
            return False, f'Error deleting proctoring session: {str(e)}'

    def delete_all_proctoring_sessions(self) -> Tuple[bool, str, int]:
        """Delete all proctoring sessions."""
        try:
            cursor = self.conn.cursor()
            cursor.execute('DELETE FROM ext_proctoring_sessions')
            deleted = cursor.rowcount if cursor.rowcount is not None else 0
            self.conn.commit()
            return True, 'All proctoring sessions deleted', deleted
        except Exception as e:
            return False, f'Error deleting all proctoring sessions: {str(e)}', 0

    # ── Lifecycle ──────────────────────────────────────────────────────

    def close(self):
        """Close database connection."""
        if self.conn:
            self.conn.close()
            self.conn = None

    def __enter__(self):
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        self.close()
