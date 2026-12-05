import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/assets/theme.css';
import { initTheme } from '@/lib/theme';

initTheme();
import { App } from '@/components/dashboard/App';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
