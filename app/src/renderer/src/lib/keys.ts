/** True when the key event belongs to a text field, so page shortcuts must not fire. */
export function isEditable(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
}

/** True while a modal dialog or menu owns the keyboard. */
export function overlayOpen(): boolean {
  return !!document.querySelector('[role="dialog"], [role="alertdialog"][aria-modal], [role="menu"]');
}

/** Page-level shortcut guard: no modifier, not typing, nothing modal open. */
export function plainKey(e: KeyboardEvent): boolean {
  return !e.ctrlKey && !e.metaKey && !e.altKey && !isEditable(e.target) && !overlayOpen();
}

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** Every shortcut in the app, shown in the shortcuts sheet. Keep in sync with the handlers. */
export const SHORTCUTS: { group: string; items: [keys: string, what: string][] }[] = [
  {
    group: 'Anywhere',
    items: [
      ['Ctrl K', 'Search and commands'],
      ['Ctrl 1 / 2 / 3', 'Assistant / Activity / Tools'],
      ['Ctrl N', 'New conversation'],
      ['Ctrl B', 'Show or hide the sidebar'],
      ['Ctrl \\', 'Show or hide the side panel'],
      ['Ctrl .', 'Focus mode: hide or show both panels'],
      ['?', 'This list'],
      ['Ctrl V', 'Paste a server config to add an application'],
    ],
  },
  {
    group: 'Assistant',
    items: [
      ['Enter', 'Send, or queue the next message while a run is going'],
      ['Shift Enter', 'New line'],
      ['↑ / ↓', 'Earlier prompts (in an empty composer)'],
      ['Esc', 'Stop the run'],
      ['End', 'Jump to the latest output'],
    ],
  },
  {
    group: 'Approval',
    items: [
      ['Enter', 'Allow'],
      ['Shift Enter', 'Allow this tool for the conversation'],
      ['E', 'Edit the arguments'],
      ['D', 'Deny, with an optional reason for Claude'],
    ],
  },
  {
    group: 'Activity and Tools',
    items: [
      ['↑ ↓ or J K', 'Move the selection'],
      ['/', 'Search'],
      ['Ctrl Enter', 'Run the tool (Tools)'],
    ],
  },
];
