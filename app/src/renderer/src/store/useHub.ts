import { createContext, useCallback, useContext, useEffect, useReducer, useRef, useState } from 'react';
import type { HubEvent, Result, Snapshot } from '../../../shared/api';

export interface Toast {
  id: number;
  kind: 'error' | 'info';
  text: string;
}

const EMPTY: Snapshot = {
  servers: [],
  actions: [],
  messages: [],
  state: 'idle',
  busy: false,
  pendingApprovals: [],
  paths: { root: '', sandbox: '', reports: '', registry: '' },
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
  toasts: Toast[];
  dismissToast: (id: number) => void;
  notify: (text: string, kind?: Toast['kind']) => void;
  /** Unwraps a Result; shows an error toast and returns undefined on failure. */
  run: <T>(call: Promise<Result<T>>) => Promise<T | undefined>;
}

export function useHubStore(): HubStore {
  const [state, dispatch] = useReducer(reduce, { ...EMPTY, loaded: false });
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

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

  const dismissToast = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const notify = useCallback(
    (text: string, kind: Toast['kind'] = 'info') => {
      const id = nextId.current++;
      setToasts((t) => [...t.slice(-3), { id, kind, text }]);
      setTimeout(() => dismissToast(id), kind === 'error' ? 8000 : 4000);
    },
    [dismissToast],
  );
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

  const working = state.busy || (state.state !== 'idle' && state.state !== 'error');
  return { ...state, busy: working, working, toasts, dismissToast, notify, run };
}

export const HubContext = createContext<HubStore | null>(null);

export function useHub(): HubStore {
  const ctx = useContext(HubContext);
  if (!ctx) throw new Error('useHub must be used inside HubContext.Provider');
  return ctx;
}
