import React, { Suspense, lazy } from 'react';
import ReactDOM from 'react-dom/client';
import './index.css';
import App from './App';
import { initAppUpdater } from './utils/appUpdater';

const MobileCallPage = lazy(() => import('./components/MobileCallPage'));

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Could not find root element to mount to');
}

const isMobileCallRoute =
  typeof window !== 'undefined' &&
  window.location.pathname.replace(/\/+$/, '') === '/mobile-call';

if (!isMobileCallRoute) {
  initAppUpdater();
}

const root = ReactDOM.createRoot(rootElement);
root.render(
  <React.StrictMode>
    {isMobileCallRoute ? (
      <Suspense fallback={<div className="h-screen w-screen bg-slate-950" />}>
        <MobileCallPage />
      </Suspense>
    ) : (
      <App />
    )}
  </React.StrictMode>
);
