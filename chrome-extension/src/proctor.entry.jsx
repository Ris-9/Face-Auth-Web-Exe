import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PageShell, fetchJson, sendMessage, useCapturePhoto, waitForVideoReady } from './common.jsx';

function ProctorApp() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const targetTabId = Number(params.get('targetTabId'));
  const targetUrl = params.get('targetUrl') || '';
  const origin = params.get('origin') || '';

  const [backendUrl, setBackendUrl] = useState('http://127.0.0.1:5000/api');
  const [username, setUsername] = useState('');
  const [session, setSession] = useState(null);
  const [activity, setActivity] = useState([]);
  const [liveCameraActive, setLiveCameraActive] = useState(false);
  const liveVideoRef = useRef(null);
  const liveCanvasRef = useRef(null);
  const liveStreamRef = useRef(null);
  const intervalRef = useRef(null);
  const verifyingRef = useRef(false);
  const sessionRef = useRef(null);
  const lastTabWarningTimeRef = useRef(0);
  const registerCapture = useCapturePhoto({ previewHeight: 220 });

  useEffect(() => {
    sessionRef.current = session;
  }, [session]);

  useEffect(() => {
    sendMessage({ type: 'GET_BACKEND_URL' }).then((response) => {
      setBackendUrl(response.backendUrl);
    }).catch((error) => addActivity('Backend Error', error.message));
    return () => stopLiveCamera();
  }, []);

  // Listen for tab warnings from the service worker
  useEffect(() => {
    const onStorageChanged = (changes, areaName) => {
      if (areaName !== 'session') return;

      if (changes.proctorTabWarning?.newValue) {
        const warning = changes.proctorTabWarning.newValue;
        addActivity('Tab Warning ⚠️', 'A new tab was opened during proctoring.');

        chrome.storage.session.get('proctorSessionState').then((result) => {
          const updatedSession = result.proctorSessionState;
          if (updatedSession) {
            sessionRef.current = updatedSession;
            setSession(updatedSession);

            if (warning.shouldTerminate) {
              stopLiveCamera();
              addActivity('Session Terminated', 'Proctoring terminated: too many tab switches.');
            }
          }
        });
      }
    };

    chrome.storage.onChanged.addListener(onStorageChanged);
    return () => chrome.storage.onChanged.removeListener(onStorageChanged);
  }, []);

  useEffect(() => {
    if (!liveCameraActive || !liveStreamRef.current || !liveVideoRef.current) {
      return;
    }

    liveVideoRef.current.srcObject = liveStreamRef.current;
    liveVideoRef.current.play().catch(() => {});
  }, [liveCameraActive]);

  const addActivity = (title, message) => {
    setActivity((current) => [
      { id: crypto.randomUUID(), title, message },
      ...current
    ].slice(0, 12));
  };

  const registerUser = async () => {
    if (!username.trim()) {
      addActivity('Username Required', 'Enter a username before registering.');
      return;
    }
    if (!registerCapture.capturedImage) {
      addActivity('Photo Required', 'Capture a registration photo first.');
      return;
    }

    try {
      const data = await fetchJson(`${backendUrl}/proctoring/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          image: registerCapture.capturedImage
        })
      });
      addActivity('Registration Complete', `${data.message}. This identity is kept only for the current proctoring flow.`);
    } catch (error) {
      addActivity('Registration Failed', error.message);
    }
  };

  const startLiveCamera = async () => {
    if (liveStreamRef.current) {
      return true;
    }

    setLiveCameraActive(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 960 }, height: { ideal: 540 }, facingMode: 'user' }
      });
      liveStreamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        await liveVideoRef.current.play();
        await waitForVideoReady(liveVideoRef.current, 4000);
      }
      return true;
    } catch (error) {
      setLiveCameraActive(false);
      addActivity('Camera Error', `${error.name}: ${error.message}`);
      return false;
    }
  };

  const stopLiveCamera = () => {
    if (intervalRef.current) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((track) => track.stop());
      liveStreamRef.current = null;
    }
    setLiveCameraActive(false);
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  };

  const captureLiveFrame = () => {
    if (!liveVideoRef.current || !liveCanvasRef.current || !liveStreamRef.current) {
      return null;
    }
    if (liveVideoRef.current.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
      return null;
    }
    liveCanvasRef.current.width = liveVideoRef.current.videoWidth;
    liveCanvasRef.current.height = liveVideoRef.current.videoHeight;
    const ctx = liveCanvasRef.current.getContext('2d');
    ctx.drawImage(liveVideoRef.current, 0, 0, liveCanvasRef.current.width, liveCanvasRef.current.height);
    return liveCanvasRef.current.toDataURL('image/jpeg', 0.88);
  };

  const beginProctoring = async () => {
    if (!origin || !targetUrl || !targetTabId) {
      addActivity('No Target Site', 'Open a regular website before launching proctoring.');
      return;
    }
    if (!username.trim()) {
      addActivity('Username Required', 'Register the user first.');
      return;
    }

    const cameraStarted = await startLiveCamera();
    if (!cameraStarted) {
      return;
    }

    const frame = captureLiveFrame();
    if (!frame) {
      addActivity('Frame Unavailable', 'The live camera feed did not become ready. Try starting proctoring again.');
      stopLiveCamera();
      return;
    }

    try {
      const startData = await fetchJson(`${backendUrl}/proctoring/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: username.trim(),
          max_warnings: 5,
          check_interval_seconds: 3
        })
      });

      const verifyData = await fetchJson(`${backendUrl}/proctoring/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: startData.session.session_id,
          username: username.trim(),
          image: frame
        })
      });

      if (!verifyData.verified) {
        throw new Error(verifyData.message || 'Initial verification failed');
      }

      sessionRef.current = verifyData.session;
      setSession(verifyData.session);
      await sendMessage({ type: 'SET_PROCTOR_SESSION_STATE', sessionState: verifyData.session });

      const currentTab = await chrome.tabs.query({ active: true, currentWindow: true });
      await sendMessage({
        type: 'COMPLETE_TAB_AUTH',
        targetTabId,
        targetUrl,
        origin,
        username: username.trim(),
        closeCurrentTab: false,
        currentTabId: currentTab[0]?.id
      });

      intervalRef.current = window.setInterval(verifyLoop, verifyData.session.check_interval_seconds * 1000);
      addActivity('Proctoring Started', `${username.trim()} is now being monitored for ${origin}.`);
    } catch (error) {
      addActivity('Proctoring Failed', error.message);
      stopLiveCamera();
    }
  };

  const verifyLoop = async () => {
    const activeSession = sessionRef.current;

    if (!activeSession || verifyingRef.current) {
      return;
    }
    const frame = captureLiveFrame();
    if (!frame) {
      return;
    }
    verifyingRef.current = true;
    try {
      // 1. Check open tabs
      const tabs = await chrome.tabs.query({});
      let externalTabs = 0;
      for (const t of tabs) {
        const url = t.pendingUrl || t.url || '';
        if (url && url.startsWith(chrome.runtime.getURL(''))) continue;
        if (url.startsWith('chrome-devtools://')) continue;
        externalTabs++;
      }

      if (externalTabs > 1) {
        const now = Date.now();
        // Give a 3-second cooldown between warnings for keeping tabs open
        if (now - lastTabWarningTimeRef.current > 3000) {
          lastTabWarningTimeRef.current = now;
          const wData = await fetchJson(`${backendUrl}/proctoring/warn`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              session_id: activeSession.session_id,
              reason: 'multiple_tabs',
              message: `Multiple tabs are open (${externalTabs} active external tabs).`
            })
          });

          if (wData.session) {
            sessionRef.current = wData.session;
            setSession(wData.session);
            await sendMessage({ type: 'SET_PROCTOR_SESSION_STATE', sessionState: wData.session });
            addActivity('Tab Warning ⚠️', `Multiple tabs detected. Close unauthorized tabs immediately or your session will terminate.`);
          }
          if (wData.should_terminate) {
            await handleTermination(wData.reason, wData.session);
            return;
          }
        }
      }

      // 2. Perform Face Auth
      const data = await fetchJson(`${backendUrl}/proctoring/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: activeSession.session_id,
          username: activeSession.username,
          image: frame
        })
      });
      sessionRef.current = data.session;
      setSession(data.session);
      await sendMessage({ type: 'SET_PROCTOR_SESSION_STATE', sessionState: data.session });
      if (data.should_terminate) {
        await handleTermination(data.reason, data.session);
      }
    } catch (error) {
      if (error.message.toLowerCase().includes('not found')) {
        window.clearInterval(intervalRef.current);
        stopLiveCamera();
        sessionRef.current = null;
        setSession(null);
        sendMessage({ type: 'CLEAR_PROCTOR_SESSION_STATE' });
        addActivity('Session Was Closed', 'The proctoring session was deleted remotely.');
      } else {
        addActivity('Verification Error', error.message);
      }
    } finally {
      verifyingRef.current = false;
    }
  };

  const handleTermination = async (reason, nextSession) => {
    stopLiveCamera();
    sessionRef.current = { ...nextSession, status: 'terminated', termination_reason: reason };
    setSession({ ...nextSession, status: 'terminated', termination_reason: reason });
    await sendMessage({ type: 'CLEAR_PROCTOR_SESSION_STATE' });
    await sendMessage({
      type: 'LOCK_AND_REDIRECT',
      targetTabId,
      targetUrl,
      origin,
      username: nextSession.username,
      reason
    });
    addActivity('Session Terminated', `The protected site was locked because of ${reason.replaceAll('_', ' ')}.`);
  };

  const endProctoring = async () => {
    if (!session) {
      return;
    }
    try {
      const data = await fetchJson(`${backendUrl}/proctoring/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          session_id: session.session_id,
          status: 'completed_pass'
        })
      });
      stopLiveCamera();
      sessionRef.current = data.session;
      setSession(data.session);
      await sendMessage({ type: 'CLEAR_PROCTOR_SESSION_STATE' });
      addActivity('Proctoring Ended', `Session ${data.session.session_id} ended manually.`);
    } catch (error) {
      if (error.message.toLowerCase().includes('not found')) {
        stopLiveCamera();
        sessionRef.current = null;
        setSession(null);
        sendMessage({ type: 'CLEAR_PROCTOR_SESSION_STATE' });
        addActivity('Ended Orphaned Session', 'Cleaned up local state because the session was deleted remotely.');
      } else {
        addActivity('End Failed', error.message);
      }
    }
  };

  return (
    <PageShell
      kicker="User Proctoring"
      title="Register and start proctoring"
      subtitle="Capture a registration photo to create your identity for this session. The proctoring session is logged securely, while the live camera performs continuous facial verification."
    >
      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>{origin || 'Open a regular website first'}</h2>
            <p className="panel-subtitle">The active site will reopen once proctoring starts successfully.</p>
          </div>
          <span className={session?.status === 'active' ? 'pill pill-success' : 'pill pill-neutral'}>
            {session?.status === 'active' ? 'Live' : 'Idle'}
          </span>
        </div>

        <div className="auth-grid">
          <div>
            <label className="field">
              <span>Username</span>
              <input value={username} onChange={(event) => setUsername(event.target.value)} placeholder="Enter your username" />
            </label>
            {registerCapture.cameraElement}
            <div className="actions" style={{ marginTop: 14 }}>
              <button className="btn btn-primary" onClick={registerCapture.onCaptureClick} disabled={registerCapture.busy}>
                {registerCapture.captureButtonLabel}
              </button>
              <button className="btn btn-success" onClick={registerUser}>
                Register Face
              </button>
            </div>
          </div>

          <div className="surface-card">
            <strong>Session Controls</strong>
            <p>1. Capture one registration photo.</p>
            <p>2. Register the user.</p>
            <p>3. Start proctoring to reopen the site and begin continuous checks.</p>
            <div className="actions stacked" style={{ marginTop: 14 }}>
              <button className="btn btn-primary" onClick={beginProctoring} disabled={session?.status === 'active'}>
                Start Proctoring
              </button>
              <button className="btn btn-danger" onClick={endProctoring} disabled={session?.status !== 'active'}>
                End Proctoring
              </button>
            </div>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Current Session</h2>
            <p className="panel-subtitle">Live summary of the active proctoring state.</p>
          </div>
        </div>
        <div className="summary-grid">
          <div className="summary-card">
            <span className="summary-label">Session</span>
            <strong>{session ? `#${session.session_id}` : 'Not started'}</strong>
          </div>
          <div className="summary-card">
            <span className="summary-label">Warnings</span>
            <strong>{session ? `${session.warnings_count} / ${session.max_warnings}` : '0 / 0'}</strong>
          </div>
          <div className="summary-card">
            <span className="summary-label">Status</span>
            <strong>{session ? (session.termination_reason || session.status) : 'Idle'}</strong>
          </div>
        </div>

        {(liveCameraActive || session?.status === 'active') && (
          <div className="live-preview-section">
            <div className="camera-box camera-box-compact">
              <video ref={liveVideoRef} className="camera-video" autoPlay playsInline muted />
              <canvas ref={liveCanvasRef} hidden />
            </div>
          </div>
        )}
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Activity</h2>
            <p className="panel-subtitle">Registration and live proctoring updates.</p>
          </div>
        </div>
        <div className="list">
          {activity.length === 0 ? (
            <div className="surface-card">
              <strong>Waiting</strong>
              <p>Capture a photo and register the user first.</p>
            </div>
          ) : (
            activity.map((item) => (
              <div className="log-entry" key={item.id}>
                <strong>{item.title}</strong>
                <span>{item.message}</span>
              </div>
            ))
          )}
        </div>
      </section>
    </PageShell>
  );
}

createRoot(document.getElementById('root')).render(<ProctorApp />);
