import React from 'react';
import { Link, useNavigate } from 'react-router-dom';

export default function Landing() {
  const navigate = useNavigate();

  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-badge">🏆 COMPETITION 2026</div>
        <h1>
          <span className="gradient-text">VIBE CODING</span>
          <br />
          Bot Battle Royale
        </h1>
        <p>
          Code your AI bot, test it in the arena, and compete against other coders.
          The last bot standing wins. Do you have what it takes?
        </p>
        <div className="hero-actions">
          <button className="btn btn-primary btn-lg" onClick={() => navigate('/register')}>
            Join the Battle
          </button>
          <button className="btn btn-secondary btn-lg" onClick={() => navigate('/leaderboard')}>
            View Leaderboard
          </button>
        </div>
      </section>

      <section className="features-section">
        <h2>How It Works</h2>
        <div className="features-grid">
          <div className="card feature-card fade-in-up">
            <span className="feature-icon">📝</span>
            <h3>Get the Template</h3>
            <p>Start with our bot template. Understand the game mechanics, the API,
               and the actions your bot can take.</p>
          </div>
          <div className="card feature-card fade-in-up" style={{ animationDelay: '0.1s' }}>
            <span className="feature-icon">🤖</span>
            <h3>Code Your Strategy</h3>
            <p>Use an LLM like GPT or your own skills to implement a winning strategy.
               Push, dodge, collect items, and survive!</p>
          </div>
          <div className="card feature-card fade-in-up" style={{ animationDelay: '0.2s' }}>
            <span className="feature-icon">🧪</span>
            <h3>Test in Playground</h3>
            <p>Run your bot against AI opponents right in the browser.
               Watch the battle unfold and refine your approach.</p>
          </div>
          <div className="card feature-card fade-in-up" style={{ animationDelay: '0.3s' }}>
            <span className="feature-icon">🏆</span>
            <h3>Submit & Compete</h3>
            <p>Submit your final bot and see how it performs against everyone else
               in the grand competition!</p>
          </div>
        </div>
      </section>

      <section className="features-section" style={{ paddingTop: 0 }}>
        <h2>Game Features</h2>
        <div className="features-grid">
          <div className="card feature-card">
            <span className="feature-icon">💥</span>
            <h3>Push Mechanics</h3>
            <p>Push other bots into walls for massive damage. Strategic positioning is key!</p>
          </div>
          <div className="card feature-card">
            <span className="feature-icon">🌀</span>
            <h3>Energy Pulse</h3>
            <p>Periodic shockwaves sweep the arena. Hide behind walls to survive.</p>
          </div>
          <div className="card feature-card">
            <span className="feature-icon">⚡</span>
            <h3>Power-ups & Items</h3>
            <p>Speed boost, damage buff, health pack, shield, magnet - collect them for advantage!</p>
          </div>
          <div className="card feature-card">
            <span className="feature-icon">🔥</span>
            <h3>Shrinking Arena</h3>
            <p>The safe zone shrinks over time. Stay inside or take damage every turn!</p>
          </div>
        </div>
      </section>

      <footer style={{
        textAlign: 'center', padding: '40px', color: 'var(--text-muted)',
        borderTop: '1px solid var(--border-color)', fontSize: '0.85rem'
      }}>
        <p style={{ fontFamily: 'Orbitron, sans-serif', marginBottom: '8px' }}>
          VIBE CODING 2026
        </p>
        <p>Bot Battle Royale: Grid Runners</p>
      </footer>
    </div>
  );
}
