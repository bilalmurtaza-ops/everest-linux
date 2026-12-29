/**
 * Preload script exposing a minimal, strictly typed IPC bridge to the renderer.
 * Runs inside Electron sandbox with `contextIsolation: true`.
 */

import { contextBridge, ipcRenderer } from 'electron';

export interface EverestDesktopBridge {
  readonly platform: string;
  readonly minimize: () => Promise<void>;
  readonly toggleMaximize: () => Promise<void>;
  readonly close: () => Promise<void>;
  readonly openFileDialog: (
    filters?: { name: string; extensions: string[] }[],
  ) => Promise<string | null>;
  readonly saveFileDialog: (defaultName: string) => Promise<string | null>;
  readonly setAutostart: (enabled: boolean, minimized: boolean) => Promise<boolean>;
  readonly getDaemonUrl: () => Promise<string>;
}

const bridge: EverestDesktopBridge = {
  platform: process.platform,
  minimize: () => ipcRenderer.invoke('window:minimize') as Promise<void>,
  toggleMaximize: () => ipcRenderer.invoke('window:toggle-maximize') as Promise<void>,
  close: () => ipcRenderer.invoke('window:close') as Promise<void>,
  openFileDialog: (filters) => ipcRenderer.invoke('dialog:open', filters) as Promise<string | null>,
  saveFileDialog: (defaultName) =>
    ipcRenderer.invoke('dialog:save', defaultName) as Promise<string | null>,
  setAutostart: (enabled, minimized) =>
    ipcRenderer.invoke('app:set-autostart', enabled, minimized) as Promise<boolean>,
  getDaemonUrl: () => ipcRenderer.invoke('daemon:get-url') as Promise<string>,
};

contextBridge.exposeInMainWorld('everestDesktop', bridge);
