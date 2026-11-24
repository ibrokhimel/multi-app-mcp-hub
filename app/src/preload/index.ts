import { contextBridge } from 'electron';

// Narrow, typed bridge. Real IPC channels are added in phase 4.
contextBridge.exposeInMainWorld('hub', {
  version: '0.1.0',
});
