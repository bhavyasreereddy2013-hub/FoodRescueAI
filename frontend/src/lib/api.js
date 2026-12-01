const API_URL = import.meta.env.VITE_API_URL ?? '';

export async function apiRequest(path, options = {}) {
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
