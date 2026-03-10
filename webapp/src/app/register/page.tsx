'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { UserPlus, Eye, EyeOff } from 'lucide-react';
import toast from 'react-hot-toast';

export default function RegisterPage() {
  const { register } = useAuth();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !email.trim() || !password) return;
    if (password.length < 6) { toast.error('Password must be at least 6 characters'); return; }
    setLoading(true);
    try {
      await register(username, email, password);
      toast.success('Account created! Welcome!');
      router.push('/playground');
    } catch (err: any) {
      toast.error(err.message || 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-64px)] flex items-center justify-center px-4">
      <div className="w-full max-w-md animate-slide-up">
        <div className="sw-card p-8 shadow-sw-raised">
          <div className="text-center mb-8">
            <UserPlus className="w-10 h-10 text-sw-cyan mx-auto mb-3" />
            <h1 className="font-pixel text-sw-cyan text-lg sw-title-cyan">Register</h1>
            <p className="font-mono text-sw-textMuted text-sm mt-1">Create your arena account</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Username</label>
              <input type="text" value={username} onChange={e => setUsername(e.target.value)}
                className="sw-input text-base px-3 py-2 w-full" placeholder="cool_bot_maker" required />
            </div>

            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Email</label>
              <input type="email" value={email} onChange={e => setEmail(e.target.value)}
                className="sw-input text-base px-3 py-2 w-full" placeholder="you@example.com" required />
            </div>

            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Password</label>
              <div className="relative">
                <input type={showPw ? 'text' : 'password'} value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="sw-input text-base px-3 py-2 w-full pr-12" placeholder="••••••••" required minLength={6} />
                <button type="button" onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-sw-textMuted hover:text-sw-textPrimary">
                  {showPw ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading}
              className="sw-btn sw-btn-gold w-full disabled:opacity-50 disabled:cursor-not-allowed">
              {loading ? 'Creating account...' : 'Create Account'}
            </button>
          </form>

          <p className="text-center font-mono text-sm text-sw-textMuted mt-6">
            Already have an account?{' '}
            <Link href="/login" className="text-sw-cyan hover:text-sw-gold underline">
              Login
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
