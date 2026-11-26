import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { useBoardStore } from './core';
import './styles/base.css';
import './app/app.css';

// Development-only inspection hook for Playwright tests. Not present in production builds.
if (import.meta.env.DEV) {
  (window as unknown as { __pinboardStore?: typeof useBoardStore }).__pinboardStore = useBoardStore;
}

const container = document.getElementById('root');
if (!container) throw new Error('Missing #root element');

createRoot(container).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
