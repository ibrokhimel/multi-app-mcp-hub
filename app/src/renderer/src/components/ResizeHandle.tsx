import { useRef, type KeyboardEvent, type PointerEvent } from 'react';

interface Props {
  /** which edge of the window the panel hangs on */
  side: 'left' | 'right';
  width: number;
  min: number;
  max: number;
  label: string;
  onChange: (w: number) => void;
  onReset: () => void;
}

/**
 * A thin draggable divider that resizes a panel. Keyboard: arrows resize by 16 px, Home resets.
 * Double-click resets. While dragging, the shell turns transitions off so the panel follows the pointer.
 */
export function ResizeHandle({ side, width, min, max, label, onChange, onReset }: Props) {
  const drag = useRef<{ x: number; w: number } | undefined>(undefined);

  const start = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, w: width };
    document.querySelector('.shell')?.setAttribute('data-resizing', '');
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    const delta = e.clientX - d.x;
    onChange(Math.round(side === 'left' ? d.w + delta : d.w - delta));
  };
  const end = () => {
    drag.current = undefined;
    document.querySelector('.shell')?.removeAttribute('data-resizing');
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 48 : 16;
    const grow = (side === 'left' ? 'ArrowRight' : 'ArrowLeft') === e.key;
    const shrink = (side === 'left' ? 'ArrowLeft' : 'ArrowRight') === e.key;
    if (grow) onChange(width + step);
    else if (shrink) onChange(width - step);
    else if (e.key === 'Home') onReset();
    else return;
    e.preventDefault();
  };

  return (
    <div
      className={`resize-handle resize-${side}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={width}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={key}
      title="Drag to resize. Double-click to reset"
    />
  );
}
