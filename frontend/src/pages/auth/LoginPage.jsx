import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import QRCode from 'qrcode';
import { api } from '../../services/api';
import { formatRoleLabel, ROLE_HOME_ROUTES, useAuth } from '../../context/AuthContext';
import { AlertBanner } from '../../components/common/Toast';
import { IconCheck, IconEye, IconEyeOff, IconKey, IconQr, IconShield } from '../../components/common/Icons';

const ROLE_OPTIONS = [
  { value: 'ADMIN', label: 'Admin', desc: 'Institution admin' },
  { value: 'ISSUER', label: 'Issuer', desc: 'Exam cell issuer' },
  { value: 'HOLDER', label: 'Student', desc: 'Student portal' },
  { value: 'VERIFIER', label: 'Verifier', desc: 'Credential verifier' },
];

const SECURITY_FEATURES = [
  {
    title: 'e-IDStack Passwordless Wallet Login',
    detail: 'Single-use QR proof requests verified directly via the e-IDStack mobile application.',
  },
  {
    title: 'BCovrin & Hyperledger Indy Trust',
    detail: 'Verifiable Credentials anchored with zero student PII stored on the distributed ledger.',
  },
  {
    title: 'Strict Server-Side RBAC Isolation',
    detail: 'Dedicated portal sessions and CSRF validation for Admin, Issuer, Student, and Verifier.',
  },
];

function getSafeRedirect(role, nextUrl) {
  const fallback = ROLE_HOME_ROUTES[role] || '/';
  if (!nextUrl || !nextUrl.startsWith('/')) return fallback;
  const rolePrefix = `/${String(role || '').toLowerCase()}`;
  return nextUrl.startsWith(rolePrefix) ? nextUrl : fallback;
}

function formatCountdown(seconds) {
  const safe = Math.max(0, Math.floor(seconds));
  const m = String(Math.floor(safe / 60)).padStart(2, '0');
  const s = String(safe % 60).padStart(2, '0');
  return `${m}:${s}`;
}

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { establishSession, isAuthenticated, user } = useAuth();

  const initialRole = searchParams.get('role')?.toUpperCase();
  const [intendedRole, setIntendedRole] = useState(
    ROLE_OPTIONS.some((r) => r.value === initialRole) ? initialRole : 'ADMIN'
  );
  const [authMethod, setAuthMethod] = useState('credential'); // 'credential' | 'password'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // e-IDStack QR Authentication State
  const [walletSession, setWalletSession] = useState(null);
  const [walletQrDataUrl, setWalletQrDataUrl] = useState('');
  const [walletStatusText, setWalletStatusText] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);

  const nextUrl = searchParams.get('next');

  useEffect(() => {
    if (isAuthenticated && user) {
      navigate(getSafeRedirect(user.role, nextUrl), { replace: true });
    }
  }, [isAuthenticated, user, navigate, nextUrl]);

  const cancelWalletFlow = useCallback(async ({ silent = false } = {}) => {
    const activeId = walletSession?.sessionId;
    setWalletSession(null);
    setWalletQrDataUrl('');
    setWalletStatusText('');
    setSecondsLeft(0);
    if (activeId) {
      await api.post(`/auth/wallet/${encodeURIComponent(activeId)}/cancel`, {}).catch(() => {});
    }
    if (!silent) {
      setError('');
    }
  }, [walletSession?.sessionId]);

  const startWalletFlow = async (forceNewOffer = false) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your registered email address first.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      if (walletSession?.sessionId) {
        await api.post(`/auth/wallet/${encodeURIComponent(walletSession.sessionId)}/cancel`, {}).catch(() => {});
      }
      const res = await api.post('/auth/wallet/start', {
        email: trimmedEmail,
        intendedRole,
        forceNewOffer,
      });
      const data = res.data;
      const qr = await QRCode.toDataURL(data.shortUrl, {
        errorCorrectionLevel: 'M',
        scale: 6,
        margin: 4,
      });
      setWalletSession(data);
      setWalletQrDataUrl(qr);
      setWalletStatusText(
        data.sessionType === 'ISSUE_ONBOARDING'
          ? 'Waiting for wallet onboarding approval...'
          : 'Waiting for e-IDStack credential approval...'
      );
      const remaining = Math.max(0, Math.floor((new Date(data.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(remaining || 300);
    } catch (err) {
      setWalletSession(null);
      setWalletQrDataUrl('');
      setError(err.message || 'Unable to generate authentication QR code.');
    } finally {
      setLoading(false);
    }
  };

  // Countdown timer
  useEffect(() => {
    if (!walletSession?.expiresAt) return undefined;
    const tick = () => {
      const remaining = Math.max(0, Math.floor((new Date(walletSession.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(remaining);
      if (remaining <= 0) {
        setWalletStatusText('QR code expired. Click Regenerate QR to continue.');
      }
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [walletSession?.expiresAt]);

  // Poll e-IDStack session status
  useEffect(() => {
    if (!walletSession?.sessionId) return undefined;
    let active = true;
    let timer;

    const poll = async () => {
      try {
        const res = await api.get(`/auth/wallet/${encodeURIComponent(walletSession.sessionId)}/status`);
        if (!active) return;
        const payload = res.data;

        if (payload.authenticated && payload.user) {
          setWalletStatusText('Authenticated! Redirecting to dashboard...');
          establishSession(payload);
          navigate(getSafeRedirect(payload.user.role, nextUrl), { replace: true });
          return;
        }

        if (payload.status === 'ACCESS_DENIED') {
          setError(payload.failureReason || 'Access Denied – Unauthorized Role');
          setWalletSession(null);
          setWalletQrDataUrl('');
          setWalletStatusText('');
          return;
        }

        if (['FAILED', 'EXPIRED', 'CANCELLED', 'COMPLETED'].includes(payload.status)) {
          setWalletStatusText(payload.failureReason || payload.reason || `QR code ${payload.status.toLowerCase()}. Please regenerate.`);
          return;
        }

        setWalletStatusText(
          payload.sessionType === 'ISSUE_ONBOARDING'
            ? `Waiting for wallet onboarding (${payload.externalStatus || 'PENDING'})...`
            : `Waiting for credential proof (${payload.externalStatus || 'PENDING'})...`
        );
        timer = setTimeout(poll, 2500);
      } catch (err) {
        if (!active) return;
        if (err.status === 403) {
          setError(err.message || 'Access Denied – Unauthorized Role');
          setWalletSession(null);
          setWalletQrDataUrl('');
          setWalletStatusText('');
          return;
        }
        timer = setTimeout(poll, 3500);
      }
    };

    timer = setTimeout(poll, 2000);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [walletSession?.sessionId, establishSession, navigate, nextUrl]);

  const handlePasswordSubmit = async (event) => {
    event.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await api.post('/auth/login', {
        email: email.trim(),
        password,
        intendedRole,
      });
      establishSession(res.data);
      navigate(getSafeRedirect(res.data.user.role, nextUrl), { replace: true });
    } catch (err) {
      if (err.code === 'ROLE_MISMATCH') {
        setError('Access Denied – Unauthorized Role');
      } else {
        setError(err.message || 'Invalid email or password.');
      }
    } finally {
      setLoading(false);
    }
  };

  const handleRoleChange = (nextRole) => {
    setIntendedRole(nextRole);
    setError('');
    if (walletSession) {
      cancelWalletFlow({ silent: true });
    }
  };

  const handleCredentialSubmit = (event) => {
    event.preventDefault();
    startWalletFlow(false);
  };

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 animate-login-fade">
      {/* Left Panel: Deep Teal Branding & Floating Shapes */}
      <div className="relative overflow-hidden bg-[#0D3B3D] text-white p-8 sm:p-12 lg:p-14 flex flex-col justify-between">
        <div
          className="pointer-events-none absolute -top-20 -right-16 w-72 h-72 rounded-full bg-[#7FD8C4]/15 animate-float-slow"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute top-1/2 -left-20 w-56 h-56 rounded-full bg-[#145457] animate-float-slow-reverse"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-16 right-16 w-44 h-44 rounded-full bg-[#FF6B4A]/20 animate-float-slow"
          aria-hidden="true"
        />

        {/* Branding Header */}
        <div className="relative z-10 flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-3 group">
            <div className="w-10 h-10 rounded-[14px] bg-[#7FD8C4] text-[#0D2B2C] flex items-center justify-center shadow-sm">
              <IconShield className="w-5 h-5" />
            </div>
            <div>
              <span className="font-display text-xl font-bold tracking-[-0.02em] text-white block leading-tight">
                ProCertify
              </span>
              <span className="text-[11px] text-[#7FA9A3]">Academic Credential Ledger</span>
            </div>
          </Link>

          <Link
            to="/"
            className="text-xs font-semibold text-[#CFE9E2] hover:text-[#7FD8C4] transition px-3 py-1.5 rounded-full bg-[#145457]/80"
          >
            ← Back to Home
          </Link>
        </div>

        {/* Main Messaging & Staggered Security Features */}
        <div className="relative z-10 my-10 space-y-8 max-w-lg">
          <div className="space-y-4">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#145457] text-[#7FD8C4] text-xs font-semibold">
              <span className="w-2 h-2 rounded-full bg-[#FF6B4A]" />
              Passwordless e-IDStack Authentication
            </span>
            <h2 className="font-display text-[30px] sm:text-[32px] font-bold leading-[1.2] tracking-[-0.02em] text-white">
              Provisional Certificate Portal
            </h2>
            <p className="text-[#CFE9E2] text-[15px] leading-relaxed">
              Select your role, enter your registered email, and authenticate using a single-use
              e-IDStack wallet QR code.
            </p>
          </div>

          <div className="space-y-4">
            {SECURITY_FEATURES.map((feat, idx) => (
              <div
                key={feat.title}
                style={{ '--stagger-index': idx + 1 }}
                className="animate-stagger flex items-start gap-3.5 p-4 rounded-[18px] bg-[#145457]/75 border border-[#7FD8C4]/15"
              >
                <div className="w-8 h-8 rounded-full bg-[#7FD8C4] text-[#0D2B2C] flex items-center justify-center shrink-0 mt-0.5">
                  <IconCheck className="w-4 h-4" />
                </div>
                <div>
                  <p className="font-display text-sm font-bold text-white">{feat.title}</p>
                  <p className="text-xs text-[#CFE9E2] mt-0.5 leading-relaxed">{feat.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4 text-xs text-[#7FA9A3] border-t border-[#145457] pt-5">
          <span>Protected Sessions & CSRF Validation</span>
          <span>BCovrin Test Network • Hyperledger Indy</span>
        </div>
      </div>

      {/* Right Panel: Soft Mint Background & Centered Form */}
      <div className="bg-[#EEF5F2] p-6 sm:p-12 flex items-center justify-center">
        <div className="w-full max-w-[420px] space-y-5">
          <div>
            <h1 className="font-display text-[32px] font-bold text-[#0D2B2C] leading-tight tracking-[-0.02em]">
              Welcome Back
            </h1>
            <p className="text-[14px] text-[#5F7A78] mt-1">
              Select your portal role and sign in securely with e-IDStack.
            </p>
          </div>

          {error && <AlertBanner type="error" message={error} onDismiss={() => setError('')} />}

          {/* Auth Method Toggle */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-[14px] bg-white/80 border border-[#D6E5E0]">
            <button
              type="button"
              onClick={() => {
                setAuthMethod('credential');
                setError('');
              }}
              className={`py-2 px-3 rounded-[10px] text-xs font-bold transition ${
                authMethod === 'credential'
                  ? 'bg-[#0D3B3D] text-white shadow-sm'
                  : 'text-[#5F7A78] hover:text-[#0D2B2C]'
              }`}
            >
              e-IDStack Credential
            </button>
            <button
              type="button"
              onClick={() => {
                if (walletSession) cancelWalletFlow({ silent: true });
                setAuthMethod('password');
                setError('');
              }}
              className={`py-2 px-3 rounded-[10px] text-xs font-bold transition ${
                authMethod === 'password'
                  ? 'bg-[#0D3B3D] text-white shadow-sm'
                  : 'text-[#5F7A78] hover:text-[#0D2B2C]'
              }`}
            >
              Email &amp; Password
            </button>
          </div>

          {/* Role selection */}
          <div>
            <label className="block mb-2">Select Portal Role</label>
            <div className="grid grid-cols-2 gap-2.5">
              {ROLE_OPTIONS.map((role) => {
                const selected = intendedRole === role.value;
                return (
                  <button
                    key={role.value}
                    type="button"
                    disabled={loading}
                    onClick={() => handleRoleChange(role.value)}
                    className={`p-3 rounded-[14px] border text-left transition-all duration-200 ${
                      selected
                        ? 'border-[#0D3B3D] bg-white shadow-card ring-2 ring-[#7FD8C4]'
                        : 'border-[#D6E5E0] bg-white/75 hover:bg-white'
                    }`}
                  >
                    <p className="font-display text-sm font-bold text-[#0D2B2C]">{role.label}</p>
                    <p className="text-[11px] text-[#5F7A78] mt-0.5 line-clamp-1">{role.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {authMethod === 'credential' ? (
            !walletSession ? (
              <form onSubmit={handleCredentialSubmit} className="space-y-4">
                <div>
                  <label htmlFor="wallet-email" className="block mb-1.5">
                    Registered Email Address
                  </label>
                  <input
                    id="wallet-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    placeholder="you@institution.edu"
                    className="pc-input w-full px-3.5 py-2.5"
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="pc-btn pc-btn-coral w-full py-3.5 px-5 flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  <IconQr className="w-4 h-4" />
                  {loading ? 'Generating e-IDStack QR...' : 'Authenticate with Credential'}
                </button>
              </form>
            ) : (
              <div className="card-surface p-5 space-y-4 text-center">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold px-2.5 py-1 rounded-full bg-[#DCF5EE] text-[#0B7A60]">
                    {walletSession.sessionType === 'ISSUE_ONBOARDING'
                      ? 'First-Time Wallet Onboarding'
                      : 'Single-Use Proof Request'}
                  </span>
                  <span className={`font-mono font-bold ${secondsLeft <= 60 ? 'text-[#C2401F]' : 'text-[#0D3B3D]'}`}>
                    {formatCountdown(secondsLeft)}
                  </span>
                </div>

                <div className="text-xs text-[#5F7A78]">
                  <p className="font-semibold text-[#0D2B2C]">{walletSession.fullName} ({formatRoleLabel(walletSession.role)})</p>
                  <p>{walletSession.email}</p>
                </div>

                {walletQrDataUrl && (
                  <img
                    src={walletQrDataUrl}
                    alt="e-IDStack authentication QR code"
                    className={`w-56 h-56 mx-auto rounded-[16px] border border-[#D6E5E0] p-2 bg-white ${
                      secondsLeft <= 0 ? 'opacity-40 grayscale' : ''
                    }`}
                  />
                )}

                <p className="text-xs font-semibold text-[#0B7A60]">
                  {walletStatusText || 'Waiting for e-IDStack wallet approval...'}
                </p>

                {walletSession.shortUrl && (
                  <a
                    href={walletSession.shortUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="pc-btn pc-btn-teal w-full py-2.5 text-xs inline-flex items-center justify-center"
                  >
                    Open in e-IDStack Mobile App
                  </a>
                )}

                <div className="grid grid-cols-2 gap-2.5 pt-1">
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => startWalletFlow(walletSession.sessionType === 'ISSUE_ONBOARDING')}
                    className="pc-btn pc-btn-secondary py-2 text-xs disabled:opacity-60"
                  >
                    {loading ? 'Refreshing...' : 'Regenerate QR'}
                  </button>
                  <button
                    type="button"
                    onClick={() => cancelWalletFlow()}
                    className="pc-btn py-2 text-xs bg-[#FFE6DF] text-[#C2401F] border border-[#FF6B4A]/40 hover:bg-[#ffd8ce]"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )
          ) : (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label htmlFor="login-email" className="block mb-1.5">
                  Email Address
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder="you@institution.edu"
                  className="pc-input w-full px-3.5 py-2.5"
                />
              </div>

              <div>
                <label htmlFor="login-password" className="block mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    placeholder="Enter your password"
                    className="pc-input w-full px-3.5 py-2.5 pr-10"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#5F7A78] hover:text-[#0D2B2C]"
                  >
                    {showPassword ? <IconEyeOff className="w-4 h-4" /> : <IconEye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="pc-btn pc-btn-coral w-full py-3.5 px-5 flex items-center justify-center gap-2 disabled:opacity-60"
              >
                <IconKey className="w-4 h-4" />
                {loading ? 'Signing In...' : `Sign In as ${formatRoleLabel(intendedRole, { titleCase: true })}`}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
