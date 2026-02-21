import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function Navbar() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();

  // Hide navbar on auth pages
  if (['/login', '/register'].includes(location.pathname)) return null;
  // Hide on landing if not logged in
  if (location.pathname === '/' && !user) return null;

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  return (
    <nav className="navbar">
      <Link to="/" className="navbar-brand">
        <span className="brand-icon">⚔️</span>
        VIBE CODING
      </Link>
      <div className="navbar-links">
        <Link to="/playground" className={location.pathname === '/playground' ? 'active' : ''}>
          Playground
        </Link>
        <Link to="/leaderboard" className={location.pathname === '/leaderboard' ? 'active' : ''}>
          Leaderboard
        </Link>
        {user?.is_admin && (
          <Link to="/admin" className={location.pathname === '/admin' ? 'active' : ''}>
            Admin
          </Link>
        )}
        {user && (
          <>
            <span style={{ color: 'var(--accent-secondary)', fontSize: '0.85rem', fontFamily: 'Orbitron, sans-serif' }}>
              {user.username}
            </span>
            <button onClick={handleLogout}>Logout</button>
          </>
        )}
      </div>
    </nav>
  );
}
