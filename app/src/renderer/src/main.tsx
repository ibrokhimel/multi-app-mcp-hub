import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';

function App() {
  return (
    <main style={{ fontFamily: 'system-ui', color: '#e6e8ee', background: '#0f1115', height: '100vh', padding: 24 }}>
      <h1>MCP Hub</h1>
      <p>Scaffold OK. Dashboard arrives in phase 4.</p>
    </main>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
