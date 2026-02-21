import React, { useState, useEffect } from 'react';
import API from '../api';
import toast from 'react-hot-toast';

export default function Leaderboard() {
  const [leaderboard, setLeaderboard] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadLeaderboard();
  }, []);

  const loadLeaderboard = async () => {
    try {
      const [lbRes, histRes] = await Promise.all([
        API.get('/leaderboard'),
        API.get('/leaderboard/history'),
      ]);
      setLeaderboard(lbRes.data.leaderboard);
      setHistory(histRes.data.competitions);
    } catch (err) {
      toast.error('Failed to load leaderboard');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="loading-container" style={{ minHeight: '80vh' }}>
        <div className="spinner" />
        <p>Loading leaderboard...</p>
      </div>
    );
  }

  const top3 = leaderboard.slice(0, 3);
  const rest = leaderboard.slice(3);
  // Re-order for podium: [2nd, 1st, 3rd]
  const podiumOrder = top3.length >= 3
    ? [top3[1], top3[0], top3[2]]
    : top3;

  return (
    <div className="leaderboard-page">
      <h1>Leaderboard</h1>
      <p className="admin-subtitle">Global rankings from all competitions</p>

      {leaderboard.length === 0 ? (
        <div className="empty-state" style={{ marginTop: '60px' }}>
          <span className="empty-icon">🏆</span>
          <h3>No Competition Results Yet</h3>
          <p>Rankings will appear after the first competition is run by an admin</p>
        </div>
      ) : (
        <>
          {/* Podium */}
          {top3.length >= 3 && (
            <div className="podium">
              {podiumOrder.map((entry, i) => {
                const actualRank = i === 0 ? 2 : i === 1 ? 1 : 3;
                const medal = actualRank === 1 ? '🥇' : actualRank === 2 ? '🥈' : '🥉';
                const colors = {
                  1: { border: '#ffd700', bg: 'rgba(255,215,0,0.1)', text: '#ffd700' },
                  2: { border: '#c0c0c0', bg: 'rgba(192,192,192,0.08)', text: '#c0c0c0' },
                  3: { border: '#cd7f32', bg: 'rgba(205,127,50,0.08)', text: '#cd7f32' },
                };
                const c = colors[actualRank];
                return (
                  <div key={entry.bot_id} className={`podium-item podium-${actualRank}`}
                    style={{ borderColor: c.border, background: c.bg }}>
                    <span className="podium-medal">{medal}</span>
                    <h3 className="podium-name" style={{ color: c.text }}>{entry.bot_id}</h3>
                    <p className="podium-user">by {entry.username || '—'}</p>
                    <div className="podium-stats">
                      <div className="stat-item">
                        <span className="stat-value">{entry.wins}</span>
                        <span className="stat-key">Wins</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-value">{entry.avg_placement?.toFixed(1)}</span>
                        <span className="stat-key">Avg Place</span>
                      </div>
                      <div className="stat-item">
                        <span className="stat-value">{entry.total_kills}</span>
                        <span className="stat-key">Kills</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Rankings Table */}
          <div className="card" style={{ marginTop: '32px', padding: '24px' }}>
            <h2 style={{ fontFamily: 'Orbitron', marginBottom: '16px' }}>Full Rankings</h2>
            <table className="submissions-table">
              <thead>
                <tr>
                  <th>Rank</th>
                  <th>Bot</th>
                  <th>Player</th>
                  <th>Wins</th>
                  <th>Avg Place</th>
                  <th>Total Kills</th>
                  <th>Total Damage</th>
                  <th>Competitions</th>
                </tr>
              </thead>
              <tbody>
                {leaderboard.map((entry, i) => (
                  <tr key={entry.bot_id} style={
                    i < 3 ? { borderLeft: `3px solid ${i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : '#cd7f32'}` } : {}
                  }>
                    <td style={{
                      fontFamily: 'Orbitron', fontWeight: 700,
                      color: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : i === 2 ? '#cd7f32' : 'var(--text-primary)'
                    }}>
                      {i < 3 ? ['🥇', '🥈', '🥉'][i] : `#${i + 1}`}
                    </td>
                    <td style={{ fontFamily: 'JetBrains Mono', fontWeight: 600 }}>{entry.bot_id}</td>
                    <td style={{ color: 'var(--accent-secondary)' }}>{entry.username || '—'}</td>
                    <td style={{ fontWeight: 700, color: 'var(--accent-green)' }}>{entry.wins}</td>
                    <td style={{ fontFamily: 'JetBrains Mono' }}>{entry.avg_placement?.toFixed(1)}</td>
                    <td style={{ fontFamily: 'JetBrains Mono' }}>{entry.total_kills}</td>
                    <td style={{ fontFamily: 'JetBrains Mono' }}>{entry.total_damage}</td>
                    <td style={{ color: 'var(--text-muted)' }}>{entry.competitions}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Competition History */}
          {history.length > 0 && (
            <div className="card" style={{ marginTop: '32px', padding: '24px' }}>
              <h2 style={{ fontFamily: 'Orbitron', marginBottom: '16px' }}>Competition History</h2>
              {history.map(c => (
                <div key={c.id} className="card" style={{ marginBottom: '12px', padding: '14px 18px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <h4 style={{ fontFamily: 'Orbitron', fontSize: '0.85rem' }}>{c.competition_name}</h4>
                      <p style={{ color: 'var(--text-muted)', fontSize: '0.8rem', marginTop: '2px' }}>
                        {new Date(c.run_at).toLocaleString()} • {c.total_turns} turns
                      </p>
                    </div>
                    <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
                      {c.results?.slice(0, 3).map((r, i) => (
                        <span key={r.id} style={{
                          fontFamily: 'JetBrains Mono', fontSize: '0.8rem',
                          color: i === 0 ? '#ffd700' : i === 1 ? '#c0c0c0' : '#cd7f32',
                          whiteSpace: 'nowrap'
                        }}>
                          {['🥇', '🥈', '🥉'][i]} {r.id}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
