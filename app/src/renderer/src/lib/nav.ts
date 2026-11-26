import { createContext, useContext } from 'react';

export type Page = 'assistant' | 'activity' | 'tools';

export interface Nav {
  page: Page;
  go: (page: Page) => void;
  /** open Activity with this action selected (and flashed) */
  showAction: (id: string) => void;
  /** open Tools with this tool selected; `args` prefill the Try-it form */
  showTool: (serverId: string, tool: string, args?: unknown) => void;
  /** open Tools filtered to one application */
  showServer: (serverId: string | undefined) => void;
  /** `json` opens the dialog on the Paste JSON tab, filled in */
  openServerDialog: (editId?: string, json?: string) => void;
  openCommandMenu: () => void;
  openShortcuts: () => void;
  /** replace the composer text (examples, command menu, Edit) */
  prefill: (text: string) => void;
  /** add text to the end of the composer (dropped files) */
  insert: (text: string) => void;
  /** `n` changes on every request, so the same target can be shown twice */
  selectedAction?: { id: string; n: number };
  selectedTool?: { serverId: string; tool: string; args?: unknown; n: number };
  toolFilter?: string;
  draft: { text: string; n: number; append?: boolean };
  /** message typed during a run; sent when the run ends */
  queued?: string;
  setQueued: (text: string | undefined) => void;

  /** a message that was just sent: the chat shows it at once and flies it up from the composer */
  outgoing?: Outgoing;
  setOutgoing: (o: Outgoing | undefined) => void;

  // ---- layout ----
  sidebarOpen: boolean;
  /** the right panel (run trace, action details, Try-it) */
  rightOpen: boolean;
  toggleSidebar: () => void;
  toggleRight: () => void;
  /** hides both panels, or brings both back */
  toggleFocus: () => void;
  sidebarWidth: number;
  panelWidth: number;
  setSidebarWidth: (w: number) => void;
  setPanelWidth: (w: number) => void;
  resetSidebarWidth: () => void;
  resetPanelWidth: () => void;
}

export interface Outgoing {
  /** unique per send */
  n: number;
  text: string;
  /** when it was sent (compared with the stored message's time to recognise it) */
  at: number;
  /** where the text was in the composer, in window coordinates */
  from?: { x: number; y: number };
}

export const SIDEBAR_W = { min: 200, max: 420, def: 256 };
export const PANEL_W = { min: 260, max: 560, def: 320 };
export const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

export const NavContext = createContext<Nav | null>(null);

export function useNav(): Nav {
  const nav = useContext(NavContext);
  if (!nav) throw new Error('useNav must be used inside NavContext');
  return nav;
}
