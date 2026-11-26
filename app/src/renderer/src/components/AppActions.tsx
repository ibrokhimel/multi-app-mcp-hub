import { AlertDialog } from '@base-ui/react/alert-dialog';
import { Menu } from '@base-ui/react/menu';
import { Ellipsis, Pencil, Power, RefreshCw, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import type { ServerStatus } from '../../../shared/api';
import { useNav } from '../lib/nav';
import { useHub, type HubStore } from '../store/useHub';

/** Undo window for disable and remove. */
const UNDO_MS = 6000;

export async function reconnectApp(h: HubStore, s: ServerStatus) {
  const r = await h.run(window.hub.reconnect(s.id));
  if (r) h.notify(r.status === 'connected' ? `${s.name} reconnected · ${r.tools.length} tools` : `${s.name}: ${r.error ?? r.status}`, r.status === 'connected' ? 'info' : 'error');
}

/** Disable at once, with Undo, instead of asking first: it is harmless and easy to reverse. */
export async function toggleEnabled(h: HubStore, s: ServerStatus) {
  const r = await h.run(window.hub.setServerEnabled(s.id, !s.enabled));
  if (!r) return;
  if (!s.enabled) return h.notify(`${s.name} enabled`);
  toast(`${s.name} disabled`, {
    duration: UNDO_MS,
    action: { label: 'Undo', onClick: () => void h.run(window.hub.setServerEnabled(s.id, true)) },
  });
}

/** Reconnect, Edit, Disable and Remove for one application. */
export function AppMenu({ s, busy, onRemove }: { s: ServerStatus; busy: boolean; onRemove: () => void }) {
  const h = useHub();
  const nav = useNav();
  return (
    <Menu.Root>
      <Menu.Trigger className="btn icon-btn" aria-label={`Actions for ${s.name}`}>
        <Ellipsis />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner sideOffset={4} align="end">
          <Menu.Popup className="popup">
            <Menu.Item className="menu-item" disabled={!s.enabled || busy} onClick={() => void reconnectApp(h, s)}>
              <RefreshCw /> {busy ? 'Connecting' : 'Reconnect'}
            </Menu.Item>
            <Menu.Item className="menu-item" onClick={() => nav.openServerDialog(s.id)}>
              <Pencil /> Edit
            </Menu.Item>
            <Menu.Item className="menu-item" onClick={() => void toggleEnabled(h, s)}>
              <Power /> {s.enabled ? 'Disable' : 'Enable'}
            </Menu.Item>
            <Menu.Separator className="menu-sep" />
            <Menu.Item className="menu-item menu-item-danger" onClick={onRemove}>
              <Trash2 /> Remove
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

export function RemoveDialog({ server, onClose }: { server?: ServerStatus; onClose: () => void }) {
  const { run, notify } = useHub();
  const remove = async (s: ServerStatus) => {
    // keep the config so Undo can put it back
    const config = await run(window.hub.getServerConfig(s.id));
    const ok = await window.hub.removeServer(s.id);
    if (!ok.ok) return notify(ok.error, 'error');
    toast(`Removed ${s.name}`, {
      duration: UNDO_MS,
      action: config
        ? { label: 'Undo', onClick: () => void run(window.hub.addServer(config)).then((r) => r && notify(`${r.name} is back`)) }
        : undefined,
    });
  };
  return (
    <AlertDialog.Root open={!!server} onOpenChange={(open) => !open && onClose()}>
      <AlertDialog.Portal>
        <AlertDialog.Backdrop className="scrim" />
        <AlertDialog.Popup className="dialog" style={{ width: 'min(420px, calc(100vw - 48px))' }}>
          <div className="dialog-head">
            <AlertDialog.Title className="dialog-title">Remove {server?.name}</AlertDialog.Title>
            <AlertDialog.Description className="dialog-desc">
              It is disconnected and deleted from config/servers.json. Its past actions stay in Activity. You can undo this for a few seconds.
            </AlertDialog.Description>
          </div>
          <div className="dialog-body" />
          <div className="dialog-foot">
            <AlertDialog.Close className="btn btn-secondary">Cancel</AlertDialog.Close>
            <button
              className="btn btn-primary"
              onClick={() => {
                if (server) void remove(server);
                onClose();
              }}
            >
              Remove
            </button>
          </div>
        </AlertDialog.Popup>
      </AlertDialog.Portal>
    </AlertDialog.Root>
  );
}
