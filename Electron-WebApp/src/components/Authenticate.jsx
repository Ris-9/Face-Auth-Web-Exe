import React, { useState, useRef } from 'react';
import { Camera, Shield, CheckCircle, XCircle, Loader } from 'lucide-react';

const Authenticate = ({ apiUrl }) => {
  const [mode, setMode] = useState('identify'); // 'identify' or 'verify'
  const [selectedUser, setSelectedUser] = useState('');
  const [users, setUsers] = useState([]);
  const [preview, setPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);

  React.useEffect(() => {
    fetchUsers();
    return () => stopCamera();
  }, []);

  const fetchUsers = async () => {
    try {
      const response = await fetch(`${apiUrl}/users`);
      const data = await response.json();
      if (data.users) {
        setUsers(data.users);
      }
    } catch (error) {
      console.error('Failed to fetch users:', error);
    }
  };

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
      
      setPreview(canvas.toDataURL('image/jpeg'));
      stopCamera();
    }
  };

  const handleAuthenticate = async () => {
    if (!preview) {
      setResult({ success: false, message: 'Please capture an image' });
      return;
    }

    if (mode === 'verify' && !selectedUser) {
      setResult({ success: false, message: 'Please select a user to verify' });
      return;
    }

    setLoading(true);
    setResult(null);

    try {
      const body = { image: preview };
      if (mode === 'verify') {
        body.username = selectedUser;
      }

      const response = await fetch(`${apiUrl}/authenticate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const data = await response.json();
      setResult(data);
    } catch (error) {
      setResult({ success: false, authenticated: false, message: 'Authentication failed: ' + error.message });
    } finally {
      setLoading(false);
    }
  };

  const retake = () => {
    setPreview(null);
    setResult(null);
    startCamera();
  };

  return (
    <div className="h-screen overflow-hidden bg-zinc-50">
      <div className="h-full flex flex-col">
        {/* Header */}
        <div className="bg-white px-8 py-4">
          <h1 className="text-2xl font-bold text-zinc-900">Authentication</h1>
          <p className="text-sm text-zinc-500 mt-1">Verify user identity with facial recognition</p>
        </div>

        {/* Main Content */}
        <div className="flex-1 flex gap-6 p-6 overflow-hidden">
          {/* LEFT - Camera (Max Space) */}
          <div className="flex-1 flex flex-col gap-4">
            {/* Mode Selection */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <label className="block text-sm font-medium text-zinc-700 mb-3">
                Authentication Mode
              </label>
              <div className="flex gap-3">
                <button
                  onClick={() => setMode('identify')}
                  className={`flex-1 px-4 py-2.5 rounded-lg transition-colors ${
                    mode === 'identify'
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300'
                  }`}
                >
                  Identify (1:N)
                </button>
                <button
                  onClick={() => setMode('verify')}
                  className={`flex-1 px-4 py-2.5 rounded-lg transition-colors ${
                    mode === 'verify'
                      ? 'bg-zinc-900 text-white'
                      : 'bg-zinc-200 text-zinc-700 hover:bg-zinc-300'
                  }`}
                >
                  Verify (1:1)
                </button>
              </div>

              {mode === 'verify' && (
                <div className="mt-4">
                  <label className="block text-sm font-medium text-zinc-700 mb-2">
                    Select User
                  </label>
                  <select
                    value={selectedUser}
                    onChange={(e) => setSelectedUser(e.target.value)}
                    className="w-full px-4 py-2.5 bg-zinc-50 rounded-lg focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  >
                    <option value="">Choose a user...</option>
                    {users.map((user) => (
                      <option key={user.id} value={user.username}>
                        {user.username}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {/* Camera */}
            <div className="bg-white rounded-lg shadow-sm overflow-hidden flex-1 flex flex-col p-6">
              <div className="relative flex-1 bg-white rounded-lg overflow-hidden">
                {!preview ? (
                  <>
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      className="w-full h-full object-cover transform scale-x-[-1] rounded-lg"
                    />
                    <canvas ref={canvasRef} className="hidden" />
                  </>
                ) : (
                  <img 
                    src={preview} 
                    alt="Captured" 
                    className="w-full h-full object-cover transform scale-x-[-1] rounded-lg"
                  />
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

          {/* RIGHT - Controls & Results */}
          <div className="w-96 flex flex-col gap-4 overflow-auto">
            {/* Authenticate Button */}
            <div className="bg-white rounded-lg shadow-sm p-6">
              <button
                onClick={handleAuthenticate}
                disabled={loading || !preview}
                className="w-full px-4 py-3 bg-zinc-900 text-white rounded-lg hover:bg-zinc-800 disabled:bg-zinc-300 disabled:cursor-not-allowed transition-colors flex items-center justify-center gap-2"
              >
                {loading ? (
                  <>
                    <Loader className="w-4 h-4 animate-spin" />
                    Authenticating...
                  </>
                ) : (
                  <>
                    <Shield className="w-4 h-4" />
                    Authenticate
                  </>
                )}
              </button>
            </div>

            {/* Authentication Result */}
            {result && (
              <div className={`rounded-lg shadow-sm p-6 ${
                result.authenticated 
                  ? 'bg-emerald-50' 
                  : 'bg-red-50'
              }`}>
                <div className="flex items-start gap-4">
                  {result.authenticated ? (
                    <div className="p-3 bg-emerald-100 rounded-full">
                      <CheckCircle className="w-6 h-6 text-emerald-600" />
                    </div>
                  ) : (
                    <div className="p-3 bg-red-100 rounded-full">
                      <XCircle className="w-6 h-6 text-red-600" />
                    </div>
                  )}

                  <div className="flex-1">
                    <h3 className={`text-lg font-semibold ${
                      result.authenticated ? 'text-emerald-900' : 'text-red-900'
                    }`}>
                      {result.authenticated ? 'Authentication Successful' : 'Authentication Failed'}
                    </h3>
                    <p className={`text-sm mt-1 ${
                      result.authenticated ? 'text-emerald-700' : 'text-red-700'
                    }`}>
                      {result.message}
                    </p>

                    {result.user && (
                      <div className="mt-4 pt-4 border-t border-emerald-200">
                        <dl className="space-y-2">
                          <div className="flex justify-between">
                            <dt className="text-sm text-emerald-700">Username</dt>
                            <dd className="text-sm font-medium text-emerald-900">{result.user.username}</dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-sm text-emerald-700">User ID</dt>
                            <dd className="text-sm font-medium text-emerald-900">{result.user.id}</dd>
                          </div>
                          <div className="flex justify-between">
                            <dt className="text-sm text-emerald-700">Confidence</dt>
                            <dd className="text-sm font-medium text-emerald-900">
                              {(result.user.similarity * 100).toFixed(1)}%
                            </dd>
                          </div>
                        </dl>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Authenticate;