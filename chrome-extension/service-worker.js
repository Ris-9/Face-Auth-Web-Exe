const DEFAULT_BACKEND_URL = 'http://127.0.0.1:5000/api';
const USER_AUTH_PAGE = 'user-auth.html';
const ADMIN_PAGE = 'admin.html';
const PROCTOR_PAGE = 'proctor.html';
const MAX_ACTIVITY_LOGS = 100;

chrome.runtime.onInstalled.addListener(async () => {
  await ensureDefaults();
});

chrome.runtime.onStartup.addListener(async () => {
  await ensureDefaults();
});

chrome.tabs.onRemoved.addListener(async (tabId) => {
  await clearTabState(tabId);
});



chrome.tabs.onUpdated.addListener(async (tabId, changeInfo, tab) => {
  const nextUrl = changeInfo.url || tab.url;
  if (!nextUrl || isExtensionPage(nextUrl)) {
    return;
  }

  const nextOrigin = getOrigin(nextUrl);
  if (!nextOrigin) {
    return;
  }

  const protectedSites = await getProtectedSites();
  const protectedConfig = protectedSites[nextOrigin];
  const tabState = await getTabState(tabId);

  if (tabState?.authenticated && tabState.origin !== nextOrigin) {
    await clearTabState(tabId);
  }

  if (!protectedConfig) {
    return;
  }

  const unlocked =
    tabState?.authenticated &&
    tabState.origin === nextOrigin;

  if (unlocked) {
    return;
  }

  const authUrl = buildExtensionUrl(USER_AUTH_PAGE, {
    targetTabId: tabId,
    targetUrl: nextUrl,
    origin: nextOrigin
  });

  if (nextUrl !== authUrl) {
    await addActivityLog('Protected Site Redirect', `${nextOrigin} redirected to user verification.`);
    await chrome.tabs.update(tabId, { url: authUrl });
  }
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  handleMessage(message, sender)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((error) => sendResponse({ ok: false, error: error.message }));
  return true;
});

async function handleMessage(message, sender) {
  switch (message.type) {
    case 'GET_POPUP_STATE':
      return getPopupState();
    case 'GET_BACKEND_URL':
      return getBackendUrl();
    case 'SET_BACKEND_URL':
      return setBackendUrl(message.backendUrl);
    case 'GET_ACTIVE_TAB_CONTEXT':
      return getActiveTabContext();
    case 'GET_ADMIN_STATE':
      return getAdminState();
    case 'SET_ADMIN_PROFILE':
      return setAdminProfile(message.username);
    case 'GET_PROTECTED_SITES':
      return { protectedSites: await getProtectedSites() };
    case 'SAVE_PROTECTED_SITE':
      return saveProtectedSite(message.origin);
    case 'REMOVE_PROTECTED_SITE':
      return removeProtectedSite(message.origin);
    case 'COMPLETE_TAB_AUTH':
      return completeTabAuth(message);
    case 'LOCK_AND_REDIRECT':
      return lockAndRedirect(message);
    case 'OPEN_ADMIN_DASHBOARD':
      return openAdminDashboard();
    case 'OPEN_PROCTOR_PAGE':
      return openProctorPage(message);
    case 'GET_PROCTOR_SESSION_STATE':
      return getProctorSessionState();
    case 'SET_PROCTOR_SESSION_STATE':
      return setProctorSessionState(message.sessionState);
    case 'CLEAR_PROCTOR_SESSION_STATE':
      return clearProctorSessionState();
    case 'ADD_ACTIVITY_LOG':
      return addActivityLog(message.title, message.message, message.level);
    case 'GET_ACTIVITY_LOGS':
      return getActivityLogs();
    case 'DELETE_ACTIVITY_LOGS':
      return deleteActivityLogs(message.ids || [], Boolean(message.deleteAll));
    case 'DELETE_BACKEND_SESSIONS':
      return deleteBackendSessions(message.sessionIds || [], Boolean(message.deleteAll));
    case 'CLEAR_CURRENT_PROCTOR_STATE':
      return clearProctorSessionState();
    default:
      throw new Error(`Unsupported message type: ${message.type}`);
  }
}

async function ensureDefaults() {
  const storage = await chrome.storage.local.get([
    'backendUrl',
    'activityLogs'
  ]);
  const updates = {};

  if (!storage.backendUrl) {
    updates.backendUrl = DEFAULT_BACKEND_URL;
  }
  if (!storage.activityLogs) {
    updates.activityLogs = [];
  }
  if (Object.keys(updates).length > 0) {
    await chrome.storage.local.set(updates);
  }
}

