import React, { ReactNode } from 'react';
import { AlertTriangle, MessageSquare, RotateCcw } from 'lucide-react';
import { Layout } from './components/Layout';
import { Home } from './components/Home';
import { ChatRoom } from './components/ChatRoom';
import { ToastContainer } from './components/ToastContainer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AppProvider, useApp } from './context/AppContext';
import { NotificationProvider } from './context/NotificationContext';
import { THEMES } from './constants';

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

const App = () => {
  return (
    <ErrorBoundary>
      <NotificationProvider>
        <AppProvider>
          <AppContent />
          <ToastContainer />
          <OfflineIndicator />
        </AppProvider>
      </NotificationProvider>
    </ErrorBoundary>
  );
};

export default App;
