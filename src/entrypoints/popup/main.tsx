import React from 'react';
import ReactDOM from 'react-dom/client';
import '@/assets/theme.css';
import { Popup } from '@/components/popup/Popup';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <Popup />
  </React.StrictMode>,
);
