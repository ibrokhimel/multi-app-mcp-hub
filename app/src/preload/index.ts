import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron';
import type { HubApi, HubEvent, IslandMode } from '../shared/api.js';

const invoke = (channel: string, ...args: unknown[]) => ipcRenderer.invoke(channel, ...args);

const api: HubApi = {
  getSnapshot: () => invoke('hub:snapshot'),
  onEvent(listener) {
    const handler = (_e: IpcRendererEvent, event: HubEvent) => listener(event);
    ipcRenderer.on('hub:event', handler);
    return () => ipcRenderer.removeListener('hub:event', handler);
  },

  send: (prompt) => invoke('hub:send', prompt),
  cancel: () => invoke('hub:cancel'),
  approve: (id, remember) => invoke('hub:approve', id, remember),
  deny: (id) => invoke('hub:deny', id),
  newConversation: () => invoke('hub:newConversation'),

  addServer: (cfg) => invoke('hub:addServer', cfg),
  updateServer: (id, cfg) => invoke('hub:updateServer', id, cfg),
  removeServer: (id) => invoke('hub:removeServer', id),
  setServerEnabled: (id, enabled) => invoke('hub:setServerEnabled', id, enabled),
  setApprovalPolicy: (id, policy) => invoke('hub:setApprovalPolicy', id, policy),
  reconnect: (id) => invoke('hub:reconnect', id),
  callTool: (serverId, tool, args) => invoke('hub:callTool', serverId, tool, args),
  getServerConfig: (id) => invoke('hub:getServerConfig', id),

  showDashboard: () => invoke('win:showDashboard'),
  toggleIsland: () => invoke('win:toggleIsland'),
  setIslandMode: (mode) => invoke('win:setIslandMode', mode),
  openPath: (p) => invoke('shell:openPath', p),
};

contextBridge.exposeInMainWorld('hub', api);

/** Island-only: main tells the island when it was expanded/collapsed (e.g. by the global shortcut). */
contextBridge.exposeInMainWorld('islandBridge', {
  onMode(listener: (mode: IslandMode) => void) {
    const handler = (_e: IpcRendererEvent, mode: IslandMode) => listener(mode);
    ipcRenderer.on('island:mode', handler);
    return () => ipcRenderer.removeListener('island:mode', handler);
  },
});
