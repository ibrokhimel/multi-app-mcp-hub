import { Tooltip } from '@base-ui/react/tooltip';
import clsx from 'clsx';
import { Check, Copy } from 'lucide-react';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { appTag } from '../../lib/apps';

export function AppTag({ id, size, accent, title }: { id: string; size?: 'sm'; accent?: boolean; title?: string }) {
  return (
    <span className={clsx('tag', size === 'sm' && 'tag-sm', accent && 'tag-accent')} title={title} aria-hidden={title ? undefined : true}>
      {appTag(id)}
    </span>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="kbd">{children}</kbd>;
}

/** Copies `text`; the icon turns into a check for a moment so the copy is confirmed in place. */
export function CopyButton({ text, label = 'Copy', showLabel }: { text: string; label?: string; showLabel?: boolean }) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1200);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className={clsx('btn', showLabel ? 'btn-ghost btn-sm' : 'icon-btn', done && 'copied')}
      aria-label={showLabel ? undefined : label}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setDone(true))}
    >
      <span className="swap" data-done={done || undefined}>
        <Copy width={14} height={14} />
        <Check width={14} height={14} />
      </span>
      {showLabel && (done ? 'Copied' : label)}
    </button>
  );
}

/** Supplementary hint on hover/focus. The trigger must stay understandable without it. */
export function Tip({ label, children }: { label: ReactNode; children: ReactElement }) {
  return (
    <Tooltip.Root>
      <Tooltip.Trigger render={children} />
      <Tooltip.Portal>
        <Tooltip.Positioner sideOffset={6}>
          <Tooltip.Popup className="tooltip">{label}</Tooltip.Popup>
        </Tooltip.Positioner>
      </Tooltip.Portal>
    </Tooltip.Root>
  );
}
