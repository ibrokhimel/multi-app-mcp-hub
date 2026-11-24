import { useEffect, useState } from 'react';
import { Toasts } from './components/Toasts';
import { HubContext, useHubStore } from './store/useHub';
import { Dashboard } from './views/Dashboard';
import { Island } from './views/Island';

const isIsland = () => window.location.hash.replace('#', '').startsWith('island');

export function App() {
  const store = useHubStore();
  const [island, setIsland] = useState(isIsland);

  useEffect(() => {
    const onHash = () => setIsland(isIsland());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.view = island ? 'island' : 'dashboard';
  }, [island]);

  return (
    <HubContext.Provider value={store}>
      {island ? <Island /> : <Dashboard />}
      {!island && <Toasts />}
    </HubContext.Provider>
  );
}
