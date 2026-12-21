import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  ShieldCheck,
  User as UserIcon,
} from 'lucide-react';
import type { User } from '../../lib/types';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

interface AuthPageProps {
  onSuccess?: (user: User) => void;
  onAuthenticated?: (user: User) => void;
  apiBase?: string;
}

const DEFAULT_COMPANY_NAME = 'Cognito AI';
const PRODUCTION_ORIGIN = 'https://cognitoai.com';

function BrandLogo() {
  return (
    <div className="flex items-center gap-3">
      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-orange-500 to-amber-600 text-white shadow-md shadow-orange-500/25">
        <svg viewBox="0 0 32 32" className="h-6 w-6" fill="none" aria-hidden="true">
          <path
            d="M23.5 10.2A9.5 9.5 0 1 0 23.5 21.8"
            stroke="currentColor"
            strokeWidth="3.4"
            strokeLinecap="round"
          />
          <path
            d="M19.8 13.1A5.2 5.2 0 1 0 19.8 18.9"
            stroke="currentColor"
            strokeWidth="2.6"
            strokeLinecap="round"
            opacity="0.9"
          />
        </svg>
      </div>
      <div>
        <div className="text-xl font-bold tracking-tight text-slate-900">
          Cognito <span className="text-orange-600">AI</span>
        </div>
        <p className="text-xs text-slate-500">Your intelligent workspace</p>
      </div>
    </div>
  );
}

function extractErrorMessage(data: unknown, fallback: string): string {
  if (typeof data === 'string' && data.trim()) return data;
  if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (typeof obj.detail === 'string' && obj.detail.trim()) return obj.detail;
    if (typeof obj.message === 'string' && obj.message.trim()) return obj.message;
    if (typeof obj.error === 'string' && obj.error.trim()) return obj.error;
  }
  return fallback;
}

function getOriginFallback(): string {
  const env = import.meta.env as Record<string, string | undefined>;
  const envUrl = (env.VITE_FRONTEND_URL ?? '').trim().replace(/\/+$/, '');
  if (typeof window !== 'undefined' && window.location?.origin) {
    return window.location.origin.replace(/\/+$/, '');
  }
  return envUrl || PRODUCTION_ORIGIN;
}

function extractTokenFromLink(resetLink: string): string {
  const trimmed = resetLink.trim();
  if (!trimmed) return '';
  try {
    const url = new URL(trimmed, getOriginFallback());
    return (
      url.searchParams.get('token') ??
      url.searchParams.get('reset_token') ??
      url.searchParams.get('code') ??
      ''
    ).trim();
  } catch {
    const match = trimmed.match(/[?&](?:token|reset_token|code)=([^&]+)/i);
    return match ? decodeURIComponent(match[1]).trim() : '';
  }
}

function normalizeResetLink(rawLink: string, token: string): string {
  const origin = getOriginFallback();
  const trimmed = rawLink.trim();

  if (trimmed) {
    try {
      const url = new URL(trimmed, origin);
      if (token && !url.searchParams.get('token') && !url.searchParams.get('reset_token')) {
        url.searchParams.set('token', token);
      }
      return url.toString();
    } catch {
      return trimmed;
    }
  }

  if (!token) return `${origin}/?mode=reset`;
  return `${origin}/?token=${encodeURIComponent(token)}`;
}

