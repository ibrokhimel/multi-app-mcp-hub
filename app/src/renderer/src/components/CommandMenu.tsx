import { Dialog } from '@base-ui/react/dialog';
import { Command } from 'cmdk';
import { Brain, Copy, Cpu, FolderOpen, MessagesSquare, PanelLeft, PanelRight, Maximize2, Zap, History, Keyboard, ListChecks, MessageSquare, Plus, Power, RefreshCw, RotateCcw, ShieldCheck, Wrench } from 'lucide-react';
import { decisionLabel } from '../lib/apps';
import { shortAgo } from '../lib/sessions';
import { EXAMPLES } from '../lib/examples';
import { formatTime } from '../lib/format';
import { EFFORTS, MODELS } from '../lib/models';
import { useNav } from '../lib/nav';
import { useHub } from '../store/useHub';
import { POLICIES } from './ServerDialog';
import { AppTag, Kbd } from './ui';

export function CommandMenu({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const { servers, actions, messages, paths, working, run, notify, model, effort, yolo, toggleYolo, sessions, activeSessionId } = useHub();
  const nav = useNav();
  const act = (fn: () => void) => () => {
    onOpenChange(false);
    fn();
  };
  const lastAnswer = [...messages].reverse().find((m) => m.role === 'assistant' && m.text && !m.partial);
  const recent = actions.slice(-8).reverse();

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Backdrop className="scrim" />
        <Dialog.Popup className="cmdk" aria-label="Search and commands">
          <Command loop>
            <Command.Input placeholder="Search pages, tools, prompts and commands" autoFocus />
            <Command.List>
              <Command.Empty>Nothing found</Command.Empty>
              <Command.Group heading="Go to">
                <Command.Item onSelect={act(() => nav.go('assistant'))}><MessageSquare /> <span className="grow">Assistant</span> <Kbd>Ctrl 1</Kbd></Command.Item>
                <Command.Item onSelect={act(() => nav.go('activity'))}><ListChecks /> <span className="grow">Activity</span> <Kbd>Ctrl 2</Kbd></Command.Item>
                <Command.Item onSelect={act(() => nav.go('tools'))}><Wrench /> <span className="grow">Tools</span> <Kbd>Ctrl 3</Kbd></Command.Item>
              </Command.Group>
              {sessions.length > 0 && (
                <Command.Group heading="Conversations">
                  {sessions.slice(0, 30).map((s) => (
                    <Command.Item
                      key={s.id}
                      value={`conversation ${s.title} ${s.id}`}
                      disabled={working && s.id !== activeSessionId}
                      onSelect={act(() => void run(window.hub.switchSession(s.id)).then((ok) => ok !== undefined && nav.go('assistant')))}
                    >
                      <MessagesSquare /> <span className="ellipsis grow">{s.title}</span>
                      <span className="t3 small">{s.id === activeSessionId ? 'open' : shortAgo(s.updatedAt)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Ask">
                {EXAMPLES.map((e) => (
                  <Command.Item key={e.prompt} value={`ask ${e.prompt}`} onSelect={act(() => nav.prefill(e.prompt))}>
                    <MessageSquare /> <span className="ellipsis">{e.prompt}</span>
                  </Command.Item>
                ))}
              </Command.Group>
              <Command.Group heading="Commands">
                {!working && messages.length > 0 && (
                  <Command.Item onSelect={act(() => void run(window.hub.newConversation()))}>
                    <RotateCcw /> <span className="grow">New conversation</span> <Kbd>Ctrl N</Kbd>
                  </Command.Item>
                )}
                <Command.Item value="toggle sidebar show hide" onSelect={act(() => nav.toggleSidebar())}>
                  <PanelLeft /> <span className="grow">{nav.sidebarOpen ? 'Hide' : 'Show'} sidebar</span> <Kbd>Ctrl B</Kbd>
                </Command.Item>
                <Command.Item value="toggle side panel right show hide" onSelect={act(() => nav.toggleRight())}>
                  <PanelRight /> <span className="grow">{nav.rightOpen ? 'Hide' : 'Show'} side panel</span> <Kbd>Ctrl \</Kbd>
                </Command.Item>
                <Command.Item value="focus mode hide all panels" onSelect={act(() => nav.toggleFocus())}>
                  <Maximize2 /> <span className="grow">Focus mode: {!nav.sidebarOpen && !nav.rightOpen ? 'show panels' : 'hide both panels'}</span> <Kbd>Ctrl .</Kbd>
                </Command.Item>
                {lastAnswer && (
                  <Command.Item onSelect={act(() => void navigator.clipboard.writeText(lastAnswer.text).then(() => notify('Answer copied')))}>
                    <Copy /> Copy the last answer
                  </Command.Item>
                )}
                <Command.Item onSelect={act(() => nav.openServerDialog())}><Plus /> Add application</Command.Item>
                {MODELS.filter((m) => m.id !== model).map((m) => (
                  <Command.Item key={m.name} value={`model ${m.name}`} onSelect={act(() => void run(window.hub.setModel(m.id ?? null)).then(() => notify(`Model: ${m.name}`)))}>
                    <Cpu /> Switch model to {m.name}
                  </Command.Item>
                ))}
                {EFFORTS.filter((e) => e.id !== effort).map((e) => (
                  <Command.Item key={e.name} value={`effort ${e.name}`} onSelect={act(() => void run(window.hub.setEffort(e.id ?? null)).then(() => notify(`Effort: ${e.name}`)))}>
                    <Brain /> Set effort to {e.name}
                  </Command.Item>
                ))}
                <Command.Item value={yolo ? 'turn off yolo mode approvals' : 'turn on yolo mode skip approvals'} onSelect={act(() => void toggleYolo())}>
                  <Zap /> {yolo ? 'Turn off YOLO mode' : 'Turn on YOLO mode (run everything without asking)'}
                </Command.Item>
                {paths.sandbox && (
                  <Command.Item value="open sandbox folder" onSelect={act(() => void run(window.hub.openPath(paths.sandbox)))}>
                    <FolderOpen /> Open the sandbox folder
                  </Command.Item>
                )}
                {paths.reports && (
                  <Command.Item value="open reports folder" onSelect={act(() => void run(window.hub.openPath(paths.reports)))}>
                    <FolderOpen /> Open the reports folder
                  </Command.Item>
                )}
                <Command.Item value="keyboard shortcuts help" onSelect={act(() => nav.openShortcuts())}>
                  <Keyboard /> <span className="grow">Keyboard shortcuts</span> <Kbd>?</Kbd>
                </Command.Item>
              </Command.Group>
              <Command.Group heading="Applications">
                {servers.map((s) => (
                  <Command.Item key={`tools-${s.id}`} value={`show tools ${s.name}`} onSelect={act(() => nav.showServer(s.id))}>
                    <AppTag id={s.id} size="sm" /> Show {s.name} tools
                  </Command.Item>
                ))}
                {servers.filter((s) => s.enabled).map((s) => (
                  <Command.Item key={`re-${s.id}`} value={`reconnect ${s.name}`} onSelect={act(() => void run(window.hub.reconnect(s.id)))}>
                    <RefreshCw /> Reconnect {s.name}
                  </Command.Item>
                ))}
                {servers.map((s) => (
                  <Command.Item
                    key={`en-${s.id}`}
                    value={`${s.enabled ? 'disable' : 'enable'} ${s.name}`}
                    onSelect={act(() => void run(window.hub.setServerEnabled(s.id, !s.enabled)).then((r) => r && notify(`${s.name} ${s.enabled ? 'disabled' : 'enabled'}`)))}
                  >
                    <Power /> {s.enabled ? 'Disable' : 'Enable'} {s.name}
                  </Command.Item>
                ))}
                {servers.flatMap((s) =>
                  POLICIES.filter((p) => p.value !== s.approval).map((p) => (
                    <Command.Item
                      key={`pol-${s.id}-${p.value}`}
                      value={`approvals ${s.name} ${p.name}`}
                      onSelect={act(() => void run(window.hub.setApprovalPolicy(s.id, p.value)).then((r) => r && notify(`${s.name}: ${p.name.toLowerCase()}`)))}
                    >
                      <ShieldCheck /> {s.name}: {p.name.toLowerCase()}
                    </Command.Item>
                  )),
                )}
              </Command.Group>
              {recent.length > 0 && (
                <Command.Group heading="Recent actions">
                  {recent.map((a) => (
                    <Command.Item key={a.id} value={`recent ${a.server} ${a.tool} ${a.id}`} onSelect={act(() => nav.showAction(a.id))}>
                      <History /> <AppTag id={a.server} size="sm" /> <span className="mono small">{a.tool}</span>
                      <span className="t3 small ellipsis grow">{decisionLabel(a)} · {a.status.replace('_', ' ')}</span>
                      <span className="t3 small mono">{formatTime(a.startedAt)}</span>
                    </Command.Item>
                  ))}
                </Command.Group>
              )}
              <Command.Group heading="Tools">
                {servers.flatMap((s) =>
                  s.tools.map((t) => (
                    <Command.Item key={`${s.id}/${t.name}`} value={`tool ${s.name} ${t.name} ${t.description ?? ''}`} onSelect={act(() => nav.showTool(s.id, t.name))}>
                      <AppTag id={s.id} size="sm" /> <span className="mono small">{t.name}</span>
                      <span className="t3 small ellipsis grow">{t.description}</span>
                    </Command.Item>
                  )),
                )}
              </Command.Group>
            </Command.List>
            <div className="cmdk-foot">
              <span><Kbd>↑</Kbd><Kbd>↓</Kbd> move</span>
              <span><Kbd>Enter</Kbd> select</span>
              <span><Kbd>Esc</Kbd> close</span>
            </div>
          </Command>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
