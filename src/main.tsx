import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from '@/app/App';
import { ToastProvider } from '@/ui/primitives';
import './index.css';

// Demande un stockage persistant : le navigateur ne doit pas effacer les
// données locales (modifications hors ligne) en cas de manque d'espace.
void navigator.storage?.persist?.();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <App />
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
