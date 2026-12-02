import React, { ReactNode } from 'react';
import { AlertTriangle, MessageSquare, Phone, PhoneOff, RotateCcw, Video } from 'lucide-react';
import { MotionConfig } from 'framer-motion';
import { Layout } from './components/Layout';
import { Home } from './components/Home';
import { ChatRoom } from './components/ChatRoom';
import { ToastContainer } from './components/ToastContainer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { CallModal } from './components/CallModal';
import { AppProvider, useApp } from './context/AppContext';
import { NotificationProvider } from './context/NotificationContext';
import { THEMES } from './constants';
import { getDefaultAvatarUrl } from './utils/avatar';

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
        <div className="flex flex-col items-center justify-center h-screen p-6 bg-slate-50 text-slate-900 text-center">
          <div className="w-14 h-14 rounded-2xl bg-rose-100 text-rose-600 flex items-center justify-center mb-4">
            <AlertTriangle className="w-7 h-7" />
          </div>
          <h1 className="text-2xl font-bold mb-2">Something went wrong</h1>
          <p className="text-sm text-slate-600 mb-4 max-w-sm">
            An unexpected error interrupted the session.
          </p>
          <pre className="bg-slate-100 border border-slate-200 p-3 rounded-xl text-xs overflow-auto max-w-md text-left mb-6 text-slate-700">
            {error?.message}
          </pre>
          <button
            onClick={() => {
              localStorage.clear();
              window.location.reload();
            }}
            className="inline-flex items-center gap-2 px-6 py-3 bg-[#007BFF] text-white rounded-xl font-semibold shadow-sm hover:bg-blue-600 transition-colors"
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

const DesktopEmptyWorkspace: React.FC = () => {
  const { theme } = useApp();
  const t = THEMES[theme];
  return (
    <div className={`hidden lg:flex flex-1 flex-col items-center justify-center p-12 text-center ${t.bg}`}>
      <div className={`w-16 h-16 rounded-2xl ${t.surface} border ${t.border} flex items-center justify-center mb-5`}>
        <MessageSquare className="w-7 h-7 text-[#007BFF]" />
      </div>
      <h2 className={`text-xl font-bold mb-2 ${t.text}`}>Select or start a conversation</h2>
      <p className={`text-sm max-w-sm leading-relaxed ${t.muted}`}>
        Create a new private or group room from the sidebar, enter an invite code, or reopen one of your recent rooms.
      </p>
    </div>
  );
};

const AppContent = () => {
  const { currentUser, currentRoom } = useApp();

  if (!currentUser) {
    return (
      <Layout>
        <Home />
      </Layout>
    );
  }

  return (
    <Layout>
      <div className="flex h-full min-h-0 w-full min-w-0 overflow-hidden">
        {/* Sidebar on Desktop, Fullscreen on Mobile when no room active */}
        <div
          className={`${
            currentRoom ? 'hidden lg:flex' : 'flex'
          } w-full min-w-0 lg:w-[360px] xl:w-[400px] lg:shrink-0 h-full min-h-0 flex-col lg:border-r border-slate-200 dark:border-slate-800`}
        >
          <Home />
        </div>

        {/* Main Chat Workspace */}
        <div className={`${currentRoom ? 'flex' : 'hidden lg:flex'} flex-1 h-full min-h-0 min-w-0`}>
          {currentRoom ? <ChatRoom /> : <DesktopEmptyWorkspace />}
        </div>
      </div>
    </Layout>
  );
};

const IncomingCallBanner: React.FC = () => {
  const { incomingCall, acceptIncomingCall, declineIncomingCall } = useApp();
  if (!incomingCall) return null;

  return (
    <div
      role="alertdialog"
      aria-label="Incoming call"
      className="fixed top-4 left-1/2 -translate-x-1/2 z-[265] w-[calc(100%-2rem)] max-w-sm bg-slate-900/95 backdrop-blur-md text-white border border-slate-700 rounded-2xl p-3.5 shadow-2xl flex items-center gap-3 animate-pop-in"
    >
      <img
        src={incomingCall.caller.avatarUrl || getDefaultAvatarUrl(incomingCall.caller.name)}
        width={44}
        height={44}
        alt={incomingCall.caller.name}
        className="w-11 h-11 rounded-xl object-cover shrink-0 bg-slate-800"
      />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold truncate">{incomingCall.caller.name}</p>
        <p className="text-xs text-slate-300 truncate">
          Incoming {incomingCall.kind === 'video' ? 'video' : 'voice'} call · {incomingCall.roomName}
        </p>
      </div>
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={declineIncomingCall}
          aria-label="Decline call"
          className="w-10 h-10 rounded-xl bg-rose-600 hover:bg-rose-700 flex items-center justify-center transition-colors"
        >
          <PhoneOff className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => acceptIncomingCall().catch(() => {})}
          aria-label="Accept call"
          className="w-10 h-10 rounded-xl bg-emerald-600 hover:bg-emerald-700 flex items-center justify-center transition-colors"
        >
          {incomingCall.kind === 'video' ? <Video className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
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
