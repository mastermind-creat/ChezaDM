import React, { useState, useEffect } from 'react';
import { useNavigation } from '@react-navigation/native';
import { useAuth } from '../context/AppContext';
import { Button, Input, Label, Form, ErrorBanner, Loader2, KeyRound, ArrowRight, ArrowLeft, Eye, EyeOff, Lock, User, Text, PWAInstallButton } from '@components/ui';

interface AuthScreenProps {
  defaultAuthMode?: 'signin' | 'register' | 'guest';
}

export const AuthScreen = ({ defaultAuthMode = 'signin' }: AuthScreenProps) => {
  const [authMode, setAuthMode] = useState<'signin' | 'register' | 'guest'>(defaultAuthMode);
  const [showSignInPassword, setShowSignInPassword] = useState(false);
  const [regName, setRegName] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [signInPassword, setSignInPassword] = useState('');
  const [guestName, setGuestName] = useState('');
  const { signIn, register, signInWithGoogle, switchMode, signOut } = useAuth();
  const navigation = useNavigation();

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName || !regUsername || !regEmail || !signInPassword) return;
    await register({ name: regName, username: regUsername, email: regEmail, password: signInPassword });
    setAuthMode('signin');
  };

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!signInPassword || !regEmail) return;
    await signIn({ email: regEmail, password: signInPassword });
    navigation.replace('/tabs');
  };

  return (
    <div className="min-h-screen bg-background p-4 md:p-8">
      <div className="max-w-md mx-auto">
        <h2 className="text-2xl font-bold mb-4">ChezaChat</h2>

        {/* SIGN IN FORM */}
        {authMode === 'signin' && (
          <Form onSubmit={handleSignInSubmit} className="space-y-4">
            <Label htmlFor="signin-email">Email</Label>
            <Input
              id="signin-email"
              type="email"
              autoComplete="email"
              placeholder="Enter your email"
              value={regEmail}
              onChange={(e) => setRegEmail(e.target.value)}
              required
            />
            <Label htmlFor="signin-password">Password</Label>
            <div className="relative">
              <Lock className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <Input
                id="signin-password"
                type={showSignInPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={signInPassword}
                onChange={(e) => setSignInPassword(e.target.value)}
                required
                className="pl-10 pr-12"
              />
              <button
                type="button"
                onClick={() => setShowSignInPassword((prev) => !prev)}
                aria-label={showSignInPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-muted"
              >
                {showSignInPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <Button type="submit" fullWidth>
              <span>Sign In</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <div className="mt-3 text-center">
              <span className="text-sm muted">Or continue with</span>
              <Button size="sm" fullWidth variant="outline">
                <span>Google</span>
              </Button>
            </div>
            <div className="mt-4 text-sm">
              <a href="#" onClick={() => setAuthMode('register')}>Create account</a>
              <span className="ml-1">/</span>
              <a href="#" onClick={() => setAuthMode('guest')}>Guest session</a>
            </div>
          </Form>
        )}

        {/* REGISTRATION FORM */}
        {authMode === 'register' && (
          <Form onSubmit={handleRegisterSubmit} className="space-y-4">
            <h2 className="text-lg font-bold tracking-tight">Create your account</h2>
            <p className="text-xs mt-0.5 muted">
              Just the essentials to get started. Add bio, photo, and extras later in Settings.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <Label htmlFor="reg-name">Name</Label>
                <Input
                  id="reg-name"
                  type="text"
                  autoComplete="name"
                  placeholder="Wanjiku Mwangi"
                  value={regName}
                  onChange={(e) => setRegName(e.target.value)}
                  required
                  className="pl-9 pr-3"
                />
              </div>
              <div>
                <Label htmlFor="reg-username">User</Label>
                <Input
                  id="reg-username"
                  type="text"
                  autoComplete="username"
                  placeholder="Wanjiku"
                  value={regUsername}
                  onChange={(e) => setRegUsername(e.target.value)}
                  required
                  className="pl-9 pr-3"
                />
              </div>
            </div>
            <div>
              <Label htmlFor="reg-email">Email</Label>
              <Input
                id="reg-email"
                type="email"
                autoComplete="email"
                placeholder="example@email.com"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                required
                className="pl-9 pr-3"
              />
            </div>
            <div>
              <Label htmlFor="reg-password">Password</Label>
              <div className="relative">
                <Lock className="w-4 h-4 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <Input
                  id="reg-password"
                  type={showSignInPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Enter a password"
                  value={signInPassword}
                  onChange={(e) => setSignInPassword(e.target.value)}
                  required
                  className="pl-10 pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowSignInPassword((prev) => !prev)}
                  aria-label={showSignInPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center rounded-lg text-muted"
                >
                  {showSignInPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>
            <Button type="submit" fullWidth>
              <span>Create Account</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <div className="mt-3 text-sm">
              <a href="#" onClick={() => setAuthMode('signin')}>Already have an account?</a>
            </div>
          </Form>
        )}

        {/* GUEST SESSION */}
        {authMode === 'guest' && (
          <Form onSubmit={(e: React.FormEvent) => e.preventDefault()} className="space-y-4">
            <h2 className="text-lg font-bold tracking-tight">Quick guest entry</h2>
            <p className="text-xs mt-0.5 muted">
              Jump right in with a temporary nickname. You can register permanently anytime in Settings.
            </p>
            <div>
              <Label htmlFor="guest-nickname">Display nickname</Label>
              <Input
                id="guest-nickname"
                type="text"
                required
                maxLength={40}
                placeholder="Enter a nickname"
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                className="px-4"
              />
            </div>
            <Button type="submit" fullWidth>
              <span>Start Guest Session</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <div className="mt-3 text-sm">
              <a href="#" onClick={() => setAuthMode('signin')}>Already have an account?</a>
            </div>
          </Form>
        )}
      </div>
      <div className="mt-4 flex justify-center">
        <PWAInstallButton variant="compact" />
      </div>
    </div>
  );
};
