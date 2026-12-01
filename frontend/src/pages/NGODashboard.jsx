import { useCallback, useEffect, useState } from 'react';
import {
  ArrowRight, CheckCircle2, Clock3, MapPin, PackageCheck, RefreshCw,
  Search, UtensilsCrossed,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/auth';
import './DonorDashboard.css';

const categories = ['Prepared Meals', 'Bakery', 'Produce', 'Dairy', 'Packaged Food', 'Other'];
const nextStatus = { Accepted: 'Picked Up', 'Picked Up': 'Delivered', Delivered: 'Completed' };

function displayDate(value) {
  if (!value) return '—';
  return new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
}

function NGODashboard() {
  const { user } = useAuth();
  const [available, setAvailable] = useState([]);
  const [accepted, setAccepted] = useState([]);
  const [stats, setStats] = useState({ available: 0, accepted: 0, completed: 0 });
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [appliedCategory, setAppliedCategory] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionId, setActionId] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      const query = new URLSearchParams();
      if (appliedSearch) query.set('search', appliedSearch);
      if (appliedCategory) query.set('category', appliedCategory);
      const [availableResult, acceptedResult, statsResult] = await Promise.all([
        apiRequest(`/api/donations?${query.toString()}`),
        apiRequest('/api/donations?mine=true'),
        apiRequest('/api/dashboard/stats'),
      ]);
      setError('');
      setAvailable(availableResult.donations);
      setAccepted(acceptedResult.donations);
      setStats(statsResult);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, [appliedSearch, appliedCategory]);

  useEffect(() => { Promise.resolve().then(loadDashboard); }, [loadDashboard]);

  const applyFilters = (event) => {
    event.preventDefault();
    setAppliedSearch(search.trim());
    setAppliedCategory(category);
  };

  const acceptDonation = async (donation) => {
    setActionId(donation.id);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/donations/${donation.id}/accept`, { method: 'POST' });
      setNotice(`${donation.food_name} is now assigned to your organization.`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
      await loadDashboard();
    } finally {
      setActionId('');
    }
  };

  const updateStatus = async (donation) => {
    const status = nextStatus[donation.status];
    if (!status) return;
    setActionId(donation.id);
    setError('');
    try {
      await apiRequest(`/api/donations/${donation.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice(`Donation marked ${status.toLowerCase()}.`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setActionId('');
    }
  };

  const renderDonation = (donation, isAccepted) => (
    <article className="ngo-donation-card" key={donation.id}>
      {donation.image && <img className="ngo-donation-image" src={donation.image} alt={`${donation.food_name}`} />}
      <div className="ngo-card-top">
        <div><span className="donation-category">{donation.category}</span><h3>{donation.food_name}</h3></div>
        <span className={`status-pill status-${donation.status.toLowerCase().replaceAll(' ', '-')}`}>{donation.status}</span>
      </div>
      <div className="ngo-donation-facts">
        <span><UtensilsCrossed size={15} /> {donation.quantity} {donation.quantity_unit} · serves {donation.servings}</span>
        <span><MapPin size={15} /> {donation.location}</span>
        <span><Clock3 size={15} /> Collect by {displayDate(donation.expires_at)}</span>
      </div>
      <div className="pickup-address"><b>Pickup address</b><span>{donation.pickup_address}</span></div>
      {donation.description && <p className="ngo-description">{donation.description}</p>}
      {donation.donor_name && <p className="ngo-donor">Shared by {donation.donor_name}</p>}
      <div className="ngo-card-actions">
        {!isAccepted ? (
          <button className="button button-primary" type="button" onClick={() => acceptDonation(donation)} disabled={actionId === donation.id}>
            {actionId === donation.id ? 'Accepting…' : 'Accept donation'} <ArrowRight size={16} />
          </button>
        ) : nextStatus[donation.status] ? (
          <button className="button button-outline" type="button" onClick={() => updateStatus(donation)} disabled={actionId === donation.id}>
            {actionId === donation.id ? 'Updating…' : `Mark ${nextStatus[donation.status].toLowerCase()}`} <ArrowRight size={16} />
          </button>
        ) : <span className="completed-label"><CheckCircle2 size={16} /> Donation completed</span>}
      </div>
    </article>
  );

  return (
    <section className="dashboard-page">
      <div className="dashboard-wrap">
        <header className="dashboard-heading">
          <div>
            <span className="section-kicker">COMMUNITY PARTNER WORKSPACE</span>
            <h1>Welcome, {user?.name || 'community partner'}.</h1>
            <p>Find nearby food, coordinate a pickup, and keep every rescue moving.</p>
          </div>
          <button className="button button-outline" type="button" onClick={loadDashboard}><RefreshCw size={17} /> Refresh listings</button>
        </header>

        {error && <div className="dashboard-alert error-message" role="alert">{error}</div>}
        {notice && <div className="dashboard-alert success-message" role="status">{notice}</div>}

        <div className="dashboard-stat-grid">
          <article className="dashboard-stat-card"><span className="stat-icon amber"><UtensilsCrossed size={19} /></span><strong>{stats.available}</strong><span>Available nearby</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon blue"><PackageCheck size={19} /></span><strong>{stats.accepted}</strong><span>Pickups in progress</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon violet"><CheckCircle2 size={19} /></span><strong>{stats.completed}</strong><span>Meals delivered</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon"><MapPin size={19} /></span><strong>{user?.location || 'Local'}</strong><span>Your service area</span></article>
        </div>

        <section className="panel ngo-list-panel">
          <div className="panel-heading">
            <span className="panel-icon"><Search size={19} /></span>
            <div><h2>Available food donations</h2><p>Search local listings and accept what your team can collect.</p></div>
          </div>
          <form className="donation-filters" onSubmit={applyFilters}>
            <label className="search-field"><Search size={17} /><input aria-label="Search food or location" placeholder="Search food or location" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
            <select aria-label="Filter by food category" value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="">All food categories</option>
              {categories.map((item) => <option key={item}>{item}</option>)}
            </select>
            <button className="button button-primary" type="submit">Search</button>
          </form>

          {loading ? <div className="panel-loading" role="status">Finding available donations…</div> : available.length ? (
            <div className="ngo-donation-grid">{available.map((donation) => renderDonation(donation, false))}</div>
          ) : (
            <div className="empty-state"><span className="empty-icon"><UtensilsCrossed size={23} /></span><h3>No donations found</h3><p>Try a different search, or check back soon for new food nearby.</p></div>
          )}
        </section>

        <section className="panel accepted-panel">
          <div className="panel-heading">
            <span className="panel-icon"><PackageCheck size={19} /></span>
            <div><span className="section-kicker">YOUR PICKUPS</span><h2>My accepted donations</h2></div>
          </div>
          {!loading && accepted.length === 0 ? (
            <div className="empty-state compact-empty"><p>Donations you accept will appear here with their pickup and delivery status.</p></div>
          ) : (
            <div className="ngo-donation-grid">{accepted.map((donation) => renderDonation(donation, true))}</div>
          )}
        </section>
      </div>
    </section>
  );
}

export default NGODashboard;