async function sendResetEmailViaEmailJS(
  toEmail: string,
  resetLink: string,
  tokenFromBackend = ''
): Promise<boolean> {
  const env = import.meta.env as Record<string, string | undefined>;
  const serviceId = (env.VITE_EMAILJS_SERVICE_ID ?? '').trim();
  const templateId = (env.VITE_EMAILJS_TEMPLATE_ID ?? '').trim();
  const publicKey = (env.VITE_EMAILJS_PUBLIC_KEY ?? '').trim();

  if (!serviceId || !templateId || !publicKey) {
    return false;
  }

  const token = (tokenFromBackend || extractTokenFromLink(resetLink)).trim();
  const finalLink = normalizeResetLink(resetLink, token);

  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 15000);

  try {
    const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: controller.signal,
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        template_params: {
          to_email: toEmail,
          email: toEmail,
          user_email: toEmail,
          recipient: toEmail,
          reply_to: toEmail,
          to_name: toEmail.split('@')[0] || 'User',
          link: finalLink,
          reset_link: finalLink,
          reset_url: finalLink,
          action_url: finalLink,
          token,
          reset_token: token,
          company_name: DEFAULT_COMPANY_NAME,
          brand_name: DEFAULT_COMPANY_NAME,
        },
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(errText || 'Failed to send reset email via EmailJS.');
    }

    return true;
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export function AuthPage({ onSuccess, onAuthenticated, apiBase = '' }: AuthPageProps) {
  const initialToken = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('token') ?? params.get('reset_token') ?? '';
  }, []);

  const [mode, setMode] = useState<AuthMode>(initialToken ? 'reset' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetToken, setResetToken] = useState(initialToken);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (initialToken) {
      setResetToken(initialToken);
      setMode('reset');
    }
  }, [initialToken]);

  const base = apiBase.replace(/\/+$/, '');

  async function postAuth(paths: string[], payload: Record<string, unknown>) {
    let lastError = 'Request failed';
    for (const path of paths) {
      const res = await fetch(`${base}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(payload),
      });

      const contentType = res.headers.get('content-type') ?? '';
      const body = contentType.includes('application/json')
        ? await res.json().catch(() => null)
        : await res.text().catch(() => '');

      if (res.ok) return body;

      lastError = extractErrorMessage(body, res.statusText || 'Request failed');
      if (res.status !== 404) {
        throw new Error(lastError);
      }
    }
    throw new Error(lastError);
  }

  function completeAuth(data: unknown) {
    const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
    const userObj = (obj.user && typeof obj.user === 'object' ? obj.user : obj) as User;
    if (typeof obj.access_token === 'string') {
      localStorage.setItem('cognito_access_token', obj.access_token);
    }
    onSuccess?.(userObj);
    onAuthenticated?.(userObj);
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (mode === 'reset') {
      if (!resetToken.trim()) {
        setError('Please enter your reset token.');
        return;
      }
      if (newPassword.length < 8) {
        setError('New password must be at least 8 characters.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    }

    setLoading(true);
    try {
      if (mode === 'login') {
        const data = await postAuth(
          ['/api/v1/auth/login', '/api/auth/login'],
          { email: email.trim(), password }
        );
        completeAuth(data);
      } else if (mode === 'register') {
        const data = await postAuth(
          ['/api/v1/auth/register', '/api/auth/signup', '/api/auth/register'],
          { display_name: name.trim(), name: name.trim(), email: email.trim(), password }
        );
        completeAuth(data);
      } else if (mode === 'forgot') {
        const cleanEmail = email.trim();
        const data = await postAuth(
          [
            '/api/v1/auth/reset-password-request',
            '/api/v1/auth/forgot-password',
            '/api/auth/password-reset/request',
          ],
          { email: cleanEmail }
        );

        const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
        const resetLink = typeof obj.reset_link === 'string' ? obj.reset_link.trim() : '';
        const backendToken = typeof obj.token === 'string' ? obj.token.trim() : '';
        const token = backendToken || extractTokenFromLink(resetLink);

        if (token) setResetToken(token);

        if (resetLink || token) {
          const sentViaEmailJS = await sendResetEmailViaEmailJS(cleanEmail, resetLink, token);
          if (sentViaEmailJS) {
            setNotice('Reset link has been sent to your email (check Inbox & Spam).');
          } else {
            setNotice(`Reset token ready: ${token || resetLink}`);
          }
        } else {
          setNotice(
            typeof obj.message === 'string' && obj.message.trim()
              ? obj.message
              : 'If an account exists for that email, a reset link or token has been sent.'
          );
        }
      } else if (mode === 'reset') {
        await postAuth(
          [
            '/api/v1/auth/reset-password-confirm',
            '/api/v1/auth/reset-password',
            '/api/auth/password-reset/confirm',
          ],
          { token: resetToken.trim(), new_password: newPassword, password: newPassword }
        );
        setNewPassword('');
        setConfirmPassword('');
        setNotice('Password updated. You can now sign in.');
        setMode('login');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
    } finally {
      setLoading(false);
    }
  }

  function switchMode(next: AuthMode) {
    setError(null);
    setNotice(null);
    setMode(next);
  }

  const heading =
    mode === 'login'
      ? { title: 'Welcome back', subtitle: 'Sign in to continue to Cognito AI.' }
      : mode === 'register'
        ? { title: 'Create your account', subtitle: 'Start using Cognito AI in seconds.' }
        : mode === 'forgot'
          ? { title: 'Forgot password', subtitle: 'Enter your email to receive a reset link.' }
          : {
              title: 'Set a new password',
              subtitle: 'Enter your new password to finish resetting your account.',
            };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f4f1] px-4 py-10 text-slate-900">
      <div className="w-full max-w-md rounded-2xl border border-orange-200/70 bg-white p-7 shadow-xl shadow-orange-950/5">
        <BrandLogo />

        <div className="mt-6">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{heading.title}</h1>
          <p className="mt-1 text-sm text-slate-500">{heading.subtitle}</p>
        </div>

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          {mode === 'register' && (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Full name</label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Utkarsh Pandey"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-10 text-sm text-slate-900 outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                />
              </div>
            </div>
          )}

          {(mode === 'login' || mode === 'register' || mode === 'forgot') && (
            <div>
              <label className="mb-1.5 block text-sm font-medium text-slate-700">Email</label>
              <div className="relative">
                <Mail className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-10 text-sm text-slate-900 outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                />
              </div>
            </div>
          )}

          {(mode === 'login' || mode === 'register') && (
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <label className="block text-sm font-medium text-slate-700">Password</label>
                {mode === 'login' && (
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-xs font-semibold text-orange-600 hover:text-orange-700 hover:underline"
                  >
                    Forgot password?
                  </button>
                )}
              </div>
              <div className="relative">
                <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                  className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-10 text-sm text-slate-900 outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                />
              </div>
            </div>
          )}

          {mode === 'reset' && (
            <>
              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">Reset token</label>
                <div className="relative">
                  <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    placeholder="Paste reset token"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-10 text-sm text-slate-900 outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">New password</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-10 text-sm text-slate-900 outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                  />
                </div>
              </div>

              <div>
                <label className="mb-1.5 block text-sm font-medium text-slate-700">
                  Confirm new password
                </label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter new password"
                    className="w-full rounded-xl border border-slate-300 bg-white py-2.5 pr-3 pl-10 text-sm text-slate-900 outline-none transition focus:border-orange-500 focus:ring-2 focus:ring-orange-500/20"
                  />
                </div>
              </div>
            </>
          )}

          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm font-medium text-red-700">
              {error}
            </div>
          )}

          {notice && (
            <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-sm text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="break-all">{notice}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-orange-500/25 transition hover:from-orange-600 hover:to-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {loading
              ? 'Please wait...'
              : mode === 'login'
                ? 'Sign in'
                : mode === 'register'
                  ? 'Create account'
                  : mode === 'forgot'
                    ? 'Send reset link'
                    : 'Update password'}
          </button>
        </form>

        <div className="mt-5 text-center text-sm text-slate-600">
          {mode === 'login' && (
            <>
              Don't have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('register')}
                className="font-semibold text-orange-600 hover:underline"
              >
                Create account
              </button>
            </>
          )}

          {mode === 'register' && (
            <>
              Already have an account?{' '}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="font-semibold text-orange-600 hover:underline"
              >
                Sign in
              </button>
            </>
          )}

          {(mode === 'forgot' || mode === 'reset') && (
            <div className="flex flex-col items-center gap-2">
              {mode === 'forgot' && (
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="text-xs font-medium text-orange-600 hover:underline"
                >
                  Have a reset token? Set a new password
                </button>
              )}
              <button
                type="button"
                onClick={() => switchMode('login')}
                className="inline-flex items-center gap-1.5 font-medium text-slate-700 hover:text-orange-600"
              >
                <ArrowLeft className="h-4 w-4" />
                Back to Sign in
              </button>
            </div>
          )}
        </div>

        <div className="mt-6 flex items-center justify-center gap-1.5 border-t border-slate-100 pt-4 text-xs text-slate-400">
          <ShieldCheck className="h-3.5 w-3.5 text-orange-500" />
          <span>Secure account access · Cognito AI</span>
        </div>
      </div>
    </div>
  );
}

export default AuthPage;