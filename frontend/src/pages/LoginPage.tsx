import React, { useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Mail, ShieldCheck } from 'lucide-react';
import loginHero from '@/assets/login-hero.jpg';
import { Button } from '@/components/ui/button';
import { ModalDialog } from '@/components/ui/dialog';
import { useAuth } from '@/context/AuthContext';

export function LoginPage() {
  const { user, settings, signIn, loading } = useAuth();
  const navigate = useNavigate();

  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoModal, setInfoModal] = useState<'overview' | 'contact' | 'forgot' | 'register' | null>(null);

  if (!loading && user) {
    const dest =
      user.role === 'student_athlete' ? '/events' : user.role === 'referee' ? '/results' : '/dashboard';
    return <Navigate to={dest} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!identifier.trim() || !password) {
      setErrorMsg('Please enter your username/email and password.');
      return;
    }
    setSubmitting(true);
    try {
      const signedUser = await signIn(identifier.trim(), password);
      const dest =
        signedUser.role === 'student_athlete'
          ? '/events'
          : signedUser.role === 'referee'
            ? '/results'
            : '/dashboard';
      navigate(dest, { replace: true });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Invalid login credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen relative overflow-hidden flex flex-col justify-between bg-[#0b192d] text-white">
      {/* Fullscreen atmospheric monochrome athletic photo backdrop */}
      <img
        src={loginHero}
        alt=""
        aria-hidden="true"
        className="absolute inset-0 h-full w-full object-cover object-center opacity-45 grayscale contrast-125 pointer-events-none select-none"
      />
      {/* Dashboard Deep Navy vignette overlay */}
      <div
        aria-hidden="true"
        className="absolute inset-0 bg-gradient-to-br from-[#091526]/85 via-[#142B4A]/70 to-[#071120]/90 pointer-events-none"
      />

      {/* Left-Top Slanted Geometric Dashboard Accents (replacing reference red/black with #142B4A, #2563EB & #F59E0B) */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute -top-24 left-[11%] w-16 sm:w-24 h-[58%] bg-[#0f223d]/90 -skew-x-[32deg] shadow-2xl"
        />
        <div
          className="absolute -top-20 left-[15.5%] w-8 sm:w-12 h-[54%] bg-[#2563EB] -skew-x-[32deg] shadow-[0_0_40px_rgba(37,99,235,0.45)]"
        />
        <div
          className="absolute top-[22%] left-[5%] w-[2px] h-52 bg-white/35 rotate-[32deg]"
        />

        {/* Right-Bottom Slanted Geometric Dashboard Accents */}
        <div
          className="hidden sm:block absolute -bottom-24 right-[15%] w-24 md:w-32 h-[82%] bg-[#0b182c]/85 -skew-x-[32deg]"
        />
        <div
          className="absolute -bottom-24 right-[12%] sm:right-[23%] w-9 sm:w-12 h-[82%] bg-[#2563EB] -skew-x-[32deg] shadow-[0_0_45px_rgba(37,99,235,0.5)]"
        />
        <div
          className="absolute -bottom-20 right-[11%] sm:right-[22.3%] w-1.5 h-[78%] bg-[#F59E0B] -skew-x-[32deg] opacity-90"
        />
        <div
          className="hidden sm:block absolute bottom-[18%] right-[7%] w-[2px] h-48 bg-white/35 rotate-[32deg]"
        />
      </div>

      {/* Minimal Top Bar Matching Reference Photo */}
      <header className="relative z-10 flex items-center justify-between gap-4 px-6 sm:px-12 pt-6 pb-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {settings.school_logo_url ? (
            <img
              src={settings.school_logo_url}
              alt="Portal Logo"
              className="h-7 w-7 rounded-md object-cover border border-white/25 bg-white/10 shrink-0"
            />
          ) : null}
          <span className="text-xs sm:text-sm font-bold tracking-[0.22em] text-white uppercase truncate">
            {settings.system_name || settings.dashboard_header_label || 'SC-SMS ATHLETICS'}
          </span>
        </div>

        <nav aria-label="Portal public links" className="flex items-start gap-6 sm:gap-9 text-xs font-medium tracking-wide">
          <button
            type="button"
            onClick={() => setInfoModal(null)}
            className="flex flex-col items-center text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"
          >
            <span className="underline underline-offset-4 decoration-[#2563EB] decoration-2 font-semibold">Home</span>
            <span aria-hidden="true" className="mt-1 text-[8px] leading-none text-white">
              ▲
            </span>
          </button>
          <button
            type="button"
            onClick={() => setInfoModal('overview')}
            className="text-slate-300 hover:text-white transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"
          >
            Overview
          </button>
          <button
            type="button"
            onClick={() => setInfoModal('contact')}
            className="text-slate-300 hover:text-white transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"
          >
            Contact
          </button>
        </nav>
      </header>

      {/* Centered Transparent Minimal Login Form */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-6 py-10">
        <div className="w-full max-w-[380px] text-center">
          {/* Centered Crest Emblem (Editable by Admin via login_logo_url or school_logo_url) */}
          <div className="mx-auto flex items-center justify-center">
            {settings.login_logo_url || settings.school_logo_url ? (
              <img
                src={settings.login_logo_url || settings.school_logo_url || ''}
                alt="Login Crest Emblem"
                className="h-16 w-16 rounded-2xl border-2 border-[#F59E0B] bg-[#142B4A]/90 object-cover p-1 shadow-[0_6px_24px_rgba(37,99,235,0.45)]"
              />
            ) : (
              <div className="relative flex h-16 w-16 items-center justify-center">
                <svg
                  viewBox="0 0 64 64"
                  className="h-16 w-16 drop-shadow-[0_6px_20px_rgba(37,99,235,0.45)]"
                  aria-hidden="true"
                >
                  <path
                    d="M32 4 L54 12 V30 C54 45 43 56 32 60 C21 56 10 45 10 30 V12 Z"
                    fill="#142B4A"
                    stroke="#F59E0B"
                    strokeWidth="2.5"
                  />
                  <path
                    d="M32 10 L48 16 V29 C48 40 40 49 32 53 C24 49 16 40 16 29 V16 Z"
                    fill="#2563EB"
                    fillOpacity="0.25"
                  />
                </svg>
                <span className="absolute text-xs font-black tracking-widest text-white">
                  {(settings.dashboard_header_label || 'SC-SMS').slice(0, 6)}
                </span>
              </div>
            )}
          </div>

          <h1 className="mt-4 text-2xl sm:text-[26px] font-extrabold tracking-[0.14em] text-white uppercase">
            {settings.login_heading || 'PLEASE LOG IN'}
          </h1>
          {settings.login_description ? (
            <p className="mt-2 text-xs sm:text-sm text-slate-200/90 leading-relaxed">
              {settings.login_description}
            </p>
          ) : null}

          {errorMsg ? (
            <div
              role="alert"
              aria-live="assertive"
              className="mt-5 flex items-center gap-2 rounded-lg border border-red-400/60 bg-red-950/75 px-3.5 py-2.5 text-left text-xs font-semibold text-red-100"
            >
              <AlertCircle className="h-4 w-4 shrink-0 text-red-300" aria-hidden="true" />
              <span>{errorMsg}</span>
            </div>
          ) : null}

          <form onSubmit={handleSubmit} className="mt-8 space-y-6 text-left">
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-xs font-medium tracking-wide text-slate-200 mb-1"
              >
                Username or Email <span aria-hidden="true" className="text-[#F59E0B]">*</span>
              </label>
              <input
                id="login-identifier"
                name="identifier"
                type="text"
                required
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                enterKeyHint="next"
                placeholder="Enter username or email"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                className="w-full min-h-[44px] bg-transparent border-0 border-b border-white/60 px-0 py-2 text-base text-white placeholder:text-slate-400/75 focus:outline-none focus:border-[#2563EB] focus-visible:ring-2 focus-visible:ring-[#2563EB]/70 transition-colors"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-medium tracking-wide text-slate-200 mb-1"
              >
                Password <span aria-hidden="true" className="text-[#F59E0B]">*</span>
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  enterKeyHint="done"
                  placeholder="Enter password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[44px] bg-transparent border-0 border-b border-white/60 pl-0 pr-11 py-2 text-base text-white placeholder:text-slate-400/75 focus:outline-none focus:border-[#2563EB] focus-visible:ring-2 focus-visible:ring-[#2563EB]/70 transition-colors"
                />
                <button
                  type="button"
                  aria-pressed={showPassword}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute right-0 top-1/2 -translate-y-1/2 inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-md text-slate-300 hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div className="flex justify-end -mt-3">
              <button
                type="button"
                onClick={() => setInfoModal('forgot')}
                className="text-xs font-medium text-slate-200 underline underline-offset-4 hover:text-[#F59E0B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"
              >
                Forgot your password?
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full min-h-[48px] bg-white text-[#142B4A] font-extrabold text-sm tracking-[0.16em] uppercase hover:bg-slate-100 active:bg-slate-200 transition-colors disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#F59E0B] cursor-pointer shadow-xl"
            >
              {submitting ? 'SIGNING IN...' : 'LOGIN'}
            </button>

            <div className="pt-1 text-center">
              <button
                type="button"
                onClick={() => setInfoModal('register')}
                className="text-xs font-medium text-slate-200 underline underline-offset-4 hover:text-[#F59E0B] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#2563EB]"
              >
                Don&apos;t have an account?
              </button>
            </div>
          </form>
        </div>
      </main>

      <div aria-hidden="true" className="relative z-10 pb-4 text-center text-[11px] text-slate-400/75 tracking-wide">
        School / College Sports Management System · Supabase PostgreSQL &amp; RBAC
      </div>

      {/* Portal Information Modals (Accessible Native Dialog) */}
      <ModalDialog
        open={infoModal !== null}
        onOpenChange={(v) => !v && setInfoModal(null)}
        title={
          infoModal === 'overview'
            ? 'SC-SMS Sports Portal Overview'
            : infoModal === 'contact'
              ? 'Sports Department Contact'
              : infoModal === 'forgot'
                ? 'Password Assistance'
                : 'Account Provisioning'
        }
      >
        <div className="space-y-4 text-sm text-slate-600">
          {infoModal === 'overview' ? (
            <div className="space-y-2.5">
              <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
                <ShieldCheck className="h-5 w-5 text-sports shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold text-navy">Centralized Athletic Administration</p>
                  <p className="text-xs mt-1">
                    Manage tournaments, sports catalogs, team rosters with logos, elimination &amp; round-robin
                    brackets, live match scoring &amp; team points, attendance, facilities, equipment, and confidential
                    medical records with PostgreSQL Row Level Security.
                  </p>
                </div>
              </div>
            </div>
          ) : infoModal === 'contact' ? (
            <div className="flex items-start gap-2.5 rounded-xl bg-slate-50 border border-slate-200 p-3">
              <Mail className="h-5 w-5 text-navy shrink-0 mt-0.5" />
              <div>
                <p className="font-bold text-navy">{settings.school_name || 'School / College Sports Department'}</p>
                <p className="text-xs mt-1">
                  Reach out to the designated System Administrator or Sports Office for credential issues or event
                  inquiries.
                </p>
              </div>
            </div>
          ) : infoModal === 'forgot' ? (
            <p className="text-xs leading-relaxed">
              For security and PostgreSQL RBAC compliance, passwords are managed through the single System
              Administrator under <strong>User &amp; Role Management</strong>. Please contact your Administrator to reset
              your account password.
            </p>
          ) : (
            <p className="text-xs leading-relaxed">
              User accounts for Student-Athletes, Scorekeepers, Coaches, Coordinators, Equipment Managers, and Medical
              Staff are provisioned by the single System Administrator. Contact your Sports Office to request your
              institutional login.
            </p>
          )}
          <div className="flex justify-end">
            <Button type="button" variant="primary" onClick={() => setInfoModal(null)}>
              Close
            </Button>
          </div>
        </div>
      </ModalDialog>
    </div>
  );
}
