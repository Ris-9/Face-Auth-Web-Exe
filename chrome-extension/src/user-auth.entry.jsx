import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PageShell, fetchJson, sendMessage, useCapturePhoto } from './common.jsx';

function UserAuthApp() {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const targetTabId = Number(params.get('targetTabId'));
  const targetUrl = params.get('targetUrl') || '';
  const origin = params.get('origin') || '';
  const reason = params.get('reason') || '';

  const [backendUrl, setBackendUrl] = useState('http://127.0.0.1:5000/api');
  const [statusItems, setStatusItems] = useState([]);
  const capture = useCapturePhoto({ previewHeight: 210 });

  useEffect(() => {
    sendMessage({ type: 'GET_BACKEND_URL' }).then((response) => {
      setBackendUrl(response.backendUrl);
    }).catch((error) => addStatus('Backend Error', error.message));
  }, []);

  useEffect(() => {
    if (reason) {
      addStatus('Returned To Verification', `The protected site sent you back because of ${reason.replaceAll('_', ' ')}.`);
    }
  }, [reason]);

  const addStatus = (title, message) => {
    setStatusItems((current) => [
      { id: crypto.randomUUID(), title, message },
      ...current
    ].slice(0, 8));
  };

  const verify = async () => {
    if (!capture.capturedImage) {
      addStatus('Photo Required', 'Capture a face photo before verifying.');
      return;
    }

    try {
      const data = await fetchJson(`${backendUrl}/authenticate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image: capture.capturedImage })
      });

      const currentTab = await chrome.tabs.query({ active: true, currentWindow: true });
      await sendMessage({
        type: 'COMPLETE_TAB_AUTH',
        targetTabId,
        targetUrl,
        origin,
        username: data.user.username,
        closeCurrentTab: currentTab[0]?.id !== targetTabId,
        currentTabId: currentTab[0]?.id
      });
      addStatus('Verified', `${data.user.username} was verified successfully. Returning to the protected site.`);
    } catch (error) {
      addStatus('Verification Failed', error.message);
    }
  };

  return (
    <PageShell
      kicker="Protected Site Verification"
      title="Face verification required"
      subtitle="Capture a photo, verify your face, and return to the protected site. No management tools are available here."
    >
      <section className="panel panel-compact">
        <div className="panel-header">
          <div>
            <h2>{origin || 'Protected site'}</h2>
            <p className="panel-subtitle">Verification uses the registered face database and returns you to the protected tab automatically.</p>
          </div>
        </div>

        <div className="auth-grid">
          <div>
            {capture.cameraElement}
            <div className="actions" style={{ marginTop: 14 }}>
              <button className="btn btn-primary" onClick={capture.onCaptureClick} disabled={capture.busy}>
                {capture.captureButtonLabel}
              </button>
              <button className="btn btn-success" onClick={verify}>
                Verify
              </button>
            </div>
          </div>

          <div className="surface-card">
            <strong>Verification Flow</strong>
            <p>1. Capture a photo.</p>
            <p>2. Click verify.</p>
            <p>3. If a registered face matches, the site unlocks.</p>
          </div>
        </div>
      </section>

      <section className="panel">
        <div className="panel-header">
          <div>
            <h2>Status</h2>
            <p className="panel-subtitle">Live responses from the verification checkpoint.</p>
          </div>
        </div>
        <div className="list">
          {statusItems.length === 0 ? (
            <div className="surface-card">
              <strong>Waiting</strong>
              <p>Capture a photo to begin verification.</p>
            </div>
          ) : (
            statusItems.map((item) => (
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

createRoot(document.getElementById('root')).render(<UserAuthApp />);
