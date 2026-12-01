import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowRight, CheckCircle2, Clock3, ImagePlus, MapPin, PackageCheck,
  Plus, RefreshCw, Sparkles, UtensilsCrossed,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/auth';
import './DonorDashboard.css';

const categories = ['Prepared Meals', 'Bakery', 'Produce', 'Dairy', 'Packaged Food', 'Other'];

function localDateTime(date) {
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
}

function initialForm() {
  const now = new Date();
  return {
    foodName: '',
    category: 'Prepared Meals',
    quantity: '',
    quantityUnit: 'portions',
    servings: '',
    preparationDate: localDateTime(now),
    expiresAt: localDateTime(new Date(now.getTime() + 4 * 60 * 60 * 1000)),
    pickupAddress: '',
    location: '',
    latitude: '',
    longitude: '',
    description: '',
    image: '',
  };
}

function displayDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function DonorDashboard() {
  const { user } = useAuth();
  const [formData, setFormData] = useState(initialForm);
  const [donations, setDonations] = useState([]);
  const [stats, setStats] = useState({ total: 0, available: 0, accepted: 0, completed: 0 });
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [matches, setMatches] = useState({});
  const [matchLoading, setMatchLoading] = useState('');
  const imageInput = useRef(null);

  const loadDashboard = useCallback(async () => {
    try {
      const [donationResult, statsResult] = await Promise.all([
        apiRequest('/api/donations'),
        apiRequest('/api/dashboard/stats'),
      ]);
      setError('');
      setDonations(donationResult.donations);
      setStats(statsResult);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { Promise.resolve().then(loadDashboard); }, [loadDashboard]);

  const handleChange = (event) => {
    setFormData({ ...formData, [event.target.name]: event.target.value });
  };

  const handleImage = (event) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setError('Choose a PNG, JPEG, or WebP image.');
      event.target.value = '';
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError('Food image must be smaller than 2 MB.');
      event.target.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setFormData((current) => ({ ...current, image: reader.result }));
      setError('');
    };
    reader.onerror = () => setError('Could not read the selected image.');
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setSubmitting(true);
    setError('');
    setNotice('');
    const donation = {
      ...formData,
      preparationDate: new Date(formData.preparationDate).toISOString(),
      expiresAt: new Date(formData.expiresAt).toISOString(),
    };
    if (!donation.latitude || !donation.longitude) {
      delete donation.latitude;
      delete donation.longitude;
    }
    try {
      const result = await apiRequest('/api/donations', {
        method: 'POST',
        body: JSON.stringify(donation),
      });
      if (imageInput.current) imageInput.current.value = '';
      setFormData(initialForm());
      setNotice('Your food donation is now listed for local organizations.');
      await loadDashboard();
      try {
        const recommendation = await apiRequest(`/api/matching/${result.donation.id}`);
        setMatches((current) => ({ ...current, [result.donation.id]: recommendation }));
      } catch (matchError) {
        setError(`Donation created, but recommendations could not load: ${matchError.message}`);
      }
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setSubmitting(false);
    }
  };

  const loadMatches = async (donationId) => {
    setMatchLoading(donationId);
    setError('');
    try {
      const result = await apiRequest(`/api/matching/${donationId}`);
      setMatches((current) => ({ ...current, [donationId]: result }));
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setMatchLoading('');
    }
  };

  return (
    <section className="dashboard-page">
      <div className="dashboard-wrap">
        <header className="dashboard-heading">
          <div>
            <span className="section-kicker">DONOR WORKSPACE</span>
            <h1>Good to see you, {user?.name?.split(' ')[0] || 'there'}.</h1>
            <p>Your surplus food can make a real difference in your community.</p>
          </div>
          <a className="button button-outline" href="#new-donation"><Plus size={18} /> Add a donation</a>
        </header>

        {error && <div className="dashboard-alert error-message" role="alert">{error}</div>}
        {notice && <div className="dashboard-alert success-message" role="status">{notice}</div>}

        <div className="dashboard-stat-grid">
          <article className="dashboard-stat-card"><span className="stat-icon"><UtensilsCrossed size={19} /></span><strong>{stats.total}</strong><span>Total donations</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon amber"><Clock3 size={19} /></span><strong>{stats.available}</strong><span>Awaiting an NGO</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon blue"><PackageCheck size={19} /></span><strong>{stats.accepted}</strong><span>In progress</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon violet"><CheckCircle2 size={19} /></span><strong>{stats.completed}</strong><span>Successfully shared</span></article>
        </div>

        <div className="dashboard-content-grid">
          <section className="panel donation-form-panel" id="new-donation">
            <div className="panel-heading">
              <span className="panel-icon"><Plus size={19} /></span>
              <div><h2>Share a food donation</h2><p>Tell local organizations what’s available.</p></div>
            </div>
            <form className="dashboard-form" onSubmit={handleSubmit}>
              <div className="form-grid">
                <div>
                  <label htmlFor="foodName">Food name</label>
                  <input id="foodName" name="foodName" placeholder="e.g. Vegetable biryani" value={formData.foodName} onChange={handleChange} required maxLength="120" />
                </div>
                <div>
                  <label htmlFor="foodCategory">Food category</label>
                  <select id="foodCategory" name="category" value={formData.category} onChange={handleChange} required>
                    {categories.map((category) => <option key={category}>{category}</option>)}
                  </select>
                </div>
              </div>

              <div className="form-grid three-columns">
                <div>
                  <label htmlFor="foodQuantity">Quantity</label>
                  <input id="foodQuantity" name="quantity" type="number" min="0.1" max="100000" step="any" value={formData.quantity} onChange={handleChange} required />
                </div>
                <div>
                  <label htmlFor="quantityUnit">Unit</label>
                  <select id="quantityUnit" name="quantityUnit" value={formData.quantityUnit} onChange={handleChange}>
                    <option value="portions">Portions</option><option value="kg">Kilograms</option><option value="boxes">Boxes</option><option value="litres">Litres</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="foodServings">People served</label>
                  <input id="foodServings" name="servings" type="number" min="1" max="100000" value={formData.servings} onChange={handleChange} required />
                </div>
              </div>

              <div className="form-grid">
                <div>
                  <label htmlFor="preparationDate">Prepared on</label>
                  <input id="preparationDate" name="preparationDate" type="datetime-local" value={formData.preparationDate} onChange={handleChange} required />
                </div>
                <div>
                  <label htmlFor="expiresAt">Use / collect by</label>
                  <input id="expiresAt" name="expiresAt" type="datetime-local" value={formData.expiresAt} onChange={handleChange} required />
                </div>
              </div>

              <label htmlFor="pickupAddress">Pickup address</label>
              <input id="pickupAddress" name="pickupAddress" placeholder="Street address and pickup instructions" value={formData.pickupAddress} onChange={handleChange} required maxLength="500" />
              <div className="form-grid">
                <div>
                  <label htmlFor="donationLocation">City / area</label>
                  <input id="donationLocation" name="location" placeholder="e.g. Pune" value={formData.location} onChange={handleChange} required maxLength="160" />
                </div>
                <details className="coordinates-details dashboard-coordinate-details">
                  <summary>Map coordinates <span className="optional-label">Optional</span></summary>
                  <p>Add both coordinates for distance-aware matching.</p>
                  <div className="form-grid">
                    <div><label htmlFor="donationLatitude">Latitude</label><input id="donationLatitude" name="latitude" type="number" min="-90" max="90" step="any" value={formData.latitude} onChange={handleChange} /></div>
                    <div><label htmlFor="donationLongitude">Longitude</label><input id="donationLongitude" name="longitude" type="number" min="-180" max="180" step="any" value={formData.longitude} onChange={handleChange} /></div>
                  </div>
                </details>
              </div>

              <label htmlFor="foodDescription">Description <span className="optional-label">Optional</span></label>
              <textarea id="foodDescription" name="description" rows="3" maxLength="1000" placeholder="Ingredients, storage, dietary information, or other helpful details" value={formData.description} onChange={handleChange} />

              <label className="upload-label" htmlFor="foodImage"><ImagePlus size={17} /> Add a food photo <span className="optional-label">PNG, JPEG or WebP · up to 2 MB</span></label>
              <input ref={imageInput} className="image-upload" id="foodImage" type="file" accept="image/png,image/jpeg,image/webp" onChange={handleImage} />
              {formData.image && <img className="upload-preview" src={formData.image} alt="Donation preview" />}

              <button className="button button-primary form-submit" type="submit" disabled={submitting}>
                {submitting ? 'Listing donation…' : 'Publish donation'} <ArrowRight size={17} />
              </button>
            </form>
          </section>

          <section className="panel donation-history-panel">
            <div className="panel-heading history-heading">
              <div><span className="section-kicker">YOUR CONTRIBUTION</span><h2>Donation history</h2></div>
              <button className="icon-button" type="button" onClick={loadDashboard} aria-label="Refresh donations"><RefreshCw size={17} /></button>
            </div>
            {loading ? (
              <div className="panel-loading" role="status">Loading your donations…</div>
            ) : donations.length === 0 ? (
              <div className="empty-state"><span className="empty-icon"><UtensilsCrossed size={23} /></span><h3>Your first rescue starts here</h3><p>Once you list surplus food, you can follow its journey from here.</p><a className="text-link green-link" href="#new-donation">Add your first donation <ArrowRight size={16} /></a></div>
            ) : (
              <div className="donation-list">
                {donations.map((donation) => (
                  <article className="donation-record" key={donation.id}>
                    {donation.image && <img className="donation-thumb" src={donation.image} alt="" />}
                    <div className="donation-record-main">
                      <div className="donation-record-title"><div><h3>{donation.food_name}</h3><span>{donation.category}</span></div><span className={`status-pill status-${donation.status.toLowerCase().replaceAll(' ', '-')}`}>{donation.status}</span></div>
                      <div className="donation-meta"><span><UtensilsCrossed size={14} /> {donation.quantity} {donation.quantity_unit} · {donation.servings} people</span><span><MapPin size={14} /> {donation.location}</span><span><Clock3 size={14} /> Collect by {displayDate(donation.expires_at)}</span></div>
                      {donation.accepted_by_name && <p className="accepted-by">Accepted by {donation.accepted_by_name}</p>}
                      {donation.status === 'Available' && (
                        <button className="text-link match-button" type="button" onClick={() => loadMatches(donation.id)} disabled={matchLoading === donation.id}>
                          <Sparkles size={15} /> {matchLoading === donation.id ? 'Finding partners…' : 'View recommended NGOs'}
                        </button>
                      )}
                      {matches[donation.id] && (
                        <div className="match-results">
                          <p>Rule-based recommendations <span>not an external AI service</span></p>
                          {matches[donation.id].matches.length ? matches[donation.id].matches.map((match) => (
                            <div className="match-row" key={match.ngoId}>
                              <div className="match-details">
                                <div className="match-title">
                                  <b>{match.organizationName}</b>
                                  <span className={`status-pill ${match.acceptanceStatus === 'Available to accept' ? 'status-available' : 'status-accepted'}`}>
                                    {match.acceptanceStatus}
                                  </span>
                                </div>
                                <small>{match.location} · {match.score}% fit · capacity {match.capacity} meals</small>
                                <small>{match.contactPerson}{match.email && <> · <a href={`mailto:${match.email}`}>{match.email}</a></>}{match.phone && <> · <a href={`tel:${match.phone}`}>{match.phone}</a></>}</small>
                                <small>{match.address}</small>
                                <small>{match.reasons.join(' · ')}</small>
                              </div>
                            </div>
                          )) : <small>{matches[donation.id].message}</small>}
                        </div>
                      )}
                    </div>
                  </article>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </section>
  );
}

export default DonorDashboard;
