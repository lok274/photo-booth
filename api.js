import { apiOrigin } from './hosting.js?v=5e4304b37644';

const sessionKey = 'photo-booth-session:' + apiOrigin;
let session = '';

if (apiOrigin) {
  try {
    session = sessionStorage.getItem(sessionKey) || '';
  } catch {
    // The active page can still use its in-memory session.
  }
}

export function saveStationSession(token) {
  if (!apiOrigin) return;
  session = token || '';
  try {
    if (session) sessionStorage.setItem(sessionKey, session);
    else sessionStorage.removeItem(sessionKey);
  } catch {
    // Keep the activation for this page when session storage is unavailable.
  }
}

export function apiUrl(path) {
  return apiOrigin + path;
}

export function stationFetch(path, options) {
  if (!apiOrigin) return fetch(path, options);
  const headers = new Headers(options?.headers);
  if (session) headers.set('Authorization', 'Bearer ' + session);
  return fetch(apiUrl(path), { ...options, headers, credentials: 'omit' });
}
