import { Menu } from '@base-ui/react/menu';
import { Check, ChevronDown, Cpu } from 'lucide-react';
import { MODELS, modelName } from '../lib/models';
import { useHub } from '../store/useHub';

const DEFAULT = '__default__';

export function ModelPicker() {
  const { model, run } = useHub();
  return (
    <Menu.Root>
      <Menu.Trigger className="model-btn" aria-label={`Model: ${modelName(model)}. Change model`}>
        <Cpu />
        <span className="model-btn-text">{modelName(model)}</span>
        <ChevronDown />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner side="top" align="start" sideOffset={8}>
          <Menu.Popup className="popup model-popup">
            <Menu.RadioGroup value={model ?? DEFAULT} onValueChange={(v: string) => void run(window.hub.setModel(v === DEFAULT ? null : v))}>
              <Menu.GroupLabel className="menu-label">Model for this conversation</Menu.GroupLabel>
              {MODELS.map((m) => (
                <Menu.RadioItem key={m.name} value={m.id ?? DEFAULT} className="menu-item model-item" closeOnClick>
                  <span className="grow">
                    <span>{m.name}</span>
                    <span className="model-desc">{m.description}</span>
                  </span>
                  {m.cost && <span className="model-cost">{m.cost}</span>}
                  <span className="model-check">
                    <Menu.RadioItemIndicator>
                      <Check />
                    </Menu.RadioItemIndicator>
                  </span>
                </Menu.RadioItem>
              ))}
            </Menu.RadioGroup>
            <p className="menu-note">Applies from the next message. Saved as your default</p>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
