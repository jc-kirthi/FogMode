import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles/theme.css';
import { App } from './App';
import { CognitoAuthGate } from './components/CognitoAuthGate';
import { configureCognito, getCognitoPublicConfig } from './lib/awsAuth';

if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => undefined);
  });
}

const cognitoConfig = getCognitoPublicConfig();
if (cognitoConfig) configureCognito(cognitoConfig);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {cognitoConfig ? (
      <CognitoAuthGate>
        <App />
      </CognitoAuthGate>
    ) : (
      <App />
    )}
  </StrictMode>
);
