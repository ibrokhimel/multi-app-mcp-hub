import { useHub } from '../store/useHub';
import { ApprovalCard } from './ApprovalCard';
import { Composer } from './Composer';
import { Messages } from './Messages';
import { StatusBar } from './StatusBar';

const EXAMPLES = [
  'Which applications are connected and what can they do?',
  'List the files in the sandbox folder',
  'Find my most recently updated GitHub repository and write a report about it',
  'Read sample files in the sandbox and create a structured report',
];

function EmptyState() {
  const { busy, run } = useHub();
  return (
    <div className="empty">
      <h3>What should we do today?</h3>
      <p className="muted">
        The assistant can use every connected application on your behalf. You see each action and approve anything that changes data.
      </p>
      <div className="examples">
        {EXAMPLES.map((p) => (
          <button key={p} className="example" disabled={busy} onClick={() => void run(window.hub.send(p))}>
            {p}
          </button>
        ))}
      </div>
    </div>
  );
}

export function Chat({ onFocusAction }: { onFocusAction: (id: string) => void }) {
  const { busy, run, pendingApprovals } = useHub();
  const first = pendingApprovals[0];

  return (
    <main className="panel chat" aria-label="Assistant">
      <header className="panel-head">
        <h2 className="panel-title">Assistant</h2>
        <button className="btn btn-small" disabled={busy} onClick={() => void run(window.hub.newConversation())}>
          New conversation
        </button>
      </header>
      <Messages onFocusAction={onFocusAction} empty={<EmptyState />} />
      <div className="chat-foot">
        {first && <ApprovalCard approval={first} queued={pendingApprovals.length - 1} />}
        <StatusBar />
        <Composer escStops />
      </div>
    </main>
  );
}
