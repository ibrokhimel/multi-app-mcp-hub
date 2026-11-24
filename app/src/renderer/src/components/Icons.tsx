import type { ActionStatus } from 'mcp-core';

const base = {
  width: 14,
  height: 14,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
};

export const IconCheck = () => (
  <svg {...base}>
    <path d="M3 8.5l3.2 3.2L13 4.8" />
  </svg>
);
export const IconX = () => (
  <svg {...base}>
    <path d="M4 4l8 8M12 4l-8 8" />
  </svg>
);
export const IconPlus = () => (
  <svg {...base}>
    <path d="M8 3v10M3 8h10" />
  </svg>
);
export const IconRefresh = () => (
  <svg {...base}>
    <path d="M13 8a5 5 0 1 1-1.6-3.7M13 2.5v3h-3" />
  </svg>
);
export const IconMore = () => (
  <svg {...base} fill="currentColor" stroke="none">
    <circle cx="3.5" cy="8" r="1.3" />
    <circle cx="8" cy="8" r="1.3" />
    <circle cx="12.5" cy="8" r="1.3" />
  </svg>
);
export const IconCopy = () => (
  <svg {...base}>
    <rect x="5.5" y="5.5" width="7.5" height="8" rx="1.5" />
    <path d="M10.5 3.5v-.2a1.3 1.3 0 0 0-1.3-1.3H4.3A1.3 1.3 0 0 0 3 3.3v6.4A1.3 1.3 0 0 0 4.3 11h.2" />
  </svg>
);
export const IconSend = () => (
  <svg {...base}>
    <path d="M2.5 8l11-5-4.2 11-1.8-4.6z" />
  </svg>
);
export const IconStop = () => (
  <svg {...base} fill="currentColor" stroke="none">
    <rect x="3.5" y="3.5" width="9" height="9" rx="2" />
  </svg>
);
export const IconChevron = ({ open }: { open: boolean }) => (
  <svg {...base} style={{ transform: open ? 'rotate(90deg)' : undefined, transition: 'transform .15s' }}>
    <path d="M6 3.5L10.5 8 6 12.5" />
  </svg>
);
export const IconIsland = () => (
  <svg {...base}>
    <rect x="1.5" y="5" width="13" height="6" rx="3" />
  </svg>
);
export const IconExpand = () => (
  <svg {...base}>
    <path d="M4 6l4 4 4-4" />
  </svg>
);
export const IconCollapse = () => (
  <svg {...base}>
    <path d="M4 10l4-4 4 4" />
  </svg>
);
export const IconDashboard = () => (
  <svg {...base}>
    <rect x="2" y="2.5" width="5" height="5" rx="1" />
    <rect x="9" y="2.5" width="5" height="5" rx="1" />
    <rect x="2" y="9.5" width="12" height="4" rx="1" />
  </svg>
);

export function Spinner({ size = 12 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}

const STATUS_LABEL: Record<ActionStatus, string> = {
  pending_approval: 'Needs approval',
  running: 'Running',
  succeeded: 'Succeeded',
  failed: 'Failed',
  denied: 'Denied',
  cancelled: 'Cancelled',
};
export const statusLabel = (s: ActionStatus) => STATUS_LABEL[s];

export function StatusIcon({ status }: { status: ActionStatus }) {
  if (status === 'running') return <Spinner />;
  if (status === 'succeeded') return <IconCheck />;
  if (status === 'pending_approval') return <span className="dot dot-warn pulse" aria-hidden="true" />;
  return <IconX />;
}
