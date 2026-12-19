import React, { ReactNode, Suspense, useEffect, useState } from 'react';
import { AlertTriangle, Loader2, MessageSquare, Phone, PhoneOff, RotateCcw, Video, Volume2, VolumeX } from 'lucide-react';
import { LayoutGroup, MotionConfig } from 'framer-motion';
import { Layout } from './components/Layout';
import { Home } from './components/Home';
import { ChatRoom } from './components/ChatRoom';
import { ToastContainer } from './components/ToastContainer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AppUpdateBanner } from './components/AppUpdateBanner';
import { AndroidAppUpdateBanner } from './components/AndroidAppUpdateBanner';
import { ChangelogModal } from './components/ChangelogModal';
import { WelcomeOverlay } from './components/WelcomeOverlay';
import { CallModal } from './components/CallModal';
import { AppProvider, useApp } from './context/AppContext';
import { NotificationProvider, useNotifications } from './context/NotificationContext';
import { THEMES } from './constants';
import { getDefaultAvatarUrl } from './utils/avatar';
import { startIncomingRingtone } from './utils/soundEffects';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = {
      hasError: false,
      error: null,
    };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  render() {
    const { hasError, error } = this.state;
    const { children } = this.props;

    if (hasError) {
      return (
        <div className="flex flex-col items-center justify-center h-screen p-6 bg-slate-50 text-slate-900 dark:bg-[#0B111E] dark:text-slate-100 text-center">
          <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-400 flex items-center justify-center mb-4">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 mb-4 max-w-sm">
            An unexpected error interrupted the session.
          </p>
          <pre className="bg-slate-100 border border-slate-200 dark:bg-[#131C2E] dark:border-slate-800 dark:text-slate-300 p-3 rounded-xl text-xs overflow-auto max-w-md text-left mb-6 text-slate-700">
            {error?.message}
          </pre>
          <button
            onClick={() => {
              localStorage.clear();
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[var(--cheza-accent,#007BFF)] text-white rounded-xl font-semibold shadow-sm hover:brightness-110 transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Reset App</span>
          </button>
        </div>
      );
    }
    return children;
  }
}

const LazyAdminApp = React.lazy(() => import('./components/admin/AdminApp'));

const DesktopEmptyWorkspace: React.FC = () => {
  const { theme } = useApp();
  const t = THEMES[theme];
  return (
    <div className={`hidden lg:flex flex-1 flex-col items-center justify-center p-12 text-center relative overflow-hidden ${t.bg}`}>
      <div
        aria-hidden="true"
        className="w-80 h-80 rounded-full blur-3xl opacity-20 pointer-events-none absolute"
        style={{ background: 'radial-gradient(circle, var(--cheza-accent, #007BFF), transparent 70%)' }}
      />
      <div className={`relative w-16 h-16 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-center mb-5 shadow-sm`}>
        <MessageSquare className="w-7 h-7" style={{ color: 'var(--cheza-accent, #007BFF)' }} />
      </div>
      <h2 className={`relative text-xl font-bold mb-2 tracking-tight ${t.text}`}>Select or start a conversation</h2>
      <p className={`relative text-sm max-w-sm leading-relaxed ${t.muted}`}>
        Create a private or group room, tap a friend row to send a message or tip, or join an active live room.
      </p>
    </div>
  );
};

const AppContent = () => {
  const { currentUser, currentRoom } = useApp();
  const [pathname, setPathname] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/'
  );
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(min-width: 1024px)').matches : false
  );

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const syncPath = () => setPathname(window.location.pathname || '/');
    window.addEventListener('popstate', syncPath);
    window.addEventListener('cheza-navigate', syncPath);
    return () => {
      window.removeEventListener('popstate', syncPath);
      window.removeEventListener('cheza-navigate', syncPath);
    };
  }, []);

  const navigateTo = (target: string) => {
    if (typeof window === 'undefined') return;
    if (window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    setPathname(target);
  };

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const isAdminPath = pathname === '/admin' || pathname.startsWith('/admin/');
  const hasAdminRole = Boolean(currentUser?.role && currentUser.role !== 'user');

  useEffect(() => {
    if (currentUser && !hasAdminRole && isAdminPath) {
      navigateTo('/');
    }
  }, [currentUser, hasAdminRole, isAdminPath]);

  if (!currentUser) {
    return (
      <Layout>
        <Home />
      </Layout>
    );
  }

  if (isAdminPath && hasAdminRole) {
    return (
      <Suspense
        fallback={
          <div className="h-screen w-screen flex items-center justify-center bg-[#080D18] text-slate-300 gap-2.5 text-sm">
            <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
            <span>Loading admin console…</span>
          </div>
        }
      >
        <LazyAdminApp onExitAdmin={() => navigateTo('/')} />
      </Suspense>
    );
  }

  return (
    <LayoutGroup>
      <Layout>
        <div className="flex h-full min-h-0 w-full min-w-0 overflow-hidden">
          {isDesktop ? (
            <>
              <div className="flex w-auto shrink-0 h-full min-h-0 flex-col lg:border-r border-slate-200 dark:border-slate-800">
                <Home />
              </div>
              <div className="flex flex-1 h-full min-h-0 min-w-0">
                {currentRoom ? <ChatRoom /> : <DesktopEmptyWorkspace />}
              </div>
            </>
          ) : (
            <div className="flex flex-1 h-full min-h-0 min-w-0">
              {currentRoom ? <ChatRoom /> : <Home />}
            </div>
          )}
        </div>
      </Layout>
    </LayoutGroup>
  );
};

