/// <reference types="vite/client" />

interface EverestDesktopBridge {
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

interface Window {
  readonly everestDesktop?: EverestDesktopBridge | undefined;
}
