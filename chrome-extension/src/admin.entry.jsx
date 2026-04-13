import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PageShell, fetchJson, sendMessage, useCapturePhoto, cx } from './common.jsx';

function AdminApp() {
  const [backendUrl, setBackendUrl] = useState('http://127.0.0.1:5000/api');
  const [adminProfile, setAdminProfile] = useState(null);
  const [users, setUsers] = useState([]);
  const [protectedSites, setProtectedSites] = useState({});
  const [activityLogs, setActivityLogs] = useState([]);
  const [proctorSession, setProctorSession] = useState(null);
  const [recentSessions, setRecentSessions] = useState([]);
  const [authenticated, setAuthenticated] = useState(false);
  const [activeTab, setActiveTab] = useState('overview');
  const [adminUsername, setAdminUsername] = useState('');
  const [siteInput, setSiteInput] = useState('');
  const [selectedLogIds, setSelectedLogIds] = useState([]);
  const [selectedSessionIds, setSelectedSessionIds] = useState([]);
  const [authError, setAuthError] = useState('');
  const [isOrphaned, setIsOrphaned] = useState(false);
  const capture = useCapturePhoto({ previewHeight: 220 });

  const hasAdmin = Boolean(adminProfile);
  const needsRegistration = !hasAdmin || isOrphaned;

  useEffect(() => {
    hydrate();
    const listener = async (changes, areaName) => {
      if (areaName === 'local' || areaName === 'session') {
        await hydrate();
      }
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  const hydrate = async () => {
    const adminState = await sendMessage({ type: 'GET_ADMIN_STATE' });
    setBackendUrl(adminState.backendUrl);
    setAdminProfile(adminState.adminProfile);
    setProtectedSites(adminState.protectedSites || {});
    setProctorSession(adminState.proctorSessionState || null);
    if (adminState.adminProfile) {
      setAdminUsername(adminState.adminProfile.username);
    }
    setIsOrphaned(false);
    setAuthError('');

    const logsResponse = await sendMessage({ type: 'GET_ACTIVITY_LOGS' });
    setActivityLogs(logsResponse.activityLogs || []);

    try {
      const usersData = await fetchJson(`${adminState.backendUrl}/users`);
      setUsers(usersData.users || []);
    } catch {
      setUsers([]);
    }

    if (authenticated) {
      await loadRecentSessions(adminState.backendUrl);
    }
  };

  const loadRecentSessions = async (url = backendUrl) => {
    try {
      const data = await fetchJson(`${url}/proctoring/sessions?limit=20`);
      setRecentSessions(data.sessions || []);
    } catch {
      setRecentSessions([]);
    }
  };

  const log = async (title, message, level = 'info') => {
    await sendMessage({ type: 'ADD_ACTIVITY_LOG', title, message, level });
  };

  const normalizedSite = useMemo(() => {
    const raw = siteInput.trim();
    if (!raw) {
      return '';
    }
    try {
      return new URL(raw.includes('://') ? raw : `https://${raw}`).origin;
    } catch {
      return '';
    }
  }, [siteInput]);

  const registerAdmin = async () => {
    setAuthError('');
    if (!adminUsername.trim()) {
      setAuthError('Enter an admin username before registration.');
      return;
    }
    if (!capture.capturedImage) {
      setAuthError('Capture an admin photo before registration.');
      return;
    }
    try {
      let isExisting = false;
      try {
        await fetchJson(`${backendUrl}/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: adminUsername.trim(),
            image: capture.capturedImage
          })
        });
      } catch (err) {
        if (err.message.includes('already exists')) {
          isExisting = true;
          // Authenticate to prove identity since the user is in the database
          const authData = await fetchJson(`${backendUrl}/authenticate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: adminUsername.trim(),
              image: capture.capturedImage
            })
          });
          if (!authData.authenticated) {
            throw new Error('Face does not match the existing user. Authentication failed.');
          }
        } else {
          throw err;
        }
      }

      const response = await sendMessage({ type: 'SET_ADMIN_PROFILE', username: adminUsername.trim() });
      setAdminProfile(response.adminProfile);
      setIsOrphaned(false);

      if (isExisting) {
        setAuthenticated(true);
        await loadRecentSessions();
      }

      await log('Admin Registered', `${adminUsername.trim()} can now unlock the admin dashboard.`);
    } catch (error) {
      setAuthError(`Registration failed: ${error.message}`);
      await log('Admin Registration Failed', error.message, 'warning');
    }
  };

  const verifyAdmin = async () => {
    setAuthError('');
    const username = adminProfile?.username || adminUsername.trim();
    if (!username) {
      setAuthError('Register the admin first before verifying.');
      return;
    }
    if (!capture.capturedImage) {
      setAuthError('Capture an admin photo before verifying.');
      return;
    }
    try {
      const data = await fetchJson(`${backendUrl}/authenticate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username,
          image: capture.capturedImage
        })
      });
      if (!data.authenticated) {
        throw new Error(data.message || 'Admin verification failed');
      }
      setAuthenticated(true);
      await loadRecentSessions();
      await log('Admin Verified', `${username} unlocked the admin dashboard.`);
    } catch (error) {
      if (error.message.toLowerCase().includes('not found')) {
        setIsOrphaned(true);
        setAuthError(`User '${username}' was not found in the main database. They may have been deleted. Please register a new administrator.`);
      } else {
        setAuthError(`Verification failed: ${error.message}`);
      }
      await log('Admin Verification Failed', error.message, 'warning');
    }
  };

  const saveSite = async () => {
    if (!normalizedSite) {
      await log('Site Required', 'Enter a valid site URL or origin.', 'warning');
      return;
    }
    await sendMessage({ type: 'SAVE_PROTECTED_SITE', origin: normalizedSite });
    setSiteInput(normalizedSite);
  };

  const removeSite = async () => {
    if (!normalizedSite) {
      await log('Site Required', 'Enter a valid protected site to remove.', 'warning');
      return;
    }
    await sendMessage({ type: 'REMOVE_PROTECTED_SITE', origin: normalizedSite });
    setSiteInput('');
  };

  const deleteSelectedLogs = async () => {
    await sendMessage({ type: 'DELETE_ACTIVITY_LOGS', ids: selectedLogIds, deleteAll: false });
    setSelectedLogIds([]);
  };

  const deleteAllLogs = async () => {
    await sendMessage({ type: 'DELETE_ACTIVITY_LOGS', deleteAll: true });
    setSelectedLogIds([]);
  };

  const deleteSelectedSessions = async () => {
    await sendMessage({ type: 'DELETE_BACKEND_SESSIONS', sessionIds: selectedSessionIds, deleteAll: false });
    await loadRecentSessions();
    setSelectedSessionIds([]);
  };

  const deleteAllSessions = async () => {
    await sendMessage({ type: 'DELETE_BACKEND_SESSIONS', deleteAll: true });
    await loadRecentSessions();
    setSelectedSessionIds([]);
  };

  const clearCurrentSession = async () => {
    await sendMessage({ type: 'CLEAR_CURRENT_PROCTOR_STATE' });
  };

  const toggleLog = (id) => {
    setSelectedLogIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  const toggleSession = (id) => {
    setSelectedSessionIds((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  };

  return (
    <PageShell
      kicker="Admin Dashboard"
      title={hasAdmin && !isOrphaned ? 'Admin face verification' : 'Admin registration setup'}
      subtitle={hasAdmin && !isOrphaned ? 'Verify the registered administrator to access protected sites, sessions, and logs.' : 'Set up the administrator through face registration before using the extension dashboard.'}
    >
      {!authenticated ? (
        <section className="panel panel-compact">
          <div className="auth-grid">
            <div>
              <label className="field">
                <span>Admin Username</span>
                <input
                  value={adminUsername}
                  onChange={(event) => setAdminUsername(event.target.value)}
                  disabled={!needsRegistration}
                  placeholder="Enter admin username"
                />
              </label>
              {capture.cameraElement}
              {authError && (
                <div style={{ color: 'var(--red-500)', fontSize: '0.85rem', marginTop: 8, padding: '8px 12px', background: 'var(--red-900)', borderRadius: 4, opacity: 0.9 }}>
                  {authError}
                </div>
              )}
              <div className="actions" style={{ marginTop: 14 }}>
                <button className="btn btn-primary" onClick={capture.onCaptureClick} disabled={capture.busy}>
                  {capture.captureButtonLabel}
                </button>
                {needsRegistration ? (
                  <button className="btn btn-success" onClick={registerAdmin}>
                    {isOrphaned ? 'Overwrite Admin' : 'Register Admin'}
                  </button>
                ) : (
                  <button className="btn btn-success" onClick={verifyAdmin}>
                    Verify Admin
                  </button>
                )}
              </div>
            </div>

            <div className="surface-card">
              <strong>{hasAdmin ? `Registered admin: ${adminProfile.username}` : 'Admin setup required'}</strong>
              <p>{hasAdmin ? 'Capture a fresh photo and verify it to enter the dashboard.' : 'Capture a single photo and register the first administrator.'}</p>
            </div>
          </div>
        </section>
      ) : (
        <>
          <div className="tab-strip">
            {['overview', 'sites', 'sessions', 'logs'].map((tab) => (
              <button
                key={tab}
                className={cx('tab-btn', activeTab === tab && 'active')}
                onClick={() => setActiveTab(tab)}
              >
                {tab[0].toUpperCase() + tab.slice(1)}
              </button>
            ))}
          </div>

          {activeTab === 'overview' && (
            <section className="panel">
              <div className="summary-grid">
                <div className="summary-card">
                  <span className="summary-label">Admin</span>
                  <strong>{adminProfile?.username || '--'}</strong>
                </div>
                <div className="summary-card">
                  <span className="summary-label">Protected Sites</span>
                  <strong>{Object.keys(protectedSites).length}</strong>
                </div>
                <div className="summary-card">
                  <span className="summary-label">Registered Users</span>
                  <strong>{users.length}</strong>
                </div>
              </div>
              <div className="summary-grid" style={{ marginTop: 12 }}>
                <div className="summary-card full-width">
                  <span className="summary-label">Current Proctor Session</span>
                  <strong>{proctorSession ? `${proctorSession.username} - ${proctorSession.status}` : 'No active session'}</strong>
                </div>
              </div>
            </section>
          )}

          {activeTab === 'sites' && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Protected Sites</h2>
                  <p className="panel-subtitle">With one admin account in the extension, protected sites only need the site URL.</p>
                </div>
              </div>
              <div className="actions">
                <input
                  className="inline-input"
                  value={siteInput}
                  onChange={(event) => setSiteInput(event.target.value)}
                  placeholder="https://example.com"
                />
                <button className="btn btn-primary" onClick={saveSite}>Save Site</button>
                <button className="btn btn-danger" onClick={removeSite}>Remove Site</button>
              </div>
              <div className="list" style={{ marginTop: 16 }}>
                {Object.values(protectedSites).length === 0 ? (
                  <div className="surface-card">
                    <strong>No protected sites</strong>
                    <p>Add sites here to force verification before entry.</p>
                  </div>
                ) : Object.values(protectedSites).map((site) => (
                  <div className="surface-card" key={site.origin}>
                    <strong>{site.origin}</strong>
                    <p>Protected by extension admin policy</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'sessions' && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Sessions</h2>
                  <p className="panel-subtitle">Delete selected backend sessions, clear all stored sessions, or wipe the current live extension session state.</p>
                </div>
              </div>
              <div className="actions">
                <button className="btn btn-danger" onClick={deleteSelectedSessions} disabled={!selectedSessionIds.length}>Delete Selected</button>
                <button className="btn btn-ghost" onClick={deleteAllSessions}>Delete All Sessions</button>
                <button className="btn btn-ghost" onClick={clearCurrentSession}>Clear Current Session State</button>
              </div>
              <div className="list" style={{ marginTop: 16 }}>
                {recentSessions.length === 0 ? (
                  <div className="surface-card">
                    <strong>No sessions found</strong>
                    <p>Cached proctoring sessions from the current backend run will appear here.</p>
                  </div>
                ) : recentSessions.map((session) => (
                  <label className="selectable-row" key={session.session_id}>
                    <input
                      type="checkbox"
                      checked={selectedSessionIds.includes(session.session_id)}
                      onChange={() => toggleSession(session.session_id)}
                    />
                    <div>
                      <strong>{session.username} ({session.status})</strong>
                      <span>{session.warnings_count}/{session.max_warnings} warnings</span>
                    </div>
                  </label>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'logs' && (
            <section className="panel">
              <div className="panel-header">
                <div>
                  <h2>Logs</h2>
                  <p className="panel-subtitle">Delete selected extension logs or wipe them all at once.</p>
                </div>
              </div>
              <div className="actions">
                <button className="btn btn-danger" onClick={deleteSelectedLogs} disabled={!selectedLogIds.length}>Delete Selected</button>
                <button className="btn btn-ghost" onClick={deleteAllLogs}>Delete All Logs</button>
              </div>
              <div className="list" style={{ marginTop: 16 }}>
                {activityLogs.length === 0 ? (
                  <div className="surface-card">
                    <strong>No logs</strong>
                    <p>Extension events will appear here.</p>
                  </div>
                ) : activityLogs.map((logEntry) => (
                  <label className="selectable-row" key={logEntry.id}>
                    <input
                      type="checkbox"
                      checked={selectedLogIds.includes(logEntry.id)}
                      onChange={() => toggleLog(logEntry.id)}
                    />
                    <div>
                      <strong>{logEntry.title}</strong>
                      <span>{new Date(logEntry.timestamp).toLocaleString()} - {logEntry.message}</span>
                    </div>
                  </label>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </PageShell>
  );
}

createRoot(document.getElementById('root')).render(<AdminApp />);
