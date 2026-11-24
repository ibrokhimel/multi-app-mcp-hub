import { useState } from 'react';
import { ActivityPanel, type ActionFocus } from '../components/ActivityPanel';
import { Chat } from '../components/Chat';
import { Header } from '../components/Header';
import { Sidebar } from '../components/Sidebar';
import { ToolsPanel } from '../components/ToolsPanel';
import { useHub } from '../store/useHub';

type Tab = 'activity' | 'tools';

export function Dashboard() {
  const { startupError, actions } = useHub();
  const [tab, setTab] = useState<Tab>('activity');
  const [focus, setFocus] = useState<ActionFocus>();

  const focusAction = (id: string) => {
    setTab('activity');
    setFocus((f) => ({ id, n: (f?.n ?? 0) + 1 }));
  };

  return (
    <div className="dashboard">
      {startupError && (
        <div className="banner banner-error" role="alert">
          <strong>Startup problem:</strong> {startupError}
        </div>
      )}
      <Header />
      <div className="layout">
        <Sidebar />
        <Chat onFocusAction={focusAction} />
        <aside className="panel right" aria-label="Activity and tools">
          <div className="tabs" role="tablist">
            <button role="tab" id="tab-activity" aria-selected={tab === 'activity'} aria-controls="pane-activity" className={`tab${tab === 'activity' ? ' tab-active' : ''}`} onClick={() => setTab('activity')}>
              Activity <span className="badge">{actions.length}</span>
            </button>
            <button role="tab" id="tab-tools" aria-selected={tab === 'tools'} aria-controls="pane-tools" className={`tab${tab === 'tools' ? ' tab-active' : ''}`} onClick={() => setTab('tools')}>
              Tools
            </button>
          </div>
          <div role="tabpanel" id={`pane-${tab}`} aria-labelledby={`tab-${tab}`} className="tabpanel">
            {tab === 'activity' ? <ActivityPanel focus={focus} /> : <ToolsPanel />}
          </div>
        </aside>
      </div>
    </div>
  );
}