const IncomingCallBanner: React.FC = () => {
  const { incomingCall, acceptIncomingCall, declineIncomingCall } = useApp();
  const { prefs } = useNotifications();
  const [ringSilenced, setRingSilenced] = useState(false);

  useEffect(() => {
    setRingSilenced(false);
  }, [incomingCall?.callId]);

  useEffect(() => {
    if (!incomingCall || !prefs.soundEnabled || prefs.quietHoursEnabled || ringSilenced) return;
    const stop = startIncomingRingtone();
    return () => stop();
  }, [incomingCall?.callId, prefs.soundEnabled, prefs.quietHoursEnabled, ringSilenced]);

  if (!incomingCall) return null;

  const callerTitle = incomingCall.caller.username
    ? `@${incomingCall.caller.username}`
    : incomingCall.caller.name;

  return (
    <div
      role="alertdialog"
      aria-label="Incoming call"
      className="fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-[265] w-[calc(100%-1.5rem)] max-w-md bg-slate-950/95 backdrop-blur-xl text-white border border-white/15 rounded-3xl p-4 shadow-2xl animate-pop-in"
    >
      <div className="flex items-center gap-3.5">
        <div className="relative shrink-0">
          <span className="absolute -inset-1.5 rounded-2xl bg-emerald-500/35 animate-ping" />
          <img
            src={incomingCall.caller.avatarUrl || getDefaultAvatarUrl(incomingCall.caller.name)}
            width={52}
            height={52}
            alt={incomingCall.caller.name}
            className="relative w-[52px] h-[52px] rounded-2xl object-cover bg-slate-800 border border-white/20"
          />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-emerald-400">
            Incoming {incomingCall.kind === 'video' ? 'video' : 'voice'} call
          </p>
          <p className="text-base font-bold truncate mt-0.5">{callerTitle}</p>
          {!incomingCall.isDirect && (
            <p className="text-xs text-slate-400 truncate">{incomingCall.roomName}</p>
          )}
        </div>
        <button
          type="button"
          onClick={() => setRingSilenced((s) => !s)}
          aria-label={ringSilenced ? 'Unmute ringtone' : 'Silence ringtone'}
          title={ringSilenced ? 'Unmute ringtone' : 'Silence ringtone'}
          className="w-9 h-9 rounded-xl bg-white/10 hover:bg-white/20 flex items-center justify-center shrink-0 text-slate-300"
        >
          {ringSilenced ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={declineIncomingCall}
          aria-label="Decline call"
          className="min-h-[44px] rounded-2xl bg-rose-600 hover:bg-rose-700 font-semibold text-xs flex items-center justify-center gap-2 transition-colors"
        >
          <PhoneOff className="w-4 h-4" />
          <span>Decline</span>
        </button>
        <button
          type="button"
          onClick={() => acceptIncomingCall().catch(() => {})}
          aria-label="Accept call"
          className="min-h-[44px] rounded-2xl bg-emerald-600 hover:bg-emerald-700 font-semibold text-xs flex items-center justify-center gap-2 transition-colors shadow-lg shadow-emerald-600/25"
        >
          {incomingCall.kind === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
          <span>Accept</span>
        </button>
      </div>
    </div>
  );
};

const App = () => {
  return (
    <ErrorBoundary>
      <MotionConfig reducedMotion="user">
        <NotificationProvider>
          <AppProvider>
            <AppContent />
            <AppUpdateBanner />
            <AndroidAppUpdateBanner />
            <ChangelogModal />
            <WelcomeOverlay />
            <IncomingCallBanner />
            <CallModal />
            <ToastContainer />
            <OfflineIndicator />
          </AppProvider>
        </NotificationProvider>
      </MotionConfig>
    </ErrorBoundary>
  );
};

export default App;
