import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PageShell, sendMessage } from './common.jsx';

function PopupApp() {
  const [status, setStatus] = useState('');
  const [popupState, setPopupState] = useState({ proctorActive: false, proctorSessionState: null });

  useEffect(() => {
    sendMessage({ type: 'GET_POPUP_STATE' })
      .then((response) => setPopupState(response))
      .catch((error) => setStatus(error.message));
  }, []);

  const openAdmin = async () => {
    setStatus('Opening admin dashboard...');
    await sendMessage({ type: 'OPEN_ADMIN_DASHBOARD' });
    window.close();
  };

  const openProctor = async () => {
    try {
      setStatus('Opening proctoring page...');
      await sendMessage({ type: 'OPEN_PROCTOR_PAGE' });
      window.close();
    } catch (error) {
      setStatus(error.message);
    }
  };

  const reopenProctor = async () => {
    try {
      setStatus('Returning to the active proctoring session...');
      await sendMessage({ type: 'OPEN_PROCTOR_PAGE' });
      window.close();
    } catch (error) {
      setStatus(error.message);
    }
  };

  if (popupState.proctorActive) {
    return (
      <div className="popup-shell">
        <PageShell
          kicker="FaceAuth Extension"
          title="Proctoring Is Active"
          subtitle="This browser is already running a live proctoring session. Return to that page to end or review it."
        >
          <div className="popup-grid" style={{ gridTemplateColumns: '1fr' }}>
            <button className="feature-card" onClick={reopenProctor}>
              <span className="feature-badge alt">Live</span>
              <strong>Return To Proctoring</strong>
              <span>
                Continue managing {popupState.proctorSessionState?.username || 'the current user'} for the active session.
              </span>
            </button>
          </div>
          <p className="popup-status">{status}</p>
        </PageShell>
      </div>
    );
  }

  return (
    <div className="popup-shell">
      <PageShell
        kicker="FaceAuth Extension"
        title="Choose a Feature"
        subtitle="Admins manage protected sites. Users can register and start proctoring for the current site."
      >
        <div className="popup-grid">
          <button className="feature-card" onClick={openAdmin}>
            <span className="feature-badge">Admin</span>
            <strong>Visit Website</strong>
            <span>Open the admin dashboard for protected sites, sessions, and logs.</span>
          </button>
          <button className="feature-card" onClick={openProctor}>
            <span className="feature-badge alt">User</span>
            <strong>Proctoring</strong>
            <span>Register on the spot and start a live proctoring session for the active site.</span>
          </button>
        </div>
        <p className="popup-status">{status}</p>
      </PageShell>
    </div>
  );
}

createRoot(document.getElementById('root')).render(<PopupApp />);
