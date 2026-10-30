import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { SessionProvider } from './session/SessionContext.jsx';
import { ToastProvider } from './components/ui';
import App from './App.jsx';
import './styles/tokens.css';
import './styles/base.css';

// iOS Safari only applies :active when the page listens for touches. With this, every button
// gives way the moment it is pressed, not when the finger lifts.
document.addEventListener('touchstart', () => {}, { passive: true });

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <App />
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>
);