async function getBackendUrl() {
  return {
    backendUrl: (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL
  };
}

async function setBackendUrl(backendUrl) {
  const normalized = normalizeBackendUrl(backendUrl);
  await chrome.storage.local.set({ backendUrl: normalized });
  await addActivityLog('Backend Updated', `Extension backend changed to ${normalized}.`);
  return { backendUrl: normalized };
}

async function getActiveTabContext() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id || !tab.url || isExtensionPage(tab.url)) {
    return { tab: null, pageState: null };
  }

  return {
    tab: {
      id: tab.id,
      title: tab.title || '',
      url: tab.url,
      origin: getOrigin(tab.url)
    },
    pageState: await buildPageState(tab.id, tab.url)
  };
}

async function getAdminState() {
  const backendUrl = (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL;
  let adminProfile = null;
  let protectedSites = {};

  try {
    const adminRes = await fetch(`${backendUrl}/extension/admin`);
    const adminData = await adminRes.json();
    if (adminData.success && adminData.admin) {
      adminProfile = {
        username: adminData.admin.username,
        user_id: adminData.admin.user_id,
        createdAt: adminData.admin.created_at
      };
    }
  } catch (e) { /* backend unavailable */ }

  try {
    const sitesRes = await fetch(`${backendUrl}/extension/protected-sites`);
    const sitesData = await sitesRes.json();
    if (sitesData.success) {
      protectedSites = sitesData.protectedSites || {};
    }
  } catch (e) { /* backend unavailable */ }

  return {
    backendUrl,
    adminProfile,
    protectedSites,
    proctorSessionState: (await chrome.storage.session.get('proctorSessionState')).proctorSessionState || null
  };
}

async function setAdminProfile(username) {
  if (!username) {
    throw new Error('Admin username is required');
  }
  const backendUrl = (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL;
  const response = await fetch(`${backendUrl}/extension/admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username })
  });
  const data = await response.json();
  if (!data.success) {
    throw new Error(data.message || 'Failed to set admin');
  }
  const adminProfile = {
    username: data.admin.username,
    user_id: data.admin.user_id,
    createdAt: data.admin.created_at
  };
  await addActivityLog('Admin Registered', `${username} became the extension administrator.`);
  return { adminProfile };
}

async function saveProtectedSite(origin) {
  if (!origin) {
    throw new Error('Site origin is required');
  }
  const backendUrl = (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL;
  const response = await fetch(`${backendUrl}/extension/protected-sites`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ origin })
  });
  const data = await response.json();
  if (!data.success) {
    throw new Error(data.message || 'Failed to save protected site');
  }
  await addActivityLog('Protected Site Saved', `${origin} now requires face verification.`);
  return { protectedSites: data.protectedSites };
}

async function removeProtectedSite(origin) {
  if (!origin) {
    throw new Error('Site origin is required');
  }
  const backendUrl = (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL;
  const response = await fetch(`${backendUrl}/extension/protected-sites`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ origin })
  });
  const data = await response.json();
  if (!data.success) {
    throw new Error(data.message || 'Failed to remove protected site');
  }
  await addActivityLog('Protected Site Removed', `${origin} was removed from protected sites.`);
  return { protectedSites: data.protectedSites };
}

async function openAdminDashboard() {
  const url = chrome.runtime.getURL(ADMIN_PAGE);
  const createdTab = await chrome.tabs.create({ url, active: true });
  return { tabId: createdTab.id };
}

async function openProctorPage({ targetTabId, targetUrl, origin }) {
  const target = origin
    ? { targetTabId, targetUrl, origin }
    : await resolveActiveTarget();

  if (!target.origin) {
    throw new Error('Open a regular website tab before starting proctoring.');
  }

  const existingTabId = (await chrome.storage.session.get('proctorPageTabId')).proctorPageTabId;
  const session = (await chrome.storage.session.get('proctorSessionState')).proctorSessionState || null;
  const shouldReuseLivePage = Boolean(session && session.status === 'active');

  if (typeof existingTabId === 'number') {
    try {
      const url = shouldReuseLivePage
        ? undefined
        : buildExtensionUrl(PROCTOR_PAGE, target);

      await chrome.tabs.update(existingTabId, {
        active: true,
        ...(url ? { url } : {})
      });
      await chrome.windows.update((await chrome.tabs.get(existingTabId)).windowId, { focused: true });
      return { tabId: existingTabId, reused: true, targetRefreshed: !shouldReuseLivePage };
    } catch (error) {
      await chrome.storage.session.remove('proctorPageTabId');
    }
  }

  const url = buildExtensionUrl(PROCTOR_PAGE, target);
  const createdTab = await chrome.tabs.create({ url, active: true });
  await chrome.storage.session.set({ proctorPageTabId: createdTab.id });
  await addActivityLog('Proctor Page Opened', `Checkpoint opened for ${target.origin}.`);
  return { tabId: createdTab.id, url };
}

async function getPopupState() {
  const session = (await chrome.storage.session.get('proctorSessionState')).proctorSessionState || null;
  const proctorPageTabId = (await chrome.storage.session.get('proctorPageTabId')).proctorPageTabId || null;
  return {
    proctorActive: Boolean(session && session.status === 'active'),
    proctorSessionState: session,
    proctorPageTabId
  };
}

async function completeTabAuth({ targetTabId, targetUrl, origin, username, closeCurrentTab, currentTabId }) {
  if (typeof targetTabId !== 'number' || !targetUrl || !origin || !username) {
    throw new Error('Missing authentication data');
  }

  await setTabState(targetTabId, {
    origin,
    username,
    authenticated: true,
    terminationReason: null,
    updatedAt: new Date().toISOString()
  });
  await chrome.tabs.update(targetTabId, { url: targetUrl, active: true });
  await addActivityLog('User Authenticated', `${username} unlocked ${origin}.`);

  // If proctoring is active, store target info for tab monitoring
  const proctorSession = (await chrome.storage.session.get('proctorSessionState')).proctorSessionState;
  if (proctorSession && proctorSession.status === 'active') {
    await chrome.storage.session.set({
      proctorTarget: { targetTabId, targetUrl, origin, username }
    });
  }

  if (closeCurrentTab && typeof currentTabId === 'number' && currentTabId !== targetTabId) {
    try {
      await chrome.tabs.remove(currentTabId);
    } catch (error) {
      // Ignore if already closed.
    }
  }

  return { success: true };
}

async function lockAndRedirect({ targetTabId, targetUrl, origin, username, reason }) {
  if (typeof targetTabId !== 'number' || !targetUrl || !origin) {
    throw new Error('Missing redirect data');
  }

  await setTabState(targetTabId, {
    origin,
    username: username || '',
    authenticated: false,
    terminationReason: reason || 'locked',
    updatedAt: new Date().toISOString()
  });

  const redirectUrl = buildExtensionUrl(USER_AUTH_PAGE, {
    targetTabId,
    targetUrl,
    origin,
    reason: reason || 'locked'
  });
  await chrome.tabs.update(targetTabId, { url: redirectUrl, active: true });
  await addActivityLog('Tab Re-Locked', `${origin} sent back to verification because of ${reason || 'locked'}.`, 'warning');
  return { success: true };
}

async function getProctorSessionState() {
  return {
    proctorSessionState: (await chrome.storage.session.get('proctorSessionState')).proctorSessionState || null
  };
}

async function setProctorSessionState(sessionState) {
  await chrome.storage.session.set({ proctorSessionState: sessionState });
  if (sessionState) {
    await addActivityLog(
      'Proctor Session Updated',
      `${sessionState.username} session is ${sessionState.status} (${sessionState.warnings_count}/${sessionState.max_warnings} warnings).`
    );
  }
  return { success: true };
}

async function clearProctorSessionState() {
  await chrome.storage.session.remove(['proctorSessionState', 'proctorTarget', 'proctorTabWarning']);
  await addActivityLog('Proctor Session Cleared', 'Live proctor session state was cleared.');
  return { success: true };
}

async function getActivityLogs() {
  return {
    activityLogs: (await chrome.storage.local.get('activityLogs')).activityLogs || []
  };
}

async function deleteActivityLogs(ids, deleteAll) {
  const storage = await chrome.storage.local.get('activityLogs');
  const activityLogs = storage.activityLogs || [];
  const nextLogs = deleteAll ? [] : activityLogs.filter((log) => !ids.includes(log.id));
  await chrome.storage.local.set({ activityLogs: nextLogs });
  return { success: true, activityLogs: nextLogs };
}

async function deleteBackendSessions(sessionIds, deleteAll) {
  const backendUrl = (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL;
  if (deleteAll) {
    const response = await fetch(`${backendUrl}/proctoring/sessions`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.message || 'Failed to delete all sessions');
    }
    await addActivityLog('Sessions Deleted', 'All backend proctoring sessions were removed.', 'warning');
    return data;
  }

  for (const sessionId of sessionIds) {
    const response = await fetch(`${backendUrl}/proctoring/sessions/${sessionId}`, { method: 'DELETE' });
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error(data.message || `Failed to delete session ${sessionId}`);
    }
  }

  if (sessionIds.length > 0) {
    await addActivityLog('Sessions Deleted', `Removed ${sessionIds.length} backend session(s).`, 'warning');
  }
  return { success: true, deleted: sessionIds.length };
}

async function addActivityLog(title, message, level = 'info') {
  const storage = await chrome.storage.local.get('activityLogs');
  const activityLogs = storage.activityLogs || [];
  activityLogs.unshift({
    id: crypto.randomUUID(),
    title,
    message,
    level,
    timestamp: new Date().toISOString()
  });
  await chrome.storage.local.set({ activityLogs: activityLogs.slice(0, MAX_ACTIVITY_LOGS) });
  return { success: true };
}

async function buildPageState(tabId, url) {
  const origin = getOrigin(url);
  const protectedSites = await getProtectedSites();
  const protectedConfig = origin ? protectedSites[origin] || null : null;
  const tabState = await getTabState(tabId);

  return {
    origin,
    protected: Boolean(protectedConfig),
    protectedConfig,
    unlocked: Boolean(
      tabState?.authenticated &&
      tabState.origin === origin &&
      protectedConfig
    ),
    terminationReason: tabState?.terminationReason || null
  };
}

async function getProtectedSites() {
  const backendUrl = (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL;
  try {
    const response = await fetch(`${backendUrl}/extension/protected-sites`);
    const data = await response.json();
    if (data.success) {
      return data.protectedSites || {};
    }
  } catch (e) { /* backend unavailable */ }
  return {};
}

async function resolveActiveTarget() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  if (!tab?.id || !tab.url || isExtensionPage(tab.url)) {
    return { targetTabId: null, targetUrl: '', origin: '' };
  }
  return {
    targetTabId: tab.id,
    targetUrl: tab.url,
    origin: getOrigin(tab.url)
  };
}

async function getAllTabStates() {
  return (await chrome.storage.session.get('tabStates')).tabStates || {};
}

async function getTabState(tabId) {
  const tabStates = await getAllTabStates();
  return tabStates[String(tabId)] || null;
}

async function setTabState(tabId, nextState) {
  const tabStates = await getAllTabStates();
  tabStates[String(tabId)] = nextState;
  await chrome.storage.session.set({ tabStates });
}

async function clearTabState(tabId) {
  if (typeof tabId !== 'number') {
    return { success: true };
  }
  const proctorPageTabId = (await chrome.storage.session.get('proctorPageTabId')).proctorPageTabId;
  if (proctorPageTabId === tabId) {
    // The user manually closed the proctoring tab! End the backend session.
    const sessionState = (await chrome.storage.session.get('proctorSessionState')).proctorSessionState;
    if (sessionState && sessionState.session_id) {
      const backendUrl = (await chrome.storage.local.get('backendUrl')).backendUrl || DEFAULT_BACKEND_URL;
      try {
        await fetch(`${backendUrl}/proctoring/end`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            session_id: sessionState.session_id,
            status: 'completed_pass'
          })
        });
        await addActivityLog('Proctoring Closed', `Session ${sessionState.session_id} ended because the tab was closed.`);
      } catch (e) {
        // Backend might be unavailable, ignore
      }
    }
    await chrome.storage.session.remove(['proctorPageTabId', 'proctorSessionState', 'proctorTarget', 'proctorTabWarning']);
  }
  const tabStates = await getAllTabStates();
  delete tabStates[String(tabId)];
  await chrome.storage.session.set({ tabStates });
  return { success: true };
}

function buildExtensionUrl(page, params = {}) {
  const url = new URL(chrome.runtime.getURL(page));
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      url.searchParams.set(key, String(value));
    }
  }
  return url.toString();
}

function normalizeBackendUrl(url) {
  if (!url) {
    return DEFAULT_BACKEND_URL;
  }
  return url.replace(/\/+$/, '');
}

function getOrigin(url) {
  try {
    return new URL(url).origin;
  } catch (error) {
    return null;
  }
}

function isExtensionPage(url) {
  return url.startsWith(chrome.runtime.getURL(''));
}

