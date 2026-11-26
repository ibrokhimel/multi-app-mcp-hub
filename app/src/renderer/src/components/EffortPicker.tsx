import { Menu } from '@base-ui/react/menu';
import { Brain, Check, ChevronDown } from 'lucide-react';
import { EFFORTS, effortName } from '../lib/models';
import { useHub } from '../store/useHub';

const DEFAULT = '__default__';

export function EffortPicker() {
  const { effort, run } = useHub();
  return (
    <Menu.Root>
      <Menu.Trigger className="model-btn" aria-label={`Effort: ${effortName(effort)}. Change effort`}>
        <Brain />
        <span className="model-btn-text">{effort ? effortName(effort) : 'Effort'}</span>
        <ChevronDown />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={8}>
          <Menu.Popup className="popup model-popup">
            <Menu.RadioGroup value={effort ?? DEFAULT} onValueChange={(v: string) => void run(window.hub.setEffort(v === DEFAULT ? null : v))}>
              <Menu.GroupLabel className="menu-label">How hard Claude thinks</Menu.GroupLabel>
              {EFFORTS.map((e) => (
                <Menu.RadioItem key={e.name} value={e.id ?? DEFAULT} className="menu-item model-item" closeOnClick>
                  <span className="grow">
                    <span>{e.name}</span>
                    <span className="model-desc">{e.description}</span>
                  </span>
                  <span className="model-check">
                    <Menu.RadioItemIndicator>
                      <Check />
                    </Menu.RadioItemIndicator>
                  </span>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
            <p className="menu-note">Applies from the next message. Some models ignore it. Saved as your default</p>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
