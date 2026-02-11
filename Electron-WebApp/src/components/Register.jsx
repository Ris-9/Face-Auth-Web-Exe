import React, { useState, useRef } from 'react';
import { Camera, CheckCircle, XCircle, Loader } from 'lucide-react';

const Register = ({ apiUrl }) => {
  const [username, setUsername] = useState('');
  const [image, setImage] = useState(null);
  const [preview, setPreview] = useState(null);
  const [detection, setDetection] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  const startCamera = async () => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ 
        video: { width: 1280, height: 720 } 
      });
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        streamRef.current = stream;
      }
    } catch (error) {
      console.error('Camera access denied:', error);
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
  };

  const captureImage = () => {
    if (videoRef.current && canvasRef.current) {
      const video = videoRef.current;
      const canvas = canvasRef.current;
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(video, 0, 0);
      
      canvas.toBlob((blob) => {
        setImage(blob);
        setPreview(canvas.toDataURL('image/jpeg'));
        stopCamera();
        detectFace(canvas.toDataURL('image/jpeg'));
      }, 'image/jpeg');
    }
  };

  const detectFace = async (imageData) => {
    setLoading(true);
    try {
      const response = await fetch(`${apiUrl}/detect`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: imageData })
      });
      const data = await response.json();
      setDetection(data);
    } catch (error) {
      console.error('Face detection failed:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleRegister = async () => {
    if (!username || !preview) {
      setResult({ success: false, message: 'Please provide username and capture image' });
      return;
    }

    setLoading(true);
    setResult(null);

    try {
      const response = await fetch(`${apiUrl}/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username,
          image: preview
        })
      });

      const data = await response.json();
      setResult(data);

      if (data.success) {
        setTimeout(() => {
          setUsername('');
          setImage(null);
          setPreview(null);
          setDetection(null);
          setResult(null);
        }, 3000);
      }
    } catch (error) {
      setResult({ success: false, message: 'Registration failed: ' + error.message });
    } finally {
      setLoading(false);
    }
  };

  const retake = () => {
    setImage(null);
    setPreview(null);
    setDetection(null);
    setResult(null);
    startCamera();
  };

  React.useEffect(() => {
    return () => stopCamera();
  }, []);

  return (
    <div className="h-screen overflow-hidden bg-zinc-50">
      <div className="h-full flex flex-col">
        {/* Header */}
        <div className="bg-white px-8 py-4">
          <h1 className="text-2xl font-bold text-zinc-900">Register New User</h1>
          <p className="text-sm text-zinc-500 mt-1">Capture facial data for authentication</p>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex gap-6 p-6 overflow-hidden">
          {/* LEFT - Camera (Max Space) */}
          <div className="flex-1 flex flex-col">
            <div className="bg-white rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col p-6">
              <div className="relative flex-1 bg-white rounded-lg overflow-hidden">
                {!preview ? (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
className="w-full h-full object-cover transform scale-x-[-1] rounded-lg  bg-zinc-100"
                    />
                    <canvas ref={canvasRef} className="hidden" />
                  </>
                ) : (
                  <img src={preview} alt="Captured" className="w-full h-full object-cover rounded-lg transform scale-x-[-1]" />
                )}
              </div>

              {/* Camera Controls */}
              <div className="pt-6 flex gap-3">
                {!preview ? (
                  <>
                    <button
                      onClick={startCamera}
                      className="flex-1 px-4 py-3 bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 transition-colors flex items-center justify-center gap-2"
                    >
                      <Camera className="w-5 h-5" />
                      Start Camera
                    </button>
                    <button
                      onClick={captureImage}
                      className="flex-1 px-4 py-3 bg-zinc-200 text-zinc-700 rounded-lg hover:bg-zinc-300 transition-colors"
                    >
                      Capture
                    </button>
                  </>
                ) : (
                  <button
                    onClick={retake}
                    className="w-full px-4 py-3 bg-zinc-200 text-zinc-700 rounded-lg hover:bg-zinc-300 transition-colors"
                  >
                    Retake Photo
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* RIGHT - Controls & Status */}
          <div className="w-96 flex flex-col gap-4 overflow-auto">
            {/* Username Input */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <label className="block text-sm font-medium text-zinc-700 mb-2">
                Username
              </label>
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Enter unique username"
                className="w-full px-4 py-2.5 bg-zinc-50 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-900"
              />
            </div>

            {/* Detection Status */}
            {detection && (
              <div className="bg-white rounded-lg shadow-sm p-6">
                <h3 className="text-sm font-medium text-zinc-700 mb-4">Detection Status</h3>
                
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-3 bg-zinc-50 rounded-lg">
                    <span className="text-sm text-zinc-700">Face Detected</span>
                    {detection.face_detected ? (
                      <CheckCircle className="w-5 h-5 text-emerald-600" />
                    ) : (
                      <XCircle className="w-5 h-5 text-red-600" />
                    )}
                  </div>

                  {detection.liveness && (
                    <div className="flex items-center justify-between p-3 bg-zinc-50 rounded-lg">
                      <span className="text-sm text-zinc-700">Liveness Check</span>
                      {detection.liveness.is_live ? (
                        <CheckCircle className="w-5 h-5 text-emerald-600" />
                      ) : (
                        <XCircle className="w-5 h-5 text-red-600" />
                      )}
                    </div>
                  )}

                  {detection.liveness?.details && (
                    <div className="p-3 bg-zinc-50 rounded-lg">
                      <p className="text-xs text-zinc-600">
                        {detection.liveness.details.message}
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Register Button */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <button
                onClick={handleRegister}
                disabled={loading || !username || !preview}
                className="w-full px-4 py-3 bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 disabled:bg-zinc-300 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <Loader className="w-4 h-4 animate-spin" />
                    Processing...
                  </>
                ) : (
                  'Register User'
                )}
              </button>

              {result && (
                <div className={`mt-4 p-4 rounded-lg ${
                  result.success 
                    ? 'bg-emerald-50' 
                    : 'bg-red-50'
                }`}>
                  <div className="flex items-start gap-3">
                    {result.success ? (
                      <CheckCircle className="w-5 h-5 text-emerald-600 flex-shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />
                    )}
                    <div>
                      <p className={`text-sm font-medium ${
                        result.success ? 'text-emerald-900' : 'text-red-900'
                      }`}>
                        {result.success ? 'Success' : 'Error'}
                      </p>
                      <p className={`text-sm mt-1 ${
                        result.success ? 'text-emerald-700' : 'text-red-700'
                      }`}>
                        {result.message}
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default Register;