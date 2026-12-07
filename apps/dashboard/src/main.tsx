import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createApi } from './api/client';
import { createSession } from './api/session';
import { App } from './App';
import './styles.css';

const session = createSession(window.sessionStorage);
const api = createApi({ session });

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App api={api} session={session} />
  </StrictMode>,
);
