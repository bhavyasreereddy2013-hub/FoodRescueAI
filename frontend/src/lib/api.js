const API_URL = (import.meta.env.VITE_API_URL ?? '').trim().replace(/\/+$/, '');

function assertProductionApiConfiguration() {
  if (!import.meta.env.PROD) return;
  if (!API_URL) {
    throw new Error('Set VITE_API_URL to the deployed backend origin for production.');
  }

  let apiUrl;
  try {
    apiUrl = new URL(API_URL);
  } catch {
    throw new Error('VITE_API_URL must be a valid HTTPS backend origin in production.');
  }
  if (
    apiUrl.protocol !== 'https:' ||
    ['localhost', '127.0.0.1', '::1', '[::1]'].includes(apiUrl.hostname.toLowerCase())
  ) {
    throw new Error('VITE_API_URL must use the deployed HTTPS backend in production.');
  }
  if (apiUrl.username || apiUrl.password || apiUrl.pathname !== '/' || apiUrl.search || apiUrl.hash) {
    throw new Error('VITE_API_URL must be an HTTPS origin without credentials or a path.');
  }
}

export async function apiRequest(path, options = {}) {
  assertProductionApiConfiguration();
  const token = sessionStorage.getItem('foodrescue-token');
  const headers = new Headers(options.headers || {});

  if (options.body && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let response;
  try {
    response = await fetch(`${API_URL}${path}`, { ...options, headers });
  } catch {
    throw new Error('Cannot reach the FoodRescue API. Start the backend and try again.');
  }

  let result = {};
  try {
    result = await response.json();
  } catch {
    if (response.ok) {
      throw new Error('The API returned an unreadable response. Please try again.');
    }
  }
  if (!response.ok) {
    const error = new Error(result.error || `Request failed (${response.status}).`);
    error.status = response.status;
    if (response.status === 401 && token && path !== '/api/auth/login') {
      window.dispatchEvent(new Event('foodrescue:unauthorized'));
    }
    throw error;
  }
  return result;
}

export function dashboardPath(role) {
  if (role === 'ngo') return '/ngo-dashboard';
  if (role === 'admin') return '/admin-dashboard';
  return '/donor-dashboard';
}
