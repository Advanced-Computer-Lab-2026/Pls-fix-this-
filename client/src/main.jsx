// Kumo's layers have to be declared before any other stylesheet loads
import './styles/kumo.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Link } from 'react-router-dom';
import { LinkProvider, Toasty } from '@cloudflare/kumo';
import { SessionProvider } from './session/SessionContext.jsx';
import { ToastProvider } from './components/ui';
import App from './App.jsx';
import './styles/tokens.css';
import './styles/base.css';

// Kumo <Link href> navigates through React Router instead of reloading the page
function RouterLink({ href, ...rest }) {
  return <Link to={href ?? ''} {...rest} />;
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <BrowserRouter>
      <LinkProvider component={RouterLink}>
        <Toasty container={document.getElementById('kumo-portal')}>
          <ToastProvider>
            <SessionProvider>
              <App />
            </SessionProvider>
          </ToastProvider>
        </Toasty>
      </LinkProvider>
    </BrowserRouter>
  </StrictMode>
);
