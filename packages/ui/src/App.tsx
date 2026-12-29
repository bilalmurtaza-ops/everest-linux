import type React from 'react';
import { useEffect } from 'react';
import {
  Disc3,
  Home,
  Keyboard,
  Layers,
  Minus,
  Settings,
  Sliders,
  Square,
  Sun,
  Workflow,
  X,
} from 'lucide-react';
import { useEverestStore, type ViewId } from './stores/useEverestStore';
import { HomeView } from './views/HomeView';
import { LightingView } from './views/LightingView';
import { KeyBindingView } from './views/KeyBindingView';
import { DisplayDialView } from './views/DisplayDialView';
import { ProfilesView } from './views/ProfilesView';
import { MacrosView } from './views/MacrosView';
import { KeyboardSettingsView } from './views/KeyboardSettingsView';
import { AppSettingsView } from './views/AppSettingsView';

const MountainMark: React.FC = () => (
  <svg width="26" height="20" viewBox="0 0 26 20" fill="none" aria-hidden="true">
    <path
      d="M1 18L9.5 3L14.5 11.5L18.5 6.5L25 18H1Z"
      fill="#0044ff"
      fillOpacity="0.28"
      stroke="#0094f2"
      strokeWidth="1.8"
      strokeLinejoin="round"
    />
    <path
      d="M7 7.5L9.5 3L12 7.5"
      stroke="#ffffff"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </svg>
);

export const App: React.FC = () => {
  const {
    activeView,
    daemonOnline,
    devices,
    selectedDeviceId,
    toast,
    error,
    setActiveView,
    selectDevice,
    bootstrap,
    refreshTelemetry,
    clearToast,
  } = useEverestStore();

  useEffect(() => {
    void bootstrap();
  }, [bootstrap]);

  useEffect(() => {
    if (!daemonOnline || (activeView !== 'home' && activeView !== 'dial')) return;
    void refreshTelemetry();
    const timer = window.setInterval(() => {
      void refreshTelemetry();
    }, 3000);
    return () => window.clearInterval(timer);
  }, [daemonOnline, activeView, refreshTelemetry]);

  const activeDevice = devices.find((d) => d.id === selectedDeviceId) ?? null;

  const navItems: readonly {
    id: ViewId;
    label: string;
    icon: React.ReactNode;
    disabled?: boolean;
  }[] = [
    { id: 'home', label: 'Home', icon: <Home size={18} /> },
    { id: 'lighting', label: 'RGB', icon: <Sun size={18} /> },
    { id: 'keybindings', label: 'Keys', icon: <Keyboard size={18} /> },
    {
      id: 'dial',
      label: 'Dial',
      icon: <Disc3 size={18} />,
      disabled: activeDevice !== null && !activeDevice.capabilities.hasDisplayDial,
    },
    { id: 'profiles', label: 'Profiles', icon: <Layers size={18} /> },
    { id: 'macros', label: 'Macros', icon: <Workflow size={18} /> },
    { id: 'keyboard-settings', label: 'Board', icon: <Sliders size={18} /> },
  ];

  const renderView = (): React.ReactNode => {
    switch (activeView) {
      case 'home':
        return <HomeView />;
      case 'lighting':
        return <LightingView />;
      case 'keybindings':
        return <KeyBindingView />;
      case 'dial':
        return <DisplayDialView />;
      case 'profiles':
        return <ProfilesView />;
      case 'macros':
        return <MacrosView />;
      case 'keyboard-settings':
        return <KeyboardSettingsView />;
      case 'app-settings':
        return <AppSettingsView />;
    }
  };

  return (
    <div className="app-shell">
      <header className="titlebar">
        <div className="titlebar-left">
          <div className="brand-mark">
            <MountainMark />
            <span className="brand-title">Everest Linux</span>
            <span className="brand-badge">v1.0</span>
          </div>
        </div>

        <div className="titlebar-center titlebar-interactive">
          <div className="device-pills">
            {devices.map((d) => (
              <button
                key={d.id}
                type="button"
                className={`device-pill ${d.id === selectedDeviceId ? 'active' : ''}`}
                onClick={() => void selectDevice(d.id)}
              >
                <span className={`status-dot ${d.isMock ? 'mock' : ''}`} />
                {d.displayName.replace('Mountain ', '')}
              </button>
            ))}
            {devices.length === 0 && (
              <span className="device-pill" style={{ cursor: 'default' }}>
                <span className={`status-dot ${daemonOnline ? 'mock' : 'offline'}`} />
                {daemonOnline ? 'No Keyboard' : 'Daemon Offline'}
              </span>
            )}
          </div>
        </div>

        <div className="titlebar-right titlebar-interactive">
          <button
            type="button"
            className="win-btn"
            aria-label="Minimize window"
            onClick={() => void window.everestDesktop?.minimize()}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="win-btn"
            aria-label="Maximize window"
            onClick={() => void window.everestDesktop?.toggleMaximize()}
          >
            <Square size={12} />
          </button>
          <button
            type="button"
            className="win-btn close"
            aria-label="Close window"
            onClick={() => void window.everestDesktop?.close()}
          >
            <X size={14} />
          </button>
        </div>
      </header>

      <div className="app-body">
        <nav className="nav-rail" aria-label="Primary navigation">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nav-btn ${activeView === item.id ? 'active' : ''}`}
              disabled={item.disabled}
              onClick={() => setActiveView(item.id)}
              title={item.disabled ? 'Requires Everest Max Media Dock' : item.label}
            >
              {item.icon}
              <span>{item.label}</span>
            </button>
          ))}
          <div className="nav-rail-spacer" />
          <button
            type="button"
            className={`nav-btn ${activeView === 'app-settings' ? 'active' : ''}`}
            onClick={() => setActiveView('app-settings')}
            title="App Settings & Diagnostics"
          >
            <Settings size={18} />
            <span>Config</span>
          </button>
        </nav>

        <main className="main-content">
          {error !== null && !daemonOnline && (
            <div className="panel" style={{ borderColor: 'var(--accent-red)' }}>
              <strong>Daemon Disconnected:</strong> {error}
            </div>
          )}
          {renderView()}
        </main>
      </div>

      {toast !== null && (
        <div
          className={`toast ${toast.kind === 'error' ? 'error' : ''}`}
          onClick={clearToast}
          role="status"
        >
          {toast.text}
        </div>
      )}
    </div>
  );
};
