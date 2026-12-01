import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Building2, Leaf, UserRound } from 'lucide-react';
import { useAuth } from '../context/auth';
import { dashboardPath } from '../lib/api';
import './Register.css';

const categories = ['Prepared Meals', 'Bakery', 'Produce', 'Dairy', 'Packaged Food', 'Other'];

function Register() {
  const { signUp } = useAuth();
  const navigate = useNavigate();
  const [role, setRole] = useState('donor');
  const [formData, setFormData] = useState({
    name: '',
    organizationName: '',
    contactPerson: '',
    email: '',
    phone: '',
    password: '',
    address: '',
    location: '',
    latitude: '',
    longitude: '',
    registrationDetails: '',
    capacity: '100',
    categories: [],
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleChange = (event) => {
    setFormData({ ...formData, [event.target.name]: event.target.value });
  };

  const toggleCategory = (category) => {
    const selected = formData.categories.includes(category)
      ? formData.categories.filter((value) => value !== category)
      : [...formData.categories, category];
    setFormData({ ...formData, categories: selected });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    const details = { ...formData, role };
    if (!details.latitude || !details.longitude) {
      delete details.latitude;
      delete details.longitude;
    }

    try {
      const user = await signUp(details);
      navigate(dashboardPath(user.role), { replace: true });
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="auth-page register-page">
      <div className="auth-card register-card">
        <Link className="auth-brand" to="/"><Leaf size={22} /> FoodRescue <span>AI</span></Link>
        <h1>Be part of the change</h1>
        <p className="auth-subtitle">A little surplus can make a big difference.</p>

        <div className="role-selection" aria-label="Choose account type">
          <button
            type="button"
            className={role === 'donor' ? 'role-option selected' : 'role-option'}
            onClick={() => setRole('donor')}
            aria-pressed={role === 'donor'}
          >
            <UserRound size={19} /><span>Food donor</span>
          </button>
          <button
            type="button"
            className={role === 'ngo' ? 'role-option selected' : 'role-option'}
            onClick={() => setRole('ngo')}
            aria-pressed={role === 'ngo'}
          >
            <Building2 size={19} /><span>NGO partner</span>
          </button>
        </div>

        <form className="auth-form register-form" onSubmit={handleSubmit}>
          {role === 'donor' ? (
            <>
              <label htmlFor="register-name">Full name</label>
              <input id="register-name" name="name" autoComplete="name" value={formData.name} onChange={handleChange} required />
            </>
          ) : (
            <div className="form-grid">
              <div>
                <label htmlFor="organizationName">Organization name</label>
                <input id="organizationName" name="organizationName" value={formData.organizationName} onChange={handleChange} required />
              </div>
              <div>
                <label htmlFor="contactPerson">Contact person</label>
                <input id="contactPerson" name="contactPerson" autoComplete="name" value={formData.contactPerson} onChange={handleChange} required />
              </div>
            </div>
          )}

          <div className="form-grid">
            <div>
              <label htmlFor="register-email">Email address</label>
              <input id="register-email" name="email" type="email" autoComplete="email" value={formData.email} onChange={handleChange} required />
            </div>
            <div>
              <label htmlFor="register-phone">Phone number</label>
              <input id="register-phone" name="phone" type="tel" autoComplete="tel" value={formData.phone} onChange={handleChange} required />
            </div>
          </div>

          <label htmlFor="register-address">Street address</label>
          <input id="register-address" name="address" autoComplete="street-address" value={formData.address} onChange={handleChange} required />

          <div className="form-grid">
            <div>
              <label htmlFor="register-location">City / area</label>
              <input id="register-location" name="location" autoComplete="address-level2" placeholder="e.g. Pune" value={formData.location} onChange={handleChange} required />
            </div>
            <div>
              <label htmlFor="register-password">Password</label>
              <input id="register-password" name="password" type="password" autoComplete="new-password" minLength="10" value={formData.password} onChange={handleChange} required />
            </div>
          </div>

          {role === 'ngo' && (
            <>
              <div className="form-grid">
                <div>
                  <label htmlFor="register-capacity">Meal capacity</label>
                  <input id="register-capacity" name="capacity" type="number" min="1" max="100000" value={formData.capacity} onChange={handleChange} required />
                </div>
                <div>
                  <label htmlFor="registrationDetails">Registration details <span className="optional-label">Optional</span></label>
                  <input id="registrationDetails" name="registrationDetails" value={formData.registrationDetails} onChange={handleChange} />
                </div>
              </div>
              <fieldset className="category-options">
                <legend>Food categories your organization accepts</legend>
                <div className="category-checks">
                  {categories.map((category) => (
                    <label key={category}>
                      <input
                        type="checkbox"
                        checked={formData.categories.includes(category)}
                        onChange={() => toggleCategory(category)}
                      />
                      {category}
                    </label>
                  ))}
                </div>
                <small>Leave all unchecked to receive recommendations for every category.</small>
              </fieldset>
            </>
          )}

          <details className="coordinates-details">
            <summary>Add map coordinates <span className="optional-label">Optional</span></summary>
            <p>Coordinates improve distance-based donation recommendations.</p>
            <div className="form-grid">
              <div>
                <label htmlFor="register-latitude">Latitude</label>
                <input id="register-latitude" name="latitude" type="number" min="-90" max="90" step="any" value={formData.latitude} onChange={handleChange} />
              </div>
              <div>
                <label htmlFor="register-longitude">Longitude</label>
                <input id="register-longitude" name="longitude" type="number" min="-180" max="180" step="any" value={formData.longitude} onChange={handleChange} />
              </div>
            </div>
          </details>

          {error && <p className="form-message error-message" role="alert">{error}</p>}
          <button className="button button-primary auth-submit" type="submit" disabled={submitting}>
            {submitting ? 'Creating account…' : `Create ${role === 'ngo' ? 'NGO' : 'donor'} account`}
          </button>
        </form>

        <p className="auth-switch">Already have an account? <Link to="/login">Sign in</Link></p>
      </div>
    </section>
  );
}

export default Register;
