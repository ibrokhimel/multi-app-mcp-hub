import { Dialog } from '@base-ui/react/dialog';
import { X } from 'lucide-react';
import { SHORTCUTS } from '../lib/keys';
import { Kbd } from './ui';

export function ShortcutsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="dialog" style={{ width: 'min(720px, calc(100vw - 48px))' }}>
          <div className="dialog-head shortcuts-head">
            <Dialog.Title className="dialog-title">Keyboard shortcuts</Dialog.Title>
            <Dialog.Close className="btn icon-btn" aria-label="Close">
              <X />
            </Dialog.Close>
          </div>
          <div className="dialog-body shortcuts">
            {SHORTCUTS.map((g) => (
              <section key={g.group}>
                <h3 className="section-label">{g.group}</h3>
                <dl>
                  {g.items.map(([k, what]) => (
                    <div key={g.group + k} className="shortcut-row">
                      <dt>{what}</dt>
                      <dd>
                        <Kbd>{k}</Kbd>
                      </dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
