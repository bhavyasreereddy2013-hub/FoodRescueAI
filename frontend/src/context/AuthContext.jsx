import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../lib/api';
import { AuthContext } from './auth';

function getCachedUser() {
  try {
    return JSON.parse(sessionStorage.getItem('foodrescue-user') || 'null');
  } catch {
    sessionStorage.removeItem('foodrescue-user');
    return null;
  }
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => (
    sessionStorage.getItem('foodrescue-token') ? getCachedUser() : null
  ));
  const [loading, setLoading] = useState(() => Boolean(sessionStorage.getItem('foodrescue-token')));

  useEffect(() => {
    const handleUnauthorized = () => {
      sessionStorage.removeItem('foodrescue-token');
      sessionStorage.removeItem('foodrescue-user');
      setUser(null);
    };
    window.addEventListener('foodrescue:unauthorized', handleUnauthorized);
    const token = sessionStorage.getItem('foodrescue-token');
    if (!token) {
      return () => window.removeEventListener('foodrescue:unauthorized', handleUnauthorized);
    }

    apiRequest('/api/auth/me')
      .then(({ user: currentUser }) => setUser(currentUser))
      .catch((requestError) => {
        if (requestError.status === 401) {
          handleUnauthorized();
        } else {
          setUser(getCachedUser());
        }
      })
      .finally(() => setLoading(false));
    return () => window.removeEventListener('foodrescue:unauthorized', handleUnauthorized);
  }, []);

  const saveSession = ({ token, user: currentUser }) => {
    sessionStorage.setItem('foodrescue-token', token);
    sessionStorage.setItem('foodrescue-user', JSON.stringify(currentUser));
    setUser(currentUser);
  };

  const signIn = async (credentials) => {
    const session = await apiRequest('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(credentials),
    });
    saveSession(session);
    return session.user;
  };

  const signUp = async (details) => {
    const session = await apiRequest('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(details),
    });
    saveSession(session);
    return session.user;
  };

  const signOut = () => {
    sessionStorage.removeItem('foodrescue-token');
    sessionStorage.removeItem('foodrescue-user');
    setUser(null);
  };

  const value = useMemo(
    () => ({ user, loading, signIn, signUp, signOut }),
    [user, loading],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
