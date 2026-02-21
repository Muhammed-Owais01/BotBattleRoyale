import React, { useState, useEffect } from 'react';
import API from '../api';
import toast from 'react-hot-toast';
import GameCanvas from '../components/GameCanvas';

export default function Admin() {
  const [submissions, setSubmissions] = useState([]);
  const [users, setUsers] = useState([]);
  const [competitions, setCompetitions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [runningComp, setRunningComp] = useState(false);
  const [compResult, setCompResult] = useState(null);

  useEffect(() => {
    loadData();
  }, []);

  const loadData = async () => {
    setLoading(true);
    try {
      const [subsRes, usersRes, compRes] = await Promise.all([
        API.get('/admin/submissions'),
        API.get('/admin/all-users'),
        API.get('/admin/competitions'),
      ]);
      setSubmissions(subsRes.data.submissions);
      setUsers(usersRes.data.users);
      setCompetitions(compRes.data.competitions);
    } catch (err) {
      toast.error('Failed to load admin data');
    } finally {
      setLoading(false);
    }
  };

  const runCompetition = async () => {
    setRunningComp(true);
    setCompResult(null);
    try {
      const res = await API.post('/admin/run-competition');
      setCompResult(res.data);
      toast.success('Competition complete!');
      loadData(); // Refresh
    } catch (err) {
      toast.error(err.response?.data?.error || 'Competition failed');
    } finally {
      setRunningComp(false);
    }
  };

  if (loading) {
    return (
      <div className="loading-container" style={{ minHeight: '80vh' }}>
        <div className="spinner" />
        <p>Loading admin panel...</p>
      </div>
    );
  }

  return (
    <div className="admin-page">
      <h1>Admin Panel</h1>
      <p className="admin-subtitle">Manage the Vibe Coding competition</p>

      {/* Stats */}
      <div className="admin-stats">
        <div className="card stat-card">
          <div className="stat-number">{users.length}</div>
          <div className="stat-label">Total Users</div>
        </div>
        <div className="card stat-card">
          <div className="stat-number">{submissions.length}</div>
          <div className="stat-label">Active Submissions</div>
        </div>
        <div className="card stat-card">
          <div className="stat-number">{competitions.length}</div>
          <div className="stat-label">Competitions Run</div>
        </div>
      </div>

      {/* Run Competition */}
      <div className="card competition-section">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px' }}>
          <div>
            <h2>🏆 Run Competition</h2>
            <p style={{ color: 'var(--text-secondary)', fontSize: '0.85rem', marginTop: '4px' }}>
              Run all {submissions.length} active bots against each other
            </p>
          </div>
          <button className="btn btn-primary btn-lg" onClick={runCompetition}
            disabled={runningComp || submissions.length < 2}>
            {runningComp ? '⏳ Running...' : '⚔️ Start Battle'}
          </button>
        </div>

        {runningComp && (
          <div className="loading-container">
            <div className="spinner" />
            <p>Running the competition... All {submissions.length} bots are battling!</p>
          </div>
        )}

        {compResult && (
          <div style={{ marginTop: '24px' }}>
            <h3 style={{ color: 'var(--accent-green)', marginBottom: '12px', fontFamily: 'Orbitron' }}>
              Competition Results - {compResult.total_turns} turns
            </h3>
            <div style={{ display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
              <div style={{ flex: '1 1 400px', minHeight: '400px' }}>
                <GameCanvas gameData={compResult} />
              </div>
              <div style={{ flex: '0 0 300px' }}>
                <h4 style={{ fontFamily: 'Orbitron', marginBottom: '12px', fontSize: '0.9rem', color: 'var(--accent-cyan)' }}>
                  Final Rankings
                </h4>
                {compResult.results?.map((r, i) => (
                  <div key={r.id} className="card" style={{
                    padding: '10px 14px', marginBottom: '8px',
                    display: 'flex', alignItems: 'center', gap: '12px',
                    borderColor: i === 0 ? 'rgba(255,215,0,0.4)' : 'var(--border-color)'
                  }}>
                    <span style={{
                      fontFamily: 'Orbitron', fontWeight: 700,
                      color: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : i === 2 ? '#cd7f32' : 'var(--text-muted)'
                    }}>
                      {i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${r.placement}`}
                    </span>
                    <span style={{
                      flex: 1, fontWeight: 600, fontSize: '0.9rem',
                      color: `rgb(${r.color[0]},${r.color[1]},${r.color[2]})`
                    }}>
                      {r.id}
                    </span>
                    <span style={{ fontFamily: 'JetBrains Mono', fontSize: '0.75rem', color: 'var(--text-secondary)' }}>
                      {r.kills}K {r.damage_dealt}D
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Submissions Table */}
      <div className="card competition-section">
        <h2>📋 Active Bot Submissions</h2>
        {submissions.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">📭</span>
            <h3>No Submissions Yet</h3>
            <p>Waiting for participants to submit their bots</p>
          </div>
        ) : (
          <table className="submissions-table">
            <thead>
              <tr>
                <th>User</th>
                <th>Bot Name</th>
                <th>Submitted</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map(s => (
                <tr key={s.id}>
                  <td style={{ fontWeight: 600, color: 'var(--accent-secondary)' }}>{s.username}</td>
                  <td style={{ fontFamily: 'JetBrains Mono' }}>{s.bot_name}</td>
                  <td style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                    {new Date(s.submitted_at).toLocaleString()}
                  </td>
                  <td>
                    {s.is_active && <span className="badge badge-active">ACTIVE</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Users Table */}
      <div className="card competition-section">
        <h2>👥 Registered Users</h2>
        <table className="submissions-table">
          <thead>
            <tr>
              <th>Username</th>
              <th>Email</th>
              <th>Joined</th>
              <th>Role</th>
            </tr>
          </thead>
          <tbody>
            {users.map(u => (
              <tr key={u.id}>
                <td style={{ fontWeight: 600 }}>{u.username}</td>
                <td style={{ color: 'var(--text-secondary)' }}>{u.email}</td>
                <td style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>
                  {new Date(u.created_at).toLocaleString()}
                </td>
                <td>
                  {u.is_admin && <span className="badge badge-admin">ADMIN</span>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Competition History */}
      {competitions.length > 0 && (
        <div className="card competition-section">
          <h2>📊 Competition History</h2>
          {competitions.map(c => (
            <div key={c.id} className="card" style={{ marginTop: '12px', padding: '16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h4 style={{ fontFamily: 'Orbitron', fontSize: '0.9rem' }}>{c.competition_name}</h4>
                  <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem' }}>
                    {new Date(c.run_at).toLocaleString()} | {c.total_turns} turns | {c.results?.length} bots
                  </p>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  {c.results?.slice(0, 3).map((r, i) => (
                    <span key={r.id} style={{
                      fontFamily: 'JetBrains Mono', fontSize: '0.8rem',
                      color: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : '#cd7f32'
                    }}>
                      {i === 0 ? '🥇' : i === 1 ? '🥈' : '🥉'} {r.id}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
