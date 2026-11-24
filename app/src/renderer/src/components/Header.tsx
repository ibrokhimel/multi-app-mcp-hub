import { formatCost, formatDuration } from '../lib/format';
import { useHub } from '../store/useHub';
import { IconIsland } from './Icons';

export function Header() {
  const { servers, lastRun } = useHub();
  const enabled = servers.filter((s) => s.enabled).length;
  const connected = servers.filter((s) => s.status === 'connected').length;

  return (
    <header className="topbar">
      <h1 className="title">MCP Hub</h1>
      <span className="muted small" role="status" aria-live="polite">
        {connected} of {enabled} {enabled === 1 ? 'application' : 'applications'} connected
      </span>
      <span className="grow" />
      {lastRun && (
        <span className={`small lastrun${lastRun.ok ? '' : ' lastrun-bad'}`} title={lastRun.error}>
          Last run: {lastRun.cancelled ? 'cancelled' : lastRun.ok ? 'done' : 'failed'} · {formatDuration(lastRun.durationMs)}
          {lastRun.costUsd !== undefined && ` · ${formatCost(lastRun.costUsd)}`}
        </span>
      )}
      <button className="btn btn-small" onClick={() => void window.hub.toggleIsland()} title="Show or hide the floating island">
        <IconIsland /> Island
      </button>
    </header>
  );
}
