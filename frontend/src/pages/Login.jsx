import { useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ArrowLeft, Leaf, LockKeyhole } from 'lucide-react';
import { useAuth } from '../context/auth';
import { dashboardPath } from '../lib/api';
import './Login.css';

function Login() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [formData, setFormData] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const user = await signIn(formData);
      navigate(location.state?.from || dashboardPath(user.role), { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="auth-page">
      <div className="auth-card login-card">
        <Link className="auth-brand" to="/"><Leaf size={22} /> FoodRescue <span>AI</span></Link>
        <div className="auth-icon"><LockKeyhole size={23} /></div>
        <h1>Welcome back</h1>
        <p className="auth-subtitle">Sign in to continue making good things happen.</p>

        <form className="auth-form" onSubmit={handleSubmit}>
          <label htmlFor="login-email">Email address</label>
          <input
            id="login-email"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={formData.email}
            onChange={(event) => setFormData({ ...formData, email: event.target.value })}
            required
          />
          <label htmlFor="login-password">Password</label>
          <input
            id="login-password"
            type="password"
            autoComplete="current-password"
            placeholder="Enter your password"
            value={formData.password}
            onChange={(event) => setFormData({ ...formData, password: event.target.value })}
            required
          />
          {error && <p className="form-message error-message" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
            {submitting ? 'Signing in…' : 'Sign in'}
          </button>
        </form>

        <p className="auth-switch">New to FoodRescue AI? <Link to="/register">Create an account</Link></p>
        <Link className="back-home" to="/"><ArrowLeft size={16} /> Back to home</Link>
      </div>
    </section>
  );
}

export default Login;
