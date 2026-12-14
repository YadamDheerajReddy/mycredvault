import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App.tsx';
import { startTheme } from './lib/theme.ts';
import { installTrustedTypes } from './lib/trusted-types.ts';
import './index.css';

installTrustedTypes();
await startTheme();

const root = document.getElementById('root');
if (!root) throw new Error('Missing #root');

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
