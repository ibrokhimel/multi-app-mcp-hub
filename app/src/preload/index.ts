import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron';
import type { HubApi, HubEvent } from '../shared/api.js';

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
  setModel: (model) => invoke('hub:setModel', model),
  setEffort: (effort) => invoke('hub:setEffort', effort),
  setYolo: (on) => invoke('hub:setYolo', on),
  approve: (id, remember, input) => invoke('hub:approve', id, remember, input),
  deny: (id, reason) => invoke('hub:deny', id, reason),
  // Electron removed File.path; webUtils resolves the real path of a dropped file
  importFile: (file) => invoke('hub:importFile', webUtils.getPathForFile(file)),
  newConversation: () => invoke('hub:newConversation'),
  switchSession: (id) => invoke('sessions:switch', id),
  renameSession: (id, title) => invoke('sessions:rename', id, title),
  deleteSession: (id) => invoke('sessions:delete', id),
  restoreSession: (id) => invoke('sessions:restore', id),

  addServer: (cfg) => invoke('hub:addServer', cfg),
  updateServer: (id, cfg) => invoke('hub:updateServer', id, cfg),
  removeServer: (id) => invoke('hub:removeServer', id),
  setServerEnabled: (id, enabled) => invoke('hub:setServerEnabled', id, enabled),
  setApprovalPolicy: (id, policy) => invoke('hub:setApprovalPolicy', id, policy),
  reconnect: (id) => invoke('hub:reconnect', id),
  callTool: (serverId, tool, args) => invoke('hub:callTool', serverId, tool, args),
  getServerConfig: (id) => invoke('hub:getServerConfig', id),

  showDashboard: () => invoke('win:showDashboard'),
  openPath: (p) => invoke('shell:openPath', p),
};

contextBridge.exposeInMainWorld('hub', api);
