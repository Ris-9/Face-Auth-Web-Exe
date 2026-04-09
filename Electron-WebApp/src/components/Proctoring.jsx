import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle,
  Loader,
  Shield,
  Square,
  UserCheck,
  Video,
  VideoOff
} from 'lucide-react';

const DEFAULT_MAX_WARNINGS = 5;
const DEFAULT_CHECK_INTERVAL_SECONDS = 3;

const reasonLabels = {
  no_face: 'No face detected',
  multiple_faces: 'Multiple faces detected',
  wrong_face: 'Wrong person detected'
};

const Proctoring = ({ apiUrl }) => {
  const [users, setUsers] = useState([]);
  const [selectedUser, setSelectedUser] = useState('');
  const [maxWarnings, setMaxWarnings] = useState(DEFAULT_MAX_WARNINGS);
  const [checkIntervalSeconds, setCheckIntervalSeconds] = useState(DEFAULT_CHECK_INTERVAL_SECONDS);
  const [cameraReady, setCameraReady] = useState(false);
  const [starting, setStarting] = useState(false);
  const [ending, setEnding] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [session, setSession] = useState(null);
  const [sessionOutcome, setSessionOutcome] = useState(null);
  const [latestVerification, setLatestVerification] = useState(null);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const intervalRef = useRef(null);
  const verifyInFlightRef = useRef(false);
  const sessionRef = useRef(null);

  useEffect(() => {
    fetchUsers();
    return () => {
      stopVerificationLoop();
      stopCamera();
    };
  }, []);

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    if (session?.status === 'active' && !sessionOutcome) {
      startVerificationLoop(session.check_interval_seconds);
      return;
    }

    stopVerificationLoop();
  }, [session?.session_id, session?.status, session?.check_interval_seconds, sessionOutcome]);

  const fetchUsers = async () => {
    try {
      const response = await fetch(`${apiUrl}/users`);
      const data = await response.json();
      if (data.users) {
        setUsers(data.users);
      }
    } catch (fetchError) {
      setError(`Failed to fetch users: ${fetchError.message}`);
    }
  };

  const startCamera = async () => {
    if (streamRef.current) {
      return true;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' }
      });

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      streamRef.current = stream;
      setCameraReady(true);
      return true;
    } catch (cameraError) {
      setCameraReady(false);
      setError(`Unable to access camera: ${cameraError.message}`);
      return false;
    }
  };

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraReady(false);
  };

  const captureFrame = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;

    if (!video || !canvas || video.readyState !== video.HAVE_ENOUGH_DATA) {
      return null;
    }

    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const context = canvas.getContext('2d');
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.85);
  };

  const stopVerificationLoop = () => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  };

  const endSession = async (status, terminationReason = null, preserveOutcome = false, sessionOverride = null) => {
    const activeSession = sessionOverride || sessionRef.current;
    if (!activeSession?.session_id) {
      return;
    }

    setEnding(true);
    stopVerificationLoop();

    try {
      const response = await fetch(`${apiUrl}/proctoring/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: activeSession.session_id,
          status,
          termination_reason: terminationReason
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to end session');
      }

      setSession(data.session);
      if (!preserveOutcome) {
        setSessionOutcome(status);
      }
      setInfoMessage(
        status === 'terminated'
          ? 'Proctoring session terminated.'
          : 'Proctoring session completed successfully.'
      );
    } catch (endError) {
      setError(endError.message);
    } finally {
      setEnding(false);
      stopCamera();
    }
  };

  const verifyFrame = async () => {
    const activeSession = sessionRef.current;
    if (!activeSession || activeSession.status !== 'active' || verifyInFlightRef.current) {
      return;
    }

    const frame = captureFrame();
    if (!frame) {
      return;
    }

    verifyInFlightRef.current = true;
    setVerifying(true);
    setError('');

    try {
      const response = await fetch(`${apiUrl}/proctoring/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: activeSession.session_id,
          username: activeSession.username,
          image: frame
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Verification failed');
      }

      setSession(data.session);
      setLatestVerification(data);
      setInfoMessage(
        data.verified
          ? 'Candidate verified on latest check.'
          : reasonLabels[data.reason] || 'Verification warning received.'
      );

      if (data.should_terminate) {
        setSessionOutcome('terminated');
        await endSession('terminated', data.reason, true, data.session);
      }
    } catch (verifyError) {
      setError(verifyError.message);
    } finally {
      verifyInFlightRef.current = false;
      setVerifying(false);
    }
  };

  const startVerificationLoop = (intervalSeconds) => {
    stopVerificationLoop();
    window.setTimeout(() => {
      verifyFrame();
    }, 0);
    intervalRef.current = setInterval(() => {
      verifyFrame();
    }, intervalSeconds * 1000);
  };

  const handleStartSession = async () => {
    if (!selectedUser) {
      setError('Select a registered user to begin proctoring.');
      return;
    }

    setStarting(true);
    setError('');
    setInfoMessage('');
    setSessionOutcome(null);
    setLatestVerification(null);

    const cameraStarted = await startCamera();
    if (!cameraStarted) {
      setStarting(false);
      return;
    }

    try {
      const response = await fetch(`${apiUrl}/proctoring/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: selectedUser,
          max_warnings: maxWarnings,
          check_interval_seconds: checkIntervalSeconds
        })
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        throw new Error(data.message || 'Failed to start proctoring');
      }

      setSession(data.session);
      setInfoMessage(`Monitoring started for ${data.session.username}.`);
    } catch (startError) {
      stopCamera();
      setError(startError.message);
    } finally {
      setStarting(false);
    }
  };

  const handleManualStop = async () => {
    setSessionOutcome('completed_pass');
    await endSession('completed_pass');
  };

  const resetScreen = () => {
    stopVerificationLoop();
    stopCamera();
    setSession(null);
    setSessionOutcome(null);
    setLatestVerification(null);
    setError('');
    setInfoMessage('');
  };

  const warningCount = session?.warnings_count ?? 0;
  const maxAllowedWarnings = session?.max_warnings ?? maxWarnings;
  const sessionEnded = sessionOutcome === 'terminated' || sessionOutcome === 'completed_pass';

  return (
    <div className="h-screen overflow-hidden bg-zinc-50">
      <div className="h-full flex flex-col">
        <div className="bg-white px-8 py-4 border-b border-zinc-200">
          <h1 className="text-2xl font-bold text-zinc-900">Proctoring Mode</h1>
          <p className="text-sm text-zinc-500 mt-1">
            Continuous face verification for a single registered candidate
          </p>
        </div>

        <div className="flex-1 flex gap-6 p-6 overflow-hidden">
          <div className="flex-1 flex flex-col gap-4">
            <div className="bg-white rounded-xl border border-zinc-200 shadow-sm overflow-hidden flex-1 flex flex-col">
              <div className="relative flex-1 bg-black">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className="w-full h-full object-cover transform scale-x-[-1]"
                />
                <canvas ref={canvasRef} className="hidden" />

                {!cameraReady && (
                  <div className="absolute inset-0 flex items-center justify-center text-white">
                    <div className="text-center">
                      <Camera className="w-16 h-16 mx-auto mb-4 opacity-60" />
                      <p className="text-lg font-medium">Camera idle</p>
                      <p className="text-sm text-zinc-300 mt-1">
                        Start a session to begin continuous verification
                      </p>
                    </div>
                  </div>
                )}

                {verifying && (
                  <div className="absolute top-4 right-4 px-3 py-2 rounded-lg bg-zinc-900/85 text-white flex items-center gap-2">
                    <Loader className="w-4 h-4 animate-spin" />
                    <span className="text-sm">Checking frame...</span>
                  </div>
                )}
              </div>

              <div className="p-4 bg-zinc-50 border-t border-zinc-200 flex gap-3">
                <button
                  onClick={cameraReady ? stopCamera : startCamera}
                  disabled={Boolean(session)}
                  className={`flex-1 py-3 rounded-lg font-medium flex items-center justify-center gap-2 ${
                    cameraReady
                      ? 'bg-red-600 text-white'
                      : 'bg-zinc-900 text-white disabled:bg-zinc-300'
                  }`}
                >
                  {cameraReady ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
                  {cameraReady ? 'Stop Camera' : 'Preview Camera'}
                </button>

                {session && !sessionEnded && (
                  <button
                    onClick={handleManualStop}
                    disabled={ending}
                    className="flex-1 py-3 rounded-lg font-medium flex items-center justify-center gap-2 bg-emerald-600 text-white disabled:bg-zinc-300"
                  >
                    <Square className="w-5 h-5" />
                    {ending ? 'Ending...' : 'End Session'}
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="w-96 flex flex-col gap-4 overflow-auto">
            {!session && !sessionEnded && (
              <div className="bg-white rounded-xl border border-zinc-200 shadow-sm p-6 space-y-5">
                <div>
                  <h2 className="text-lg font-semibold text-zinc-900">Session Setup</h2>
                  <p className="text-sm text-zinc-500 mt-1">
                    Defaults are set to 5 warnings with a 3-second check interval.
                  </p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-700 mb-2">
                    Candidate
                  </label>
                  <select
                    value={selectedUser}
                    onChange={(event) => setSelectedUser(event.target.value)}
                    className="w-full px-4 py-3 rounded-lg border border-zinc-300 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  >
                    <option value="">Select a registered user</option>
                    {users.map((user) => (
                      <option key={user.id} value={user.username}>
                        {user.username}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-700 mb-2">
                    Warning Limit
                  </label>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={maxWarnings}
                    onChange={(event) => setMaxWarnings(Number(event.target.value) || DEFAULT_MAX_WARNINGS)}
                    className="w-full px-4 py-3 rounded-lg border border-zinc-300 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-zinc-700 mb-2">
                    Check Interval (seconds)
                  </label>
                  <input
                    type="number"
                    min="2"
                    max="15"
                    value={checkIntervalSeconds}
                    onChange={(event) => setCheckIntervalSeconds(Number(event.target.value) || DEFAULT_CHECK_INTERVAL_SECONDS)}
                    className="w-full px-4 py-3 rounded-lg border border-zinc-300 bg-zinc-50 focus:outline-none focus:ring-2 focus:ring-zinc-900"
                  />
                </div>

                <button
                  onClick={handleStartSession}
                  disabled={starting || !selectedUser}
                  className="w-full px-4 py-3 rounded-lg bg-zinc-900 text-white font-medium disabled:bg-zinc-300 disabled:cursor-not-allowed flex items-center justify-center gap-2"
                >
                  {starting ? <Loader className="w-4 h-4 animate-spin" /> : <Shield className="w-4 h-4" />}
                  {starting ? 'Starting Session...' : 'Start Proctoring'}
                </button>
              </div>
            )}

            {session && !sessionEnded && (
              <>
                <div className="bg-white rounded-xl border border-zinc-200 shadow-sm p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-sm text-zinc-500">Active Session</p>
                      <h2 className="text-xl font-semibold text-zinc-900 mt-1">{session.username}</h2>
                    </div>
                    <div className="px-3 py-2 rounded-lg bg-emerald-50 text-emerald-700 text-sm font-medium">
                      Live
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3 mt-5">
                    <div className="rounded-lg bg-zinc-50 p-4">
                      <p className="text-xs uppercase tracking-wide text-zinc-500">Warnings</p>
                      <p className="text-2xl font-bold text-zinc-900 mt-1">
                        {warningCount}/{maxAllowedWarnings}
                      </p>
                    </div>
                    <div className="rounded-lg bg-zinc-50 p-4">
                      <p className="text-xs uppercase tracking-wide text-zinc-500">Interval</p>
                      <p className="text-2xl font-bold text-zinc-900 mt-1">
                        {session.check_interval_seconds}s
                      </p>
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-xl border border-zinc-200 shadow-sm p-6">
                  <h3 className="text-lg font-semibold text-zinc-900">Latest Check</h3>

                  {!latestVerification && (
                    <p className="text-sm text-zinc-500 mt-3">
                      Waiting for the first verification frame...
                    </p>
                  )}

                  {latestVerification && (
                    <div className="mt-4 rounded-lg border p-4 bg-zinc-50">
                      <div className="flex items-start gap-3">
                        {latestVerification.verified ? (
                          <CheckCircle className="w-5 h-5 text-emerald-600 mt-0.5" />
                        ) : (
                          <AlertTriangle className="w-5 h-5 text-amber-600 mt-0.5" />
                        )}
                        <div className="flex-1">
                          <p className="font-medium text-zinc-900">
                            {latestVerification.verified
                              ? 'Candidate verified'
                              : reasonLabels[latestVerification.reason] || 'Verification warning'}
                          </p>
                          {typeof latestVerification.similarity === 'number' && (
                            <p className="text-sm text-zinc-600 mt-1">
                              Similarity: {(latestVerification.similarity * 100).toFixed(1)}%
                            </p>
                          )}
                          <p className="text-sm text-zinc-600 mt-1">
                            Session ID: {session.session_id}
                          </p>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </>
            )}

            {sessionEnded && (
              <div className="bg-white rounded-xl border border-zinc-200 shadow-sm p-6">
                <div className="flex items-start gap-4">
                  {sessionOutcome === 'terminated' ? (
                    <div className="p-3 rounded-full bg-red-100">
                      <AlertTriangle className="w-6 h-6 text-red-600" />
                    </div>
                  ) : (
                    <div className="p-3 rounded-full bg-emerald-100">
                      <UserCheck className="w-6 h-6 text-emerald-600" />
                    </div>
                  )}

                  <div className="flex-1">
                    <h2 className="text-xl font-semibold text-zinc-900">
                      {sessionOutcome === 'terminated' ? 'Session Terminated' : 'Session Completed'}
                    </h2>
                    <p className="text-sm text-zinc-600 mt-2">
                      {sessionOutcome === 'terminated'
                        ? `${reasonLabels[session?.termination_reason] || 'Warning limit reached'} caused the session to stop.`
                        : 'The session ended before reaching the warning limit.'}
                    </p>
                  </div>
                </div>

                {session && (
                  <div className="mt-6 grid grid-cols-2 gap-3">
                    <div className="rounded-lg bg-zinc-50 p-4">
                      <p className="text-xs uppercase tracking-wide text-zinc-500">Candidate</p>
                      <p className="text-lg font-semibold text-zinc-900 mt-1">{session.username}</p>
                    </div>
                    <div className="rounded-lg bg-zinc-50 p-4">
                      <p className="text-xs uppercase tracking-wide text-zinc-500">Warnings</p>
                      <p className="text-lg font-semibold text-zinc-900 mt-1">
                        {session.warnings_count}/{session.max_warnings}
                      </p>
                    </div>
                  </div>
                )}

                <button
                  onClick={resetScreen}
                  className="w-full mt-6 px-4 py-3 rounded-lg bg-zinc-900 text-white font-medium"
                >
                  Start Another Session
                </button>
              </div>
            )}

            {(error || infoMessage) && (
              <div className={`rounded-xl border p-4 ${
                error ? 'bg-red-50 border-red-200 text-red-700' : 'bg-blue-50 border-blue-200 text-blue-700'
              }`}>
                <p className="text-sm font-medium">{error || infoMessage}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default Proctoring;
