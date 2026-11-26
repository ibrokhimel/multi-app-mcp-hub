import { createContext, useCallback, useContext, useEffect, useReducer } from 'react';
import { toast } from 'sonner';
import type { HubEvent, Result, Snapshot } from '../../../shared/api';

const EMPTY: Snapshot = {
  servers: [],
  actions: [],
  messages: [],
  state: 'idle',
  busy: false,
  pendingApprovals: [],
  paths: { root: '', sandbox: '', reports: '', registry: '' },
  sessions: [],
};

interface HubState extends Snapshot {
  loaded: boolean;
}

type Action = HubEvent | { type: 'loaded' };

function reduce(s: HubState, e: Action): HubState {
  switch (e.type) {
    case 'loaded':
      return { ...s, loaded: true };
    case 'snapshot':
      return { ...e.snapshot, loaded: true };
    case 'sessions':
      return { ...s, sessions: e.sessions, activeSessionId: e.activeSessionId };
    case 'transcript':
      return { ...s, messages: e.messages };
    case 'servers_changed':
      return { ...s, servers: e.servers };
    case 'action_updated': {
      const i = s.actions.findIndex((a) => a.id === e.action.id);
      const actions = i >= 0 ? s.actions.map((a, j) => (j === i ? e.action : a)) : [...s.actions, e.action];
      return { ...s, actions };
    }
    case 'state':
      return { ...s, state: e.state, stateDetail: e.detail };
    case 'approval_required':
      if (s.pendingApprovals.some((p) => p.id === e.id)) return s;
      return {
        ...s,
        pendingApprovals: [
          ...s.pendingApprovals,
          { id: e.id, server: e.server, tool: e.tool, args: e.args, reason: e.reason, requestedAt: Date.now() },
        ],
      };
    case 'approval_resolved':
      return { ...s, pendingApprovals: s.pendingApprovals.filter((p) => p.id !== e.id) };
    case 'run_finished':
      return {
        ...s,
        pendingApprovals: [],
        busy: false,
        lastRun: {
          runId: e.runId,
          ok: e.ok,
          cancelled: e.cancelled,
          error: e.error,
          durationMs: e.durationMs,
          costUsd: e.costUsd,
        },
      };
    case 'message':
      return e.role === 'user' ? { ...s, busy: true } : s;
    default:
      return s;
  }
}

export interface HubStore extends HubState {
  /** true while a run is in progress or the assistant is not idle */
  working: boolean;
  notify: (text: string, kind?: 'error' | 'info') => void;
  /** Unwraps a Result; shows an error toast and returns undefined on failure. */
  run: <T>(call: Promise<Result<T>>) => Promise<T | undefined>;
  /** YOLO mode on/off in one step, no confirmation */
  toggleYolo: () => Promise<void>;
}

export function useHubStore(): HubStore {
  const [state, dispatch] = useReducer(reduce, { ...EMPTY, loaded: false });

  useEffect(() => {
    let cancelled = false;
    const off = window.hub.onEvent(dispatch);
    void window.hub.getSnapshot().then((snapshot) => {
      if (!cancelled) dispatch({ type: 'snapshot', snapshot });
    });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  const notify = useCallback((text: string, kind: 'error' | 'info' = 'info') => {
    if (kind === 'error') toast.error(text, { duration: 8000 });
    else toast(text);
  }, []);
  const run = useCallback(
    async <T,>(call: Promise<Result<T>>): Promise<T | undefined> => {
      const r = await call;
      if (!r.ok) {
        notify(r.error, 'error');
        return undefined;
      }
      return r.data;
    },
    [notify],
  );

  const yoloNow = !!state.yolo;
  const toggleYolo = useCallback(async () => {
    const r = await run(window.hub.setYolo(!yoloNow));
    if (r !== undefined) notify(yoloNow ? 'YOLO mode off. Approvals are back' : 'YOLO mode on. Nothing waits for approval');
  }, [run, notify, yoloNow]);

  const working = state.busy || (state.state !== 'idle' && state.state !== 'error');
  return { ...state, busy: working, working, notify, run, toggleYolo };
}

export const HubContext = createContext<HubStore | null>(null);

export function useHub(): HubStore {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub must be used inside HubContext.Provider');
  return ctx;
}
