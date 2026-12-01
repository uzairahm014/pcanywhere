import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Landing from './Landing.jsx';
import './styles.css';
import './navigation.css';

const view = location.pathname === '/app' || location.pathname.startsWith('/app/') ? <App /> : <Landing />;
createRoot(document.getElementById('root')).render(<React.StrictMode>{view}</React.StrictMode>);

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/app/sw.js', { scope: '/app/' }).catch(() => {}));
}
