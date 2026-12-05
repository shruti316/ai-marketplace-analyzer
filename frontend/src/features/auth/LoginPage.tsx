import React, { useState, useEffect, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  ShieldCheck,
  Eye,
  EyeOff,
  Lock,
  Mail,
  User as UserIcon,
  ArrowRight,
  Sparkles,
  Loader2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { MarketplaceNetworkVisual } from './MarketplaceNetworkVisual';
import { extractApiError } from '../../services/errorExtractor';

const loginSchema = z.object({
  email: z.string().trim().email('Please enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional(),
});

const registerSchema = z
  .object({
    fullName: z.string().trim().min(2, 'Full name must be at least 2 characters'),
    email: z.string().trim().email('Please enter a valid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters in length'),
    confirmPassword: z.string().min(1, 'Please confirm your password'),
    rememberMe: z.boolean().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type LoginFormData = z.infer<typeof loginSchema>;
type RegisterFormData = z.infer<typeof registerSchema>;

export interface LoginPageProps {
  defaultMode?: 'signin' | 'register';
}

export const LoginPage: React.FC<LoginPageProps> = ({ defaultMode = 'signin' }) => {
  const [mode, setMode] = useState<'signin' | 'register'>(defaultMode);
  const [showPassword, setShowPassword] = useState<boolean>(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState<boolean>(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [serverErrorCode, setServerErrorCode] = useState<string | null>(null);
  const [isSlowResponse, setIsSlowResponse] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);

  const { login, register: registerUser, isAuthenticated, isLoading: isAuthLoading } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const slowTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const rawFrom = (location.state as { from?: { pathname: string } })?.from?.pathname;
  const from = (rawFrom && rawFrom !== '/login' && rawFrom !== '/register' && rawFrom !== '/signup' && rawFrom !== '/')
    ? rawFrom
    : '/dashboard';

  // Automatically redirect authenticated users to /dashboard
  useEffect(() => {
    if (isAuthenticated && !isAuthLoading) {
      navigate(from, { replace: true });
    }
  }, [isAuthenticated, isAuthLoading, navigate, from]);

  // Sync mode with route if navigating between /login and /register
  useEffect(() => {
    if (location.pathname === '/register' || location.pathname === '/signup') {
      setMode('register');
    } else if (location.pathname === '/login') {
      setMode('signin');
    }
  }, [location.pathname]);

  // Form for Sign In
  const {
    register: registerLoginField,
    handleSubmit: handleLoginSubmit,
    formState: { errors: loginErrors, isSubmitting: isLoginSubmitting },
    reset: resetLoginForm,
    setValue: setLoginValue,
  } = useForm<LoginFormData>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      email: '',
      password: '',
      rememberMe: true,
    },
  });

  // Form for Registration
  const {
    register: registerRegisterField,
    handleSubmit: handleRegisterSubmit,
    formState: { errors: registerErrors, isSubmitting: isRegisterSubmitting },
    reset: resetRegisterForm,
    getValues: getRegisterValues,
  } = useForm<RegisterFormData>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      fullName: '',
      email: '',
      password: '',
      confirmPassword: '',
      rememberMe: true,
    },
  });

  const isSubmitting = isLoginSubmitting || isRegisterSubmitting;

  // Track slow responses to alert user of Render cold starts gracefully with active seconds counter
  useEffect(() => {
    if (isSubmitting) {
      setElapsedSeconds(0);
      slowTimerRef.current = setTimeout(() => {
        setIsSlowResponse(true);
      }, 3500);
      intervalRef.current = setInterval(() => {
        setElapsedSeconds((prev) => prev + 1);
      }, 1000);
    } else {
      if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
      if (intervalRef.current) clearInterval(intervalRef.current);
      setIsSlowResponse(false);
      setElapsedSeconds(0);
    }
    return () => {
      if (slowTimerRef.current) clearTimeout(slowTimerRef.current);
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, [isSubmitting]);

  const formatAuthError = (err: unknown, defaultMsg: string): string => {
    const extracted = extractApiError(err, defaultMsg);
    setServerErrorCode(extracted.code || null);
    return extracted.message;
  };

  const onLoginSubmit = async (data: LoginFormData) => {
    setServerError(null);
    try {
      await login({
        email: data.email,
        password: data.password,
        rememberMe: data.rememberMe !== false,
      });
      navigate(from, { replace: true });
    } catch (err: unknown) {
      setServerError(formatAuthError(err, 'Authentication failed. Please check your credentials and try again.'));
    }
  };

  const onRegisterSubmit = async (data: RegisterFormData) => {
    setServerError(null);
    try {
      await registerUser({
        email: data.email,
        password: data.password,
        fullName: data.fullName,
        rememberMe: data.rememberMe !== false,
      });
      navigate(from, { replace: true });
    } catch (err: unknown) {
      setServerError(formatAuthError(err, 'Registration failed. Please check your details and try again.'));
    }
  };

  return (
    <div className="min-h-screen w-full flex flex-col justify-center bg-[#F8F4EE] text-[#39322D] relative font-sans overflow-x-hidden selection:bg-[#EADDE0] selection:text-[#39322D]">
      {/* Warm organic pastel washes */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0">
        <div className="absolute -top-[100px] -left-[100px] w-[760px] h-[480px] rounded-full bg-[radial-gradient(circle,rgba(234,221,224,0.65)_0%,transparent_70%)]" />
        <div className="absolute top-[20%] right-[-150px] w-[680px] h-[540px] rounded-full bg-[radial-gradient(circle,rgba(220,227,216,0.55)_0%,transparent_70%)]" />
        <div className="absolute -bottom-[180px] left-[25%] w-[820px] h-[520px] rounded-full bg-[radial-gradient(circle,rgba(241,232,221,0.75)_0%,transparent_70%)]" />
      </div>

      <div className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10 my-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          {/* LEFT EDITORIAL PANEL */}
          <div className="hidden lg:flex lg:col-span-6 flex-col justify-between space-y-6 select-none pr-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="h-11 w-11 rounded-2xl bg-[#39322D] text-[#F8F4EE] flex items-center justify-center shadow-sm border border-[#E8DED3]">
                  <ShieldCheck className="h-6 w-6" />
                </div>
                <div>
                  <h1 className="text-2xl font-semibold tracking-tight text-[#39322D] font-editorial">TrustSphere</h1>
                  <p className="text-xs text-[#82776E] font-medium tracking-wide">Shop Smarter • Verify Every Signal</p>
                </div>
              </div>
              <span className="text-[11px] font-mono px-3 py-1 rounded-full bg-[#FFFCF8] border border-[#E8DED3] text-[#51463E] font-medium shadow-2xs">
                Shopping Intelligence
              </span>
            </div>

            <div className="space-y-3 pt-1">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EADDE0]/75 border border-[#DDD0D3] text-xs font-semibold text-[#51463E]">
                <Sparkles className="w-3.5 h-3.5 text-[#7A5448]" />
                <span>Editorial Consumer Intelligence</span>
              </div>
              <h2 className="text-4xl font-semibold tracking-tight text-[#39322D] leading-[1.1] font-editorial">
                Spot suspicious deals before you pay.
              </h2>
              <p className="text-sm text-[#51463E] leading-relaxed font-normal max-w-lg">
                Deep multimodal inspection analyzing pricing corridors, verified customer sentiment, seller provenance, CLIP visual alignment, and statutory packaging evidence across Indian marketplaces.
              </p>
            </div>

            <div className="w-full">
              <MarketplaceNetworkVisual />
            </div>

            <div className="flex items-center justify-between text-xs text-[#82776E] border-t border-[#E8DCD0] pt-4 font-mono">
              <span className="text-[11px] font-medium text-[#51463E]">Evidence-First Transparency</span>
              <span className="text-[11px] text-[#35543E] bg-[#DCE3D8] px-2.5 py-0.5 rounded-full border border-[#C1D0BC] flex items-center gap-1.5 font-semibold">
                <span className="w-2 h-2 rounded-full bg-[#5B7D65]" />
                Local Stack Active
              </span>
            </div>
          </div>

          {/* RIGHT AUTHENTICATION CARD */}
          <div className="lg:col-span-6 w-full max-w-md mx-auto">
            <div className="lg:hidden flex items-center gap-3 mb-6">
              <div className="h-10 w-10 rounded-2xl bg-[#39322D] text-[#F8F4EE] flex items-center justify-center shadow-sm border border-[#E8DED3]">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-xl font-semibold text-[#39322D] font-editorial">TrustSphere</h2>
                <p className="text-xs text-[#82776E] font-medium">Shop Smarter • Verify Every Signal</p>
              </div>
            </div>

            <div className="bg-[#FFFCF8] border border-[#E8DED3] rounded-[22px] shadow-[0_12px_36px_rgba(57,50,45,0.06)] p-6 sm:p-8 space-y-5">
              {/* Segmented Mode Switcher */}
              <div className="grid grid-cols-2 p-1 bg-[#F1E8DD] rounded-xl border border-[#E8DCD0]" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  aria-label="Switch to sign in mode"
                  onClick={() => {
                    setMode('signin');
                    setServerError(null);
                    setServerErrorCode(null);
                    resetLoginForm();
                  }}
                  className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-[#39322D] text-[#FFFCF8] shadow-xs'
                      : 'text-[#82776E] hover:text-[#39322D]'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'register'}
                  aria-label="Switch to registration mode"
                  onClick={() => {
                    setMode('register');
                    setServerError(null);
                    setServerErrorCode(null);
                    resetRegisterForm();
                  }}
                  className={`py-2 text-xs font-semibold rounded-lg transition-all cursor-pointer ${
                    mode === 'register'
                      ? 'bg-[#39322D] text-[#FFFCF8] shadow-xs'
                      : 'text-[#82776E] hover:text-[#39322D]'
                  }`}
                >
                  Create Account
                </button>
              </div>

              <div className="space-y-1">
                <h2 className="text-2xl font-semibold tracking-tight text-[#39322D] font-editorial">
                  {mode === 'signin' ? 'Sign In' : 'Create an Account'}
                </h2>
                <p className="text-xs text-[#82776E]">
                  {mode === 'signin'
                    ? 'Enter your credentials to access your saved investigations & advisor.'
                    : 'Join TrustSphere to evaluate marketplace listings with verified evidence.'}
                </p>
              </div>

              {serverError && (
                <div className="p-3.5 rounded-xl bg-[#F4DFDB] border border-[#E0BFB8] text-[#8E3D31] text-xs flex items-start gap-2.5 animate-fadeIn">
                  <AlertCircle className="w-4 h-4 text-[#B65D4F] shrink-0 mt-0.5" />
                  <div className="space-y-1 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="font-semibold">{mode === 'signin' ? 'Sign In Error' : 'Registration Error'}</p>
                      {serverErrorCode && (
                        <span className="font-mono text-[10px] tracking-wider uppercase bg-[#EAD0CA] text-[#8E3D31] px-1.5 py-0.5 rounded font-semibold select-all">
                          {serverErrorCode}
                        </span>
                      )}
                    </div>
                    <p className="leading-relaxed">{serverError}</p>
                    {mode === 'register' && (serverError.includes('already exists') || serverErrorCode === 'EMAIL_ALREADY_EXISTS') && (
                      <button
                        type="button"
                        onClick={() => {
                          const typedEmail = getRegisterValues('email');
                          setMode('signin');
                          setServerError(null);
                          setServerErrorCode(null);
                          if (typedEmail) {
                            setLoginValue('email', typedEmail);
                          }
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#8E3D31] underline hover:text-[#6B2B21] cursor-pointer"
                      >
                        Switch to Sign In Tab →
                      </button>
                    )}
                    {(serverError.includes('initializing') || serverError.includes('retry') || serverError.includes('moment') || serverError.includes('timed out') || serverError.includes('cold sleep') || serverError.includes('waking up') || serverErrorCode === 'TIMEOUT' || serverErrorCode === 'GATEWAY_TIMEOUT') && (
                      <button
                        type="button"
                        onClick={() => {
                          setServerError(null);
                          setServerErrorCode(null);
                          if (mode === 'signin') {
                            handleLoginSubmit(onLoginSubmit)();
                          } else {
                            handleRegisterSubmit(onRegisterSubmit)();
                          }
                        }}
                        className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-[#8E3D31] underline hover:text-[#6B2B21] cursor-pointer"
                      >
                        <RefreshCw className="w-3 h-3" />
                        Retry Submission Now
                      </button>
                    )}
                  </div>
                </div>
              )}

              {isSlowResponse && isSubmitting && (
                <div className="p-3 rounded-xl bg-[#F5E9D3] border border-[#E5CFA8] text-[#7F531D] text-xs flex items-center gap-2.5 animate-pulse">
                  <RefreshCw className="w-4 h-4 text-[#B88641] shrink-0 animate-spin" />
                  <span className="leading-snug">
                    Connecting to TrustSphere backend ({elapsedSeconds}s elapsed)... Your request is processing.
                  </span>
                </div>
              )}

              {mode === 'signin' ? (
                <form onSubmit={handleLoginSubmit(onLoginSubmit)} className="space-y-4" noValidate>
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#39322D]">Email Address</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#82776E]">
                        <Mail className="h-4 w-4" />
                      </div>
                      <input
                        type="email"
                        autoComplete="email"
                        placeholder="name@organization.com"
                        {...registerLoginField('email')}
                        className={`w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#FFFCF8] border text-xs text-[#39322D] placeholder:text-[#82776E]/70 transition-all focus:outline-none focus:ring-2 focus:ring-[#B8A99A]/35 ${
                          loginErrors.email ? 'border-[#B65D4F] focus:border-[#8E3D31]' : 'border-[#E8DED3] focus:border-[#7A5448]'
                        }`}
                      />
                    </div>
                    {loginErrors.email && (
                      <p className="text-[11px] text-[#8E3D31] font-medium">{loginErrors.email.message}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-[#39322D]">Password</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#82776E]">
                        <Lock className="h-4 w-4" />
                      </div>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        placeholder="••••••••••••"
                        {...registerLoginField('password')}
                        className={`w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#FFFCF8] border text-xs text-[#39322D] placeholder:text-[#82776E]/70 transition-all focus:outline-none focus:ring-2 focus:ring-[#B8A99A]/35 ${
                          loginErrors.password ? 'border-[#B65D4F] focus:border-[#8E3D31]' : 'border-[#E8DED3] focus:border-[#7A5448]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#82776E] hover:text-[#39322D] focus:outline-none cursor-pointer"
                        tabIndex={-1}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {loginErrors.password && (
                      <p className="text-[11px] text-[#8E3D31] font-medium">{loginErrors.password.message}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        {...registerLoginField('rememberMe')}
                        className="rounded border-[#B8A99A] text-[#7A5448] focus:ring-[#B8A99A]/30"
                      />
                      <span className="text-[#51463E] text-[11px] font-medium">Remember session (30 days)</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full mt-2 py-2.5 px-4 rounded-xl bg-[#39322D] hover:bg-[#51463E] text-[#FFFCF8] text-xs font-semibold shadow-xs transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer active:scale-[0.99]"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-[#EADDE0]" />
                        <span>Signing in...</span>
                      </>
                    ) : (
                      <>
                        <span>Sign In</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#EADDE0]" />
                      </>
                    )}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleRegisterSubmit(onRegisterSubmit)} className="space-y-3.5" noValidate>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#39322D]">Full Name</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#82776E]">
                        <UserIcon className="h-4 w-4" />
                      </div>
                      <input
                        type="text"
                        autoComplete="name"
                        placeholder="Shruti Joshi"
                        {...registerRegisterField('fullName')}
                        className={`w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#FFFCF8] border text-xs text-[#39322D] placeholder:text-[#82776E]/70 transition-all focus:outline-none focus:ring-2 focus:ring-[#B8A99A]/35 ${
                          registerErrors.fullName ? 'border-[#B65D4F] focus:border-[#8E3D31]' : 'border-[#E8DED3] focus:border-[#7A5448]'
                        }`}
                      />
                    </div>
                    {registerErrors.fullName && (
                      <p className="text-[11px] text-[#8E3D31] font-medium">{registerErrors.fullName.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#39322D]">Email Address</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#82776E]">
                        <Mail className="h-4 w-4" />
                      </div>
                      <input
                        type="email"
                        autoComplete="email"
                        placeholder="name@organization.com"
                        {...registerRegisterField('email')}
                        className={`w-full pl-10 pr-3.5 py-2.5 rounded-xl bg-[#FFFCF8] border text-xs text-[#39322D] placeholder:text-[#82776E]/70 transition-all focus:outline-none focus:ring-2 focus:ring-[#B8A99A]/35 ${
                          registerErrors.email ? 'border-[#B65D4F] focus:border-[#8E3D31]' : 'border-[#E8DED3] focus:border-[#7A5448]'
                        }`}
                      />
                    </div>
                    {registerErrors.email && (
                      <p className="text-[11px] text-[#8E3D31] font-medium">{registerErrors.email.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#39322D]">Password (min 8 chars)</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#82776E]">
                        <Lock className="h-4 w-4" />
                      </div>
                      <input
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="••••••••••••"
                        {...registerRegisterField('password')}
                        className={`w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#FFFCF8] border text-xs text-[#39322D] placeholder:text-[#82776E]/70 transition-all focus:outline-none focus:ring-2 focus:ring-[#B8A99A]/35 ${
                          registerErrors.password ? 'border-[#B65D4F] focus:border-[#8E3D31]' : 'border-[#E8DED3] focus:border-[#7A5448]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#82776E] hover:text-[#39322D] focus:outline-none cursor-pointer"
                        tabIndex={-1}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                      >
                        {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {registerErrors.password && (
                      <p className="text-[11px] text-[#8E3D31] font-medium">{registerErrors.password.message}</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-[#39322D]">Confirm Password</label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#82776E]">
                        <Lock className="h-4 w-4" />
                      </div>
                      <input
                        type={showConfirmPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        placeholder="••••••••••••"
                        {...registerRegisterField('confirmPassword')}
                        className={`w-full pl-10 pr-10 py-2.5 rounded-xl bg-[#FFFCF8] border text-xs text-[#39322D] placeholder:text-[#82776E]/70 transition-all focus:outline-none focus:ring-2 focus:ring-[#B8A99A]/35 ${
                          registerErrors.confirmPassword ? 'border-[#B65D4F] focus:border-[#8E3D31]' : 'border-[#E8DED3] focus:border-[#7A5448]'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#82776E] hover:text-[#39322D] focus:outline-none cursor-pointer"
                        tabIndex={-1}
                        aria-label={showConfirmPassword ? 'Hide password' : 'Show password'}
                      >
                        {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                      </button>
                    </div>
                    {registerErrors.confirmPassword && (
                      <p className="text-[11px] text-[#8E3D31] font-medium">{registerErrors.confirmPassword.message}</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <label className="flex items-center gap-2 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        {...registerRegisterField('rememberMe')}
                        className="rounded border-[#B8A99A] text-[#7A5448] focus:ring-[#B8A99A]/30"
                      />
                      <span className="text-[#51463E] text-[11px] font-medium">Keep me signed in</span>
                    </label>
                  </div>

                  <button
                    type="submit"
                    disabled={isSubmitting}
                    className="w-full mt-2 py-2.5 px-4 rounded-xl bg-[#39322D] hover:bg-[#51463E] text-[#FFFCF8] text-xs font-semibold shadow-xs transition-all flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer active:scale-[0.99]"
                  >
                    {isSubmitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin text-[#EADDE0]" />
                        <span>Creating account...</span>
                      </>
                    ) : (
                      <>
                        <span>Create Account &amp; Get Started</span>
                        <ArrowRight className="w-3.5 h-3.5 text-[#EADDE0]" />
                      </>
                    )}
                  </button>
                </form>
              )}

              <div className="pt-3 border-t border-[#E8DCD0] text-[11px] text-[#82776E] leading-relaxed flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-[#5B7D65] shrink-0 mt-0.5" />
                <span>
                  <strong className="text-[#51463E]">Independent Shopping Intelligence</strong>: TrustSphere evaluates listings from primary evidence with Argon2id session authentication.
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
