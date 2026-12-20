import React, { useState } from 'react';
import { Mail, Lock, User as UserIcon, ArrowRight, RefreshCw, LogOut, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { Button, Field, Input } from '../ui/Primitives';

const BACKDROP_URL = '/src/assets/images/showroom_auth_backdrop_1797729849226.jpg';
const ICON_URL = '/src/assets/images/showroom_app_icon_1797729848632.jpg';

export function AuthScreen({ onSwitchToCustomer }: { onSwitchToCustomer?: () => void }) {
  const {
    firebaseUser,
    needsVerification,
    authError,
    providerSetupHint,
    signInWithGoogle,
    signInWithEmail,
    signUpWithEmail,
    resendVerification,
    refreshUser,
    signOut,
    clearAuthError,
  } = useAuth();

  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [verificationSent, setVerificationSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim() || !password) return;
    setSubmitting(true);
    try {
      if (mode === 'signin') {
        await signInWithEmail(email, password);
      } else {
        await signUpWithEmail(name, email, password);
      }
    } finally {
      setSubmitting(false);
    }
  };

  if (firebaseUser && needsVerification) {
    return (
      <div className="min-h-screen bg-[#0C0A09] text-[#F5EFE8] flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-[#16120F] border border-[#2E251E] rounded-lg p-7 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-md bg-[#211B16] border border-[#322820] flex items-center justify-center text-[#C88A4B]">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h1 className="text-lg font-semibold text-[#F5EFE8]">Verify Your Email</h1>
              <p className="text-xs text-[#8C8177]">{firebaseUser.email}</p>
            </div>
          </div>
          <p className="text-sm text-[#A69B90] leading-relaxed">
            For showroom security, please verify your email address before accessing live GST billing, inventory, and accounting records. Click the link sent to your inbox, then refresh below.
          </p>
          {verificationSent && (
            <p className="text-xs text-[#48C288]">Verification email resent. Check your inbox and spam folder.</p>
          )}
          {authError && <p className="text-xs text-[#E66B6B]">{authError}</p>}
          <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
            <Button
              variant="primary"
              className="flex-1"
              onClick={async () => {
                setSubmitting(true);
                await refreshUser();
                setSubmitting(false);
              }}
              disabled={submitting}
            >
              <RefreshCw className="w-4 h-4" />
              I Verified — Continue
            </Button>
            <Button
              variant="secondary"
              onClick={async () => {
                await resendVerification();
                setVerificationSent(true);
              }}
            >
              Resend Email
            </Button>
          </div>
          <button
            type="button"
            onClick={signOut}
            className="w-full flex items-center justify-center gap-2 text-xs text-[#8C8177] hover:text-[#F5EFE8] pt-2 cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign out and use another account
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#0C0A09] text-[#F5EFE8] grid lg:grid-cols-12">
      {/* Left Architectural Showroom Showcase */}
      <div className="relative hidden lg:flex lg:col-span-7 flex-col justify-between overflow-hidden bg-[#110E0C] border-r border-[#241D17]">
        <img
          src={BACKDROP_URL}
          alt="Luxury dark architectural showroom interior with smoked walnut and warm bronze lighting"
          referrerPolicy="no-referrer"
          className="absolute inset-0 w-full h-full object-cover object-center opacity-80"
          onError={(e) => {
            (e.currentTarget as HTMLImageElement).style.display = 'none';
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#0C0A09] via-[#0C0A09]/55 to-[#0C0A09]/35" />

        <div className="relative z-10 p-10 flex items-center gap-3">
          <img
            src={ICON_URL}
            alt="Narayan Smart Showroom OS"
            referrerPolicy="no-referrer"
            className="w-10 h-10 rounded-md object-cover border border-[#3D3127]"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).style.display = 'none';
            }}
          />
          <span className="font-display text-lg font-semibold tracking-tight text-[#F5EFE8]">
            Narayan Smart Showroom OS
          </span>
        </div>

        <div className="relative z-10 p-10 max-w-xl space-y-4">
          <h1 className="text-4xl font-semibold text-[#F5EFE8] leading-tight">
            Admin &amp; Staff ERP for showroom billing, stock, and operations.
          </h1>
          <p className="text-sm text-[#C5B9AD] leading-relaxed">
            GST-compliant POS billing with CGST/SGST and IGST split, HSN tax summaries, multi-warehouse stock control, quotations, purchase orders, work orders, and live Customer Portal API sync.
          </p>
          <div className="pt-4 flex items-center gap-3 text-xs text-[#A69B90]">
            <span>Offline-First PWA</span>
            <span aria-hidden="true">·</span>
            <span>Connected REST API</span>
            <span aria-hidden="true">·</span>
            <span>Flutter Desktop &amp; Mobile Ready</span>
          </div>
        </div>
      </div>

      {/* Right Sign-In Column */}
      <div className="lg:col-span-5 flex flex-col justify-center px-6 py-10 sm:px-12 bg-[#0C0A09]">
        <div className="w-full max-w-sm mx-auto space-y-7">
          {/* Mobile Brand Header */}
          <div className="lg:hidden flex items-center gap-3 pb-2">
            <img
              src={ICON_URL}
              alt="Narayan Smart Showroom OS"
              referrerPolicy="no-referrer"
              className="w-9 h-9 rounded-md object-cover border border-[#3D3127]"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).style.display = 'none';
              }}
            />
            <span className="font-display text-lg font-semibold text-[#F5EFE8]">
              Narayan Smart Showroom OS
            </span>
          </div>

          <div className="space-y-1.5">
            <p className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#D99B58]">
              Admin &amp; Staff Portal
            </p>
            <h2 className="text-2xl font-semibold text-[#F5EFE8]">
              {mode === 'signin' ? 'Sign in to Admin ERP' : 'Create staff account'}
            </h2>
            <p className="text-sm text-[#8C8177]">
              {mode === 'signin'
                ? 'Authorized staff only. Access GST billing, inventory, orders, and reports.'
                : 'New accounts start with Customer role until approved by an Owner/Admin.'}
            </p>
          </div>

          {/* Primary Google Sign-In */}
          <button
            type="button"
            onClick={signInWithGoogle}
            className="w-full min-h-[44px] flex items-center justify-center gap-3 px-4 py-2.5 rounded-md bg-[#F5EFE8] hover:bg-white text-[#110E0C] text-sm font-semibold transition-colors cursor-pointer"
          >
            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
              />
              <path
                fill="#FBBC05"
                d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
              />
              <path
                fill="#EA4335"
                d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
              />
            </svg>
            Continue with Google
          </button>

          <div className="flex items-center gap-3 text-xs text-[#6E6359]">
            <span className="h-px flex-1 bg-[#241D17]" />
            <span>or use email</span>
            <span className="h-px flex-1 bg-[#241D17]" />
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'signup' && (
              <Field label="Full Name" required>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-[#6E6359] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <Input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Rajesh Sharma"
                    className="pl-9"
                  />
                </div>
              </Field>
            )}

            <Field label="Email Address" required>
              <div className="relative">
                <Mail className="w-4 h-4 text-[#6E6359] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@showroom.in"
                  className="pl-9"
                />
              </div>
            </Field>

            <Field label="Password" required>
              <div className="relative">
                <Lock className="w-4 h-4 text-[#6E6359] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  type="password"
                  required
                  minLength={6}
                  autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
                  className="pl-9"
                />
              </div>
            </Field>

            {authError && (
              <div className="bg-[#2B1717] border border-[#4E2828] rounded-md px-3 py-2.5 text-xs text-[#F2A6A6] leading-relaxed">
                {authError}
                {providerSetupHint && (
                  <p className="mt-1.5 text-[#D9C7B8]">
                    Admin setup: Firebase Console → Authentication → Sign-in method → Email/Password → Enable.
                  </p>
                )}
              </div>
            )}

            <Button type="submit" variant="primary" size="lg" className="w-full" disabled={submitting}>
              {submitting ? 'Please wait...' : mode === 'signin' ? 'Sign In' : 'Create Account'}
              <ArrowRight className="w-4 h-4" />
            </Button>
          </form>

          <p className="text-center text-xs text-[#8C8177]">
            {mode === 'signin' ? "Don't have a staff account? " : 'Already have an account? '}
            <button
              type="button"
              onClick={() => {
                clearAuthError();
                setMode(mode === 'signin' ? 'signup' : 'signin');
              }}
              className="text-[#D99B58] hover:text-[#F5EFE8] font-medium cursor-pointer"
            >
              {mode === 'signin' ? 'Create one' : 'Sign in'}
            </button>
          </p>

          {onSwitchToCustomer && (
            <div className="pt-4 border-t border-[#241D17] text-center">
              <button
                type="button"
                onClick={onSwitchToCustomer}
                className="text-xs text-[#A69B90] hover:text-[#D99B58] transition-colors cursor-pointer"
              >
                Looking for the showroom? Open Customer Page →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
