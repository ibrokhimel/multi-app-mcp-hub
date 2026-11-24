import type { AssistantState } from '../../../shared/api';
import { useHub } from '../store/useHub';

export function stateLabel(state: AssistantState, detail?: string, awaiting = false): string {
  if (awaiting) return 'Waiting for your approval';
  switch (state) {
    case 'idle':
      return 'Ready';
    case 'thinking':
      return 'Thinking…';
    case 'acting':
      return detail ? `Running ${detail}` : 'Running a tool…';
    case 'awaiting_approval':
      return 'Waiting for your approval';
    case 'listening':
      return 'Listening…';
    case 'speaking':
      return 'Speaking…';
    case 'error':
      return detail ? `Error: ${detail}` : 'Something went wrong';
  }
}

/** Live status line above the composer. */
export function StatusBar() {
  const { state, stateDetail, pendingApprovals } = useHub();
  const label = stateLabel(state, stateDetail, pendingApprovals.length > 0);
  const kind = pendingApprovals.length > 0 ? 'awaiting_approval' : state;
  return (
    <div className={`statusbar state-${kind}`} role="status" aria-live="polite">
      <span className={`glyph glyph-${kind}`} aria-hidden="true" />
      <span className="statusbar-text">{label}</span>
    </div>
  );
}
