'use client';

import { useState, FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { useAuth } from '@/components/AuthProvider';
import { LogIn, Eye, EyeOff } from 'lucide-react';
import toast from 'react-hot-toast';

export default function LoginPage() {
  const { login } = useAuth();
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    setLoading(true);
    try {
      await login(username, password);
      toast.success('Welcome back!');
      router.push('/playground');
    } catch (err: any) {
      toast.error(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-64px)] flex items-center justify-center px-4">
      <div className="w-full max-w-md animate-slide-up">
        <div className="sw-card p-8 shadow-sw-raised">
          <div className="text-center mb-8">
            <LogIn className="w-10 h-10 text-sw-cyan mx-auto mb-3" />
            <h1 className="font-pixel text-sw-cyan text-lg sw-title-cyan">Login</h1>
            <p className="font-mono text-sw-textMuted text-sm mt-1">Enter the arena</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Username</label>
              <input
                type="text"
                value={username}
                onChange={e => setUsername(e.target.value)}
                className="sw-input text-base px-3 py-2 w-full"
                placeholder="your_username"
                required
              />
            </div>

            <div>
              <label className="block font-pixel text-xs text-sw-textMuted mb-1">Password</label>
              <div className="relative">
                <input
                  type={showPw ? 'text' : 'password'}
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="sw-input text-base px-3 py-2 w-full pr-12"
                  placeholder="••••••••"
                  required
                />
                <button type="button" onClick={() => setShowPw(!showPw)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-sw-textMuted hover:text-sw-textPrimary">
                  {showPw ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading}
              className="sw-btn sw-btn-gold w-full disabled:opacity-50 disabled:cursor-not-allowed">
              {loading ? 'Logging in...' : 'Login'}
            </button>
          </form>

          <p className="text-center font-mono text-sm text-sw-textMuted mt-6">
            Don&apos;t have an account?{' '}
            <Link href="/register" className="text-sw-cyan hover:text-sw-gold underline">
              Register
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
