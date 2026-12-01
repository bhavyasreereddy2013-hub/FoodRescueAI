import { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, RefreshCw, ShieldCheck, Users, UtensilsCrossed } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useAuth } from '../context/auth';
import './DonorDashboard.css';

const nextStatus = { Accepted: 'Picked Up', 'Picked Up': 'Delivered', Delivered: 'Completed' };

function AdminDashboard() {
  const { user } = useAuth();
  const [stats, setStats] = useState({ users: 0, donors: 0, ngos: 0, donations: 0, completed: 0 });
  const [users, setUsers] = useState([]);
  const [donations, setDonations] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [actionId, setActionId] = useState('');

  const loadDashboard = useCallback(async () => {
    try {
      const [statsResult, userResult, donationResult] = await Promise.all([
        apiRequest('/api/dashboard/stats'),
        apiRequest('/api/admin/users'),
        apiRequest('/api/admin/donations'),
      ]);
      setError('');
      setStats(statsResult);
      setUsers(userResult.users);
      setDonations(donationResult.donations);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { Promise.resolve().then(loadDashboard); }, [loadDashboard]);

  const updateRole = async (targetUser, role) => {
    setActionId(targetUser.id);
    setError('');
    setNotice('');
    try {
      await apiRequest(`/api/admin/users/${targetUser.id}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role }),
      });
      setNotice(`${targetUser.name} is now assigned the ${role} role.`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setActionId('');
    }
  };

  const advanceStatus = async (donation) => {
    const status = nextStatus[donation.status];
    if (!status) return;
    setActionId(donation.id);
    setError('');
    try {
      await apiRequest(`/api/donations/${donation.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      });
      setNotice(`Donation status updated to ${status}.`);
      await loadDashboard();
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setActionId('');
    }
  };

  return (
    <section className="dashboard-page">
      <div className="dashboard-wrap">
        <header className="dashboard-heading">
          <div>
            <span className="section-kicker">PLATFORM ADMINISTRATION</span>
            <h1>Operations overview</h1>
            <p>Signed in as {user?.email}. Manage users and monitor food rescues.</p>
          </div>
          <button className="button button-outline" type="button" onClick={loadDashboard}><RefreshCw size={17} /> Refresh data</button>
        </header>
        {error && <div className="dashboard-alert error-message" role="alert">{error}</div>}
        {notice && <div className="dashboard-alert success-message" role="status">{notice}</div>}
        <div className="dashboard-stat-grid admin-stat-grid">
          <article className="dashboard-stat-card"><span className="stat-icon"><Users size={19} /></span><strong>{stats.users}</strong><span>Registered users</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon blue"><ShieldCheck size={19} /></span><strong>{stats.ngos}</strong><span>NGO partners</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon amber"><UtensilsCrossed size={19} /></span><strong>{stats.donors}</strong><span>Food donors</span></article>
          <article className="dashboard-stat-card"><span className="stat-icon violet"><CheckCircle2 size={19} /></span><strong>{stats.completed} / {stats.donations}</strong><span>Completed / all donations</span></article>
        </div>

        <section className="panel admin-panel">
          <div className="panel-heading"><span className="panel-icon"><Users size={19} /></span><div><h2>User management</h2><p>Review accounts and adjust access where needed.</p></div></div>
          {loading ? <div className="panel-loading">Loading accounts…</div> : users.length === 0 ? <div className="empty-state"><p>No accounts have registered yet.</p></div> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Account</th><th>Contact</th><th>Type</th><th>Manage role</th></tr></thead>
                <tbody>{users.map((account) => (
                  <tr key={account.id}>
                    <td><b>{account.name}</b><small>{account.email}</small></td>
                    <td>{account.phone || '—'}<small>{account.location || account.address}</small></td>
                    <td><span className={`status-pill status-${account.role}`}>{account.role}</span></td>
                    <td>
                      <select value={account.role} aria-label={`Role for ${account.name}`} disabled={actionId === account.id || account.id === user?.id} onChange={(event) => updateRole(account, event.target.value)}>
                        <option value="donor">Donor</option><option value="ngo">NGO</option><option value="admin">Admin</option>
                      </select>
                    </td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>

        <section className="panel admin-panel">
          <div className="panel-heading"><span className="panel-icon"><UtensilsCrossed size={19} /></span><div><h2>Donation management</h2><p>Monitor donation statuses across the platform.</p></div></div>
          {loading ? <div className="panel-loading">Loading donations…</div> : donations.length === 0 ? <div className="empty-state"><p>No donations have been posted yet.</p></div> : (
            <div className="admin-table-wrap">
              <table className="admin-table">
                <thead><tr><th>Donation</th><th>Donor</th><th>Location</th><th>Status</th><th>Update</th></tr></thead>
                <tbody>{donations.map((donation) => (
                  <tr key={donation.id}>
                    <td><b>{donation.food_name}</b><small>{donation.servings} people · collect by {new Date(donation.expires_at).toLocaleDateString()}</small></td>
                    <td>{donation.donor_name || '—'}</td>
                    <td>{donation.location}</td>
                    <td><span className={`status-pill status-${donation.status.toLowerCase().replaceAll(' ', '-')}`}>{donation.status}</span></td>
                    <td>{nextStatus[donation.status] ? <button className="button button-outline table-action" type="button" disabled={actionId === donation.id} onClick={() => advanceStatus(donation)}>{actionId === donation.id ? 'Updating…' : `Mark ${nextStatus[donation.status]}`}</button> : '—'}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    </section>
  );
}

export default AdminDashboard;
