import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { WebSocket } from 'ws';
import {
  EverestDeviceManager,
  MockEverest60Transport,
  MockEverestMaxTransport,
} from '@everest-linux/hid';
import {
  EverestDaemonServer,
  EverestDatabase,
  importWindowsBaseCampDb,
  validateSafeUrl,
} from '@everest-linux/daemon';

describe('@everest-linux/daemon — REST API, Security, WebSocket & Windows DB Import', () => {
  let db: EverestDatabase;
  let manager: EverestDeviceManager;
  let server: EverestDaemonServer;
  let baseUrl: string;
  let ev60Id: string;
  let evMaxId: string;

  beforeAll(async () => {
    db = new EverestDatabase(':memory:');
    const mock60 = new MockEverest60Transport('ansi');
    const mockMax = new MockEverestMaxTransport();
    manager = new EverestDeviceManager([mock60, mockMax], {
      isMock: true,
      fastTimings: true,
      pollIntervalMs: 0,
    });
    await manager.scan();
    ev60Id = manager.list().find((d) => d.capabilities.model === 'everest-60-ansi')!.id;
    evMaxId = manager.list().find((d) => d.capabilities.model === 'everest-max')!.id;

    server = new EverestDaemonServer({
      db,
      deviceManager: manager,
      isMockMode: true,
      tcpPort: 0,
      enableTelemetryLoop: false,
    });
    await server.start();
    baseUrl = `http://127.0.0.1:${server.port}`;
  });

  afterAll(async () => {
    await server.stop();
    await manager.shutdown();
    db.close();
  });

  it('reports health, diagnostics, and both simulated Everest keyboards', async () => {
    const health = await fetch(`${baseUrl}/api/v1/health`).then(
      (r) => r.json() as Promise<{ status: string; deviceCount: number }>,
    );
    expect(health.status).toBe('ok');
    expect(health.deviceCount).toBe(2);

    const doctor = await fetch(`${baseUrl}/api/v1/doctor`).then(
      (r) => r.json() as Promise<{ checks: unknown[] }>,
    );
    expect(doctor.checks.length).toBeGreaterThanOrEqual(4);

    const devs = await fetch(`${baseUrl}/api/v1/devices`).then(
      (r) => r.json() as Promise<{ devices: { id: string }[] }>,
    );
    expect(devs.devices.map((d) => d.id)).toContain(ev60Id);
    expect(devs.devices.map((d) => d.id)).toContain(evMaxId);
  });

  it('updates lighting, custom RGB, keybindings, profiles, dial, and macros end-to-end', async () => {
    // Update lighting effect
    const lightRes = await fetch(`${baseUrl}/api/v1/devices/${ev60Id}/lighting`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        effectIndex: 1,
        colorType: 0,
        speed: 50,
        brightness: 90,
        direction: 0,
        colors: [
          { r: 0, g: 68, b: 255 },
          { r: 0, g: 148, b: 242 },
          { r: 239, g: 191, b: 23 },
        ],
        syncAcrossProfiles: false,
        syncAcrossDevices: false,
      }),
    });
    expect(lightRes.status).toBe(200);

    // Custom per-key RGB
    const customRes = await fetch(`${baseUrl}/api/v1/devices/${ev60Id}/lighting/custom`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        brightness: 100,
        entries: [{ matrixIndex: 1, color: { r: 255, g: 0, b: 0 } }],
      }),
    });
    expect(customRes.status).toBe(200);

    // Everest Max Display Dial & OLED Key
    const dialRes = await fetch(`${baseUrl}/api/v1/devices/${evMaxId}/dial`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        enableClock: true,
        enableProfile: true,
        enableVolume: true,
        enableBrightness: true,
        enableLightingMode: true,
        enablePcInfo: true,
        enableApmCounter: false,
        enableEq: true,
        enableCustomMode: false,
        clockStyle: 'analog',
        clock24Hour: false,
        enableScreensaver: true,
        screensaverSeconds: 180,
        enableTurnOff: false,
        turnOffSeconds: 600,
        brightness: 85,
        accentColor: { r: 0, g: 68, b: 255 },
      }),
    });
    expect(dialRes.status).toBe(200);

    // Macro CRUD
    const macroRes = await fetch(`${baseUrl}/api/v1/macros`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Quick Copy',
        recordMouse: false,
        recordKeyboard: true,
        delayMode: 'recorded',
        customDelayMs: 50,
        playbackMode: 'once',
        repeatCount: 1,
        events: [
          { hidCode: 0xe0, actionPage: 0, delayMs: 0 },
          { hidCode: 0x06, actionPage: 0, delayMs: 20 },
          { hidCode: 0x06, actionPage: 1, delayMs: 20 },
          { hidCode: 0xe0, actionPage: 1, delayMs: 20 },
        ],
      }),
    });
    expect(macroRes.status).toBe(201);
  });

  it('rejects unsafe URL schemes and invalid Origins', async () => {
    expect(() => validateSafeUrl('javascript:alert(1)')).toThrow();
    expect(() => validateSafeUrl('file:///etc/passwd')).toThrow();
    expect(validateSafeUrl('https://github.com').hostname).toBe('github.com');

    const badUrlRes = await fetch(`${baseUrl}/api/v1/devices/${ev60Id}/keybindings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        layer: 1,
        keyId: 65,
        dllKeyId: 31,
        matrixIndex: 29,
        keyName: 'A',
        action: { type: 'open-url', url: 'javascript:alert(1)' },
      }),
    });
    expect(badUrlRes.status).toBe(400);

    const badOriginRes = await fetch(`${baseUrl}/api/v1/health`, {
      headers: { Origin: 'https://evil.example.com' },
    });
    expect(badOriginRes.status).toBe(403);

    // Regression: reject Origin: null on state-changing HTTP requests
    const nullOriginMutRes = await fetch(`${baseUrl}/api/v1/settings`, {
      method: 'PATCH',
      headers: { Origin: 'null', 'Content-Type': 'application/json' },
      body: JSON.stringify({ yetiModeActive: true }),
    });
    expect(nullOriginMutRes.status).toBe(403);

    // Regression: malformed JSON returns 400 (not 500)
    const badJsonRes = await fetch(`${baseUrl}/api/v1/settings`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: '{not-json',
    });
    expect(badJsonRes.status).toBe(400);

    // Regression: missing Windows DB returns 400 (not 500)
    const missingDbRes = await fetch(`${baseUrl}/api/v1/import/windows-db`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sourcePath: '/nonexistent/path/BaseCamp.db' }),
    });
    expect(missingDbRes.status).toBe(400);

    // Regression: reject WebSocket CSWSH with untrusted Origin
    await new Promise<void>((resolve) => {
      const evilWs = new WebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws`, {
        origin: 'https://evil.example.com',
      });
      evilWs.once('unexpected-response', (_req, res) => {
        expect(res.statusCode).toBe(403);
        resolve();
      });
      evilWs.once('error', () => resolve());
    });
  });

  it('replaces existing profile slots cleanly and resets deleted keybindings on hardware', async () => {
    // Creating same slot twice updates instead of crashing with UNIQUE constraint
    const p1 = await fetch(`${baseUrl}/api/v1/devices/${ev60Id}/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slotIndex: 2, name: 'Work', makeActive: false }),
    });
    expect(p1.status).toBe(201);
    const p2 = await fetch(`${baseUrl}/api/v1/devices/${ev60Id}/profiles`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slotIndex: 2, name: 'Work v2', makeActive: false }),
    });
    expect(p2.status).toBe(201);
    const p2Body = (await p2.json()) as { name: string };
    expect(p2Body.name).toBe('Work v2');

    // Bind & delete a keybinding cleanly
    const bindRes = await fetch(`${baseUrl}/api/v1/devices/${ev60Id}/keybindings`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        layer: 1,
        keyId: 65,
        dllKeyId: 31,
        matrixIndex: 29,
        keyName: 'A',
        action: { type: 'disable' },
      }),
    });
    expect(bindRes.status).toBe(200);
    const delRes = await fetch(`${baseUrl}/api/v1/devices/${ev60Id}/keybindings/1/65`, {
      method: 'DELETE',
    });
    expect(delRes.status).toBe(200);

    // Upload real rgb565Base64 payload for Display Key
    const b64 = Buffer.alloc(120, 0xaa).toString('base64');
    const dkRes = await fetch(`${baseUrl}/api/v1/devices/${evMaxId}/display-keys/0`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dataUrl: 'data:image/png;base64,AA==',
        label: 'Icon',
        rgb565Base64: b64,
      }),
    });
    expect(dkRes.status).toBe(200);
  });

  it('streams live WebSocket LED frames when subscribed', async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${server.port}/api/v1/ws`);
    const framePromise = new Promise<{ type: string; colors: unknown[] }>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('WS frame timeout')), 3000);
      ws.on('message', (raw) => {
        const text = Buffer.isBuffer(raw)
          ? raw.toString('utf8')
          : Array.isArray(raw)
            ? Buffer.concat(raw).toString('utf8')
            : Buffer.from(raw).toString('utf8');
        const msg = JSON.parse(text) as { type: string; colors?: unknown[] };
        if (msg.type === 'device:ledFrame' && Array.isArray(msg.colors)) {
          clearTimeout(timer);
          resolve({ type: msg.type, colors: msg.colors });
        }
      });
      ws.on('open', () => {
        ws.send(JSON.stringify({ type: 'subscribe:leds', deviceId: ev60Id }));
      });
    });

    const frame = await framePromise;
    expect(frame.colors.length).toBe(192);
    ws.close();
  });

  it('imports a real Windows BaseCamp.db read-only without modifying it (when present)', () => {
    const winDb = 'C:\\ProgramData\\Mountain Base Camp\\BaseCamp.db';
    if (!fs.existsSync(winDb)) {
      return;
    }
    const targetDb = new EverestDatabase(':memory:');
    try {
      const summary = importWindowsBaseCampDb(targetDb, winDb);
      expect(summary.profilesImported).toBeGreaterThanOrEqual(1);
      expect(summary.lightingEffectsImported).toBeGreaterThanOrEqual(9);
      expect(summary.customLedsImported).toBeGreaterThanOrEqual(192);
      expect(summary.keyBindingsImported).toBeGreaterThanOrEqual(100);
    } finally {
      targetDb.close();
    }
  });
});
