import { useHub } from '../store/useHub';
import { IconX } from './Icons';

export function Toasts() {
  const { toasts, dismissToast } = useHub();
  return (
    <div className="toasts" role="region" aria-label="Notifications" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`toast toast-${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}>
          <span>{t.text}</span>
          <button className="icon-btn" aria-label="Dismiss notification" onClick={() => dismissToast(t.id)}>
            <IconX />
          </button>
        </div>
      ))}
    </div>
  );
}
