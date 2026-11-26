import { PanelLeft, PanelRight } from 'lucide-react';
import { useNav } from '../lib/nav';
import { Kbd, Tip } from './ui';

/** Opens the sidebar again. Only shown while it is hidden; the sidebar has its own close button. */
export function SidebarToggle() {
  const nav = useNav();
  if (nav.sidebarOpen) return null;
  return (
    <Tip label={<>Show sidebar <Kbd>Ctrl B</Kbd></>}>
      <button className="btn icon-btn head-toggle" aria-label="Show sidebar" aria-keyshortcuts="Control+B" onClick={nav.toggleSidebar}>
        <PanelLeft />
      </button>
    </Tip>
  );
}

/** Shows or hides the right panel of the current page. */
export function RightToggle() {
  const nav = useNav();
  return (
    <Tip label={<>{nav.rightOpen ? 'Hide' : 'Show'} side panel <Kbd>Ctrl \</Kbd></>}>
      <button
        className="btn icon-btn head-toggle"
        aria-label={nav.rightOpen ? 'Hide side panel' : 'Show side panel'}
        aria-pressed={nav.rightOpen}
        aria-keyshortcuts="Control+Backslash"
        onClick={nav.toggleRight}
      >
        <PanelRight />
      </button>
    </Tip>
  );
}
