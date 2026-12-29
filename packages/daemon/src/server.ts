/**
 * `everestd` local IPC server built on Node's `node:http` + `ws`.
 *
 * Security model:
 * - Primary transport on Linux: Unix domain socket (`0600`) at `$XDG_RUNTIME_DIR/everest-linux/everestd.sock`.
 * - Optional loopback TCP mode (`127.0.0.1:<port>`) with strict Origin validation.
 * - Every request body is parsed with size limits (1 MiB) and validated by Zod.
 * - Static UI serving uses canonical path containment to prevent path traversal.
 */

import fs from 'node:fs';
import http, { type IncomingMessage, type ServerResponse } from 'node:http';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  formatHexColor,
  parseCssColor,
  type EffectIndex,
  type LightingEffectConfig,
} from '@everest-linux/protocol';
import type { EverestDeviceManager, EverestKeyboardDriver } from '@everest-linux/hid';
import type { EverestDatabase } from './db/database.js';
import { importWindowsBaseCampDb } from './db/windows-importer.js';
import { executeKeyAction } from './linux/action-runner.js';
import { runDoctorChecks } from './linux/diagnostics.js';
import { PowerMonitor } from './linux/power-monitor.js';
import { LinuxTelemetryReader } from './linux/telemetry.js';
import {
  AppSettingsPatchSchema,
  CustomLedSchema,
  DisplayDialSchema,
  DisplayKeyIconSchema,
  EdgeBarSchema,
  KeyBindingUpsertSchema,
  LightingEffectSchema,
  MacroSchema,
  ProfileCreateSchema,
  ProfileUpdateSchema,
  WindowsImportSchema,
} from './schemas.js';

export interface DaemonServerOptions {
  readonly db: EverestDatabase;
  readonly deviceManager: EverestDeviceManager;
  readonly isMockMode: boolean;
  readonly socketPath?: string | undefined;
  readonly tcpHost?: string | undefined;
  readonly tcpPort?: number | undefined;
  readonly uiDistPath?: string | undefined;
  readonly enableTelemetryLoop?: boolean | undefined;
}

const MIME_TYPES: Readonly<Record<string, string>> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.json': 'application/json; charset=utf-8',
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

class HttpError extends Error {
  public readonly status: number;

  public constructor(status: number, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
  }
}

async function readJsonBody(req: IncomingMessage, maxBytes = 1_048_576): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > maxBytes) {
      throw new HttpError(413, 'Request body exceeds 1 MiB limit');
    }
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text === '') return {};
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new HttpError(400, 'Malformed JSON request body');
  }
}

const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function isAllowedOrigin(origin: string | undefined, method: string, allowNull = false): boolean {
  if (origin === undefined || origin === '') return true;
  if (origin === 'null') {
    return allowNull && !STATE_CHANGING_METHODS.has(method.toUpperCase());
  }
  try {
    const u = new URL(origin);
    return (
      (u.protocol === 'http:' || u.protocol === 'https:') &&
      (u.hostname === '127.0.0.1' || u.hostname === 'localhost')
    );
  } catch {
    return false;
  }
}

function isAllowedHost(host: string | undefined): boolean {
  if (host === undefined || host === '') return false;
  try {
    const u = new URL(`http://${host}`);
    return u.hostname === '127.0.0.1' || u.hostname === 'localhost';
  } catch {
    return false;
  }
}

interface SerializedDevice {
  readonly id: string;
  readonly model: string;
  readonly displayName: string;
  readonly protocolFamily: string;
  readonly firmwareVersion: string;
  readonly connected: boolean;
  readonly isMock: boolean;
  readonly capabilities: EverestKeyboardDriver['capabilities'];
  readonly activeProfile: ReturnType<EverestDatabase['getActiveProfile']>;
}

export class EverestDaemonServer {
  private readonly db: EverestDatabase;
  private readonly manager: EverestDeviceManager;
  private readonly isMockMode: boolean;
  private readonly socketPath: string | undefined;
  private readonly tcpHost: string;
  private readonly tcpPort: number | undefined;
  private readonly uiDistPath: string | undefined;
  private readonly telemetry = new LinuxTelemetryReader();
  private readonly powerMonitor = new PowerMonitor();

  private httpServer: http.Server | null = null;
  private socketServer: http.Server | null = null;
  private wss: WebSocketServer | null = null;
  private readonly clients = new Set<WebSocket>();
  private readonly ledSubscriptions = new Map<WebSocket, string>();
  private ledLoopTimer: ReturnType<typeof setInterval> | null = null;
  private telemetryTimer: ReturnType<typeof setInterval> | null = null;
  private listeningPort: number | null = null;

  public constructor(options: DaemonServerOptions) {
    this.db = options.db;
    this.manager = options.deviceManager;
    this.isMockMode = options.isMockMode;
    this.socketPath = options.socketPath;
    this.tcpHost = options.tcpHost ?? '127.0.0.1';
    this.tcpPort = options.tcpPort;
    this.uiDistPath = options.uiDistPath;

    this.bindDeviceEvents();
    this.powerMonitor.on('prepareForSleep', (sleeping) => {
      if (sleeping) {
        this.manager.pauseAll();
      } else {
        this.manager.resumeAll();
        void this.manager.scan();
      }
      this.broadcast({ type: 'power:sleep', sleeping });
    });

    if (options.enableTelemetryLoop !== false) {
      this.telemetryTimer = setInterval(() => {
        void this.pushTelemetryToMaxDevices();
      }, 2000);
      this.telemetryTimer.unref();
    }
  }

  public get port(): number | null {
    return this.listeningPort;
  }

  public async start(): Promise<void> {
    this.powerMonitor.start();
    const handler = (req: IncomingMessage, res: ServerResponse): void => {
      void this.handleRequest(req, res).catch((err: unknown) => {
        const status = err instanceof HttpError ? err.status : 500;
        const message = err instanceof Error ? err.message : 'Internal server error';
        if (!res.headersSent) {
          sendJson(res, status, { error: message });
        }
      });
    };

    if (this.tcpPort !== undefined) {
      const server = http.createServer(handler);
      this.httpServer = server;
      this.wss = new WebSocketServer({
        server,
        path: '/api/v1/ws',
        verifyClient: ({ req, origin }, cb) => {
          if (!isAllowedHost(req.headers.host) || !isAllowedOrigin(origin, 'GET', false)) {
            cb(false, 403, 'Forbidden WebSocket origin or host');
            return;
          }
          cb(true);
        },
      });
      this.attachWs(this.wss);
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject);
        server.listen(this.tcpPort, this.tcpHost, () => {
          const addr = server.address();
          if (addr !== null && typeof addr !== 'string') {
            this.listeningPort = addr.port;
          }
          resolve();
        });
      });
    }

    if (this.socketPath !== undefined) {
      fs.mkdirSync(path.dirname(this.socketPath), { recursive: true });
      if (fs.existsSync(this.socketPath)) {
        fs.unlinkSync(this.socketPath);
      }
      const sockServer = http.createServer(handler);
      this.socketServer = sockServer;
      await new Promise<void>((resolve, reject) => {
        sockServer.once('error', reject);
        sockServer.listen(this.socketPath, () => {
          if (this.socketPath !== undefined && process.platform !== 'win32') {
            fs.chmodSync(this.socketPath, 0o600);
          }
          resolve();
        });
      });
    }
  }

  public async stop(): Promise<void> {
    this.powerMonitor.stop();
    if (this.ledLoopTimer !== null) {
      clearInterval(this.ledLoopTimer);
      this.ledLoopTimer = null;
    }
    if (this.telemetryTimer !== null) {
      clearInterval(this.telemetryTimer);
      this.telemetryTimer = null;
    }
    for (const ws of this.clients) {
      ws.close();
    }
    this.clients.clear();
    this.ledSubscriptions.clear();
    if (this.wss !== null) {
      this.wss.close();
      this.wss = null;
    }
    if (this.httpServer !== null) {
      await new Promise<void>((resolve) => this.httpServer?.close(() => resolve()));
      this.httpServer = null;
    }
    if (this.socketServer !== null) {
      await new Promise<void>((resolve) => this.socketServer?.close(() => resolve()));
      this.socketServer = null;
    }
    if (this.socketPath !== undefined && fs.existsSync(this.socketPath)) {
      fs.unlinkSync(this.socketPath);
    }
  }

  private bindDeviceEvents(): void {
    const wire = (driver: EverestKeyboardDriver): void => {
      driver.on('profileChanged', (slot) => {
        this.db.setActiveProfile(driver.capabilities.model, slot);
        this.broadcast({ type: 'device:profileChanged', deviceId: driver.id, profileIndex: slot });
      });
      driver.on('effectChanged', (eff) => {
        this.broadcast({ type: 'device:effectChanged', deviceId: driver.id, effectIndex: eff });
      });
      driver.on('brightnessChanged', (pct) => {
        this.broadcast({ type: 'device:brightnessChanged', deviceId: driver.id, brightness: pct });
      });
      driver.on('speedChanged', (pct) => {
        this.broadcast({ type: 'device:speedChanged', deviceId: driver.id, speed: pct });
      });
      driver.on('keyCallback', (ev) => {
        this.broadcast({ type: 'device:keyCallback', deviceId: driver.id, ...ev });
        if (ev.isPressed) {
          const prof = this.db.getActiveProfile(driver.capabilities.model);
          const kb = this.db
            .getKeyBindings(prof.id)
            .find((k) => k.dllKeyId === ev.keyCode || k.keyId === ev.keyCode);
          if (kb !== undefined) {
            try {
              executeKeyAction(kb.action);
            } catch {
              // Action errors are non-fatal for daemon stability
            }
          }
        }
      });
    };

    for (const existing of this.manager.list()) {
      wire(existing);
    }
    this.manager.on('deviceAdded', (driver) => {
      wire(driver);
      this.broadcast({ type: 'device:connected', device: this.serializeDevice(driver) });
    });
    this.manager.on('deviceRemoved', (deviceId) => {
      this.broadcast({ type: 'device:disconnected', deviceId });
    });
  }

  private attachWs(wss: WebSocketServer): void {
    wss.on('connection', (ws) => {
      this.clients.add(ws);
      ws.send(
        JSON.stringify({
          type: 'snapshot',
          devices: this.manager.list().map((d) => this.serializeDevice(d)),
        }),
      );
      ws.on('message', (raw) => {
        try {
          const text = Buffer.isBuffer(raw)
            ? raw.toString('utf8')
            : Array.isArray(raw)
              ? Buffer.concat(raw).toString('utf8')
              : Buffer.from(raw).toString('utf8');
          const msg = JSON.parse(text) as { type?: string; deviceId?: string };
          if (msg.type === 'subscribe:leds' && typeof msg.deviceId === 'string') {
            this.ledSubscriptions.set(ws, msg.deviceId);
            this.ensureLedLoop();
          } else if (msg.type === 'unsubscribe:leds') {
            this.ledSubscriptions.delete(ws);
            this.stopLedLoopIfIdle();
          }
        } catch {
          // Ignore malformed WS messages
        }
      });
      ws.on('close', () => {
        this.clients.delete(ws);
        this.ledSubscriptions.delete(ws);
        this.stopLedLoopIfIdle();
      });
    });
  }

  private ensureLedLoop(): void {
    if (this.ledLoopTimer !== null) return;
    this.ledLoopTimer = setInterval(() => {
      void this.emitLedFrames();
    }, 66); // ~15fps live hardware preview without saturating USB control endpoint
    this.ledLoopTimer.unref();
  }

  private stopLedLoopIfIdle(): void {
    if (this.ledSubscriptions.size === 0 && this.ledLoopTimer !== null) {
      clearInterval(this.ledLoopTimer);
      this.ledLoopTimer = null;
    }
  }

  private async emitLedFrames(): Promise<void> {
    const needed = new Set(this.ledSubscriptions.values());
    for (const deviceId of needed) {
      const driver = this.manager.get(deviceId);
      if (!driver?.isConnected) continue;
      try {
        const colors = await driver.readLiveColors();
        const msg = JSON.stringify({ type: 'device:ledFrame', deviceId, colors });
        for (const [ws, subId] of this.ledSubscriptions.entries()) {
          if (subId === deviceId && ws.readyState === WebSocket.OPEN) {
            ws.send(msg);
          }
        }
      } catch {
        // Ignore transient readback failure
      }
    }
  }

  private async pushTelemetryToMaxDevices(): Promise<void> {
    const maxDrivers = this.manager
      .list()
      .filter((d) => d.isConnected && d.capabilities.hasDisplayDial);
    if (maxDrivers.length === 0) return;
    const snap = this.telemetry.snapshot();
    const vol = await this.telemetry.readMasterVolume();
    for (const d of maxDrivers) {
      try {
        await d.setDialPcMetric('cpu', snap.cpuPercent);
        await d.setDialPcMetric('ram', snap.ramPercent);
        await d.setDialVolume(vol.percent, vol.muted);
      } catch {
        // Non-fatal background sync
      }
    }
  }

  private broadcast(payload: unknown): void {
    if (this.clients.size === 0) return;
    const text = JSON.stringify(payload);
    for (const ws of this.clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(text);
      }
    }
  }

  private serializeDevice(d: EverestKeyboardDriver): SerializedDevice {
    return {
      id: d.id,
      model: d.capabilities.model,
      displayName: d.capabilities.displayName,
      protocolFamily: d.capabilities.protocolFamily,
      firmwareVersion: d.firmwareVersion,
      connected: d.isConnected,
      isMock: d.isMock,
      capabilities: d.capabilities,
      activeProfile: this.db.getActiveProfile(d.capabilities.model),
    };
  }

  private async handleRequest(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const method = req.method ?? 'GET';
    const isTcpRequest = req.socket.remoteAddress !== undefined;
    if (isTcpRequest && !isAllowedHost(req.headers.host)) {
      sendJson(res, 403, { error: 'Forbidden host header' });
      return;
    }
    const origin = req.headers.origin;
    if (!isAllowedOrigin(origin, method, true)) {
      sendJson(res, 403, { error: 'Forbidden origin' });
      return;
    }

    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const pathname = url.pathname;

    // ------------------------------------------------------------------
    // API v1 Routes
    // ------------------------------------------------------------------
    if (pathname === '/api/v1/health' && method === 'GET') {
      sendJson(res, 200, {
        status: 'ok',
        version: '1.0.0',
        mockMode: this.isMockMode,
        deviceCount: this.manager.list().length,
        uptimeSeconds: Math.round(process.uptime()),
      });
      return;
    }

    if (pathname === '/api/v1/doctor' && method === 'GET') {
      sendJson(res, 200, {
        checks: runDoctorChecks(this.manager.list().length, this.isMockMode),
      });
      return;
    }

    if (pathname === '/api/v1/telemetry' && method === 'GET') {
      const vol = await this.telemetry.readMasterVolume();
      sendJson(res, 200, { ...this.telemetry.snapshot(), volume: vol.percent, muted: vol.muted });
      return;
    }

    if (pathname === '/api/v1/devices' && method === 'GET') {
      sendJson(res, 200, {
        devices: this.manager.list().map((d) => this.serializeDevice(d)),
      });
      return;
    }

    if (pathname === '/api/v1/settings' && method === 'GET') {
      sendJson(res, 200, this.db.getAppSettings());
      return;
    }

    if (pathname === '/api/v1/settings' && method === 'PATCH') {
      const parsed = AppSettingsPatchSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid settings payload', issues: parsed.error.issues });
        return;
      }
      const d = parsed.data;
      const patch = {
        ...(d.startOnSystemBoot !== undefined ? { startOnSystemBoot: d.startOnSystemBoot } : {}),
        ...(d.startMinimized !== undefined ? { startMinimized: d.startMinimized } : {}),
        ...(d.minimizeToTray !== undefined ? { minimizeToTray: d.minimizeToTray } : {}),
        ...(d.language !== undefined ? { language: d.language } : {}),
        ...(d.languageCode !== undefined ? { languageCode: d.languageCode } : {}),
        ...(d.yetiModeActive !== undefined ? { yetiModeActive: d.yetiModeActive } : {}),
        ...(d.defaultCustomDelayMs !== undefined
          ? { defaultCustomDelayMs: d.defaultCustomDelayMs }
          : {}),
        ...(d.savedPickerColors !== undefined ? { savedPickerColors: d.savedPickerColors } : {}),
      };
      const next = this.db.updateAppSettings(patch);
      sendJson(res, 200, next);
      return;
    }

    if (pathname === '/api/v1/macros' && method === 'GET') {
      sendJson(res, 200, { macros: this.db.listMacros() });
      return;
    }

    if (pathname === '/api/v1/macros' && method === 'POST') {
      const parsed = MacroSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid macro payload', issues: parsed.error.issues });
        return;
      }
      const saved = this.db.saveMacro(parsed.data);
      sendJson(res, 201, saved);
      return;
    }

    const macroDelMatch = /^\/api\/v1\/macros\/(\d+)$/.exec(pathname);
    if (macroDelMatch?.[1] !== undefined && method === 'DELETE') {
      const ok = this.db.deleteMacro(Number.parseInt(macroDelMatch[1], 10));
      sendJson(res, ok ? 200 : 404, { ok });
      return;
    }

    if (pathname === '/api/v1/import/windows-db' && method === 'POST') {
      const parsed = WindowsImportSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid import payload', issues: parsed.error.issues });
        return;
      }
      try {
        const summary = importWindowsBaseCampDb(this.db, parsed.data.sourcePath);
        sendJson(res, 200, summary);
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : 'Windows DB import failed';
        throw new HttpError(400, msg);
      }
      return;
    }

    // Device-scoped routes: /api/v1/devices/:id/...
    const devMatch = /^\/api\/v1\/devices\/([^/]+)(\/.*)?$/.exec(pathname);
    if (devMatch?.[1] !== undefined) {
      const deviceId = decodeURIComponent(devMatch[1]);
      const subPath = devMatch[2] ?? '';
      const driver = this.manager.get(deviceId);
      if (driver === undefined) {
        sendJson(res, 404, { error: `Device not found: ${deviceId}` });
        return;
      }
      await this.handleDeviceRoute(driver, subPath, method, url, req, res);
      return;
    }

    // Serve static UI bundle if configured
    if (this.uiDistPath !== undefined && method === 'GET') {
      this.serveStaticUi(pathname, res);
      return;
    }

    sendJson(res, 404, { error: 'Not found' });
  }

  private async handleDeviceRoute(
    driver: EverestKeyboardDriver,
    subPath: string,
    method: string,
    url: URL,
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> {
    const model = driver.capabilities.model;

    if (subPath === '' && method === 'GET') {
      sendJson(res, 200, this.serializeDevice(driver));
      return;
    }

    if (subPath === '/profiles' && method === 'GET') {
      sendJson(res, 200, { profiles: this.db.listProfiles(model) });
      return;
    }

    if (subPath === '/profiles' && method === 'POST') {
      const parsed = ProfileCreateSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid profile payload', issues: parsed.error.issues });
        return;
      }
      const created = this.db.createProfile(
        model,
        parsed.data.slotIndex,
        parsed.data.name,
        parsed.data.makeActive,
      );
      if (parsed.data.makeActive) {
        await driver.switchProfile(parsed.data.slotIndex);
      }
      sendJson(res, 201, created);
      return;
    }

    const switchMatch = /^\/profiles\/(\d+)\/activate$/.exec(subPath);
    if (switchMatch?.[1] !== undefined && method === 'POST') {
      const slot = Number.parseInt(switchMatch[1], 10);
      const prof = this.db.setActiveProfile(model, slot);
      if (prof === null) {
        sendJson(res, 404, { error: `Profile slot ${slot} not found` });
        return;
      }
      await driver.switchProfile(slot);
      this.broadcast({ type: 'device:profileChanged', deviceId: driver.id, profileIndex: slot });
      sendJson(res, 200, prof);
      return;
    }

    const profMatch = /^\/profiles\/(\d+)$/.exec(subPath);
    if (profMatch?.[1] !== undefined) {
      const profileId = Number.parseInt(profMatch[1], 10);
      if (method === 'PATCH') {
        const parsed = ProfileUpdateSchema.safeParse(await readJsonBody(req));
        if (!parsed.success) {
          sendJson(res, 400, { error: 'Invalid profile update', issues: parsed.error.issues });
          return;
        }
        const updated = this.db.updateProfile(profileId, parsed.data);
        if (updated === null) {
          sendJson(res, 404, { error: 'Profile not found' });
          return;
        }
        if (parsed.data.gameMode !== undefined) {
          await driver.setGameMode(parsed.data.gameMode);
        }
        sendJson(res, 200, updated);
        return;
      }
      if (method === 'DELETE') {
        const ok = this.db.deleteProfile(profileId);
        sendJson(res, ok ? 200 : 404, { ok });
        return;
      }
    }

    if (subPath === '/lighting' && method === 'GET') {
      const prof = this.db.getActiveProfile(model);
      sendJson(res, 200, { profileId: prof.id, effects: this.db.getLightingEffects(prof.id) });
      return;
    }

    if (subPath === '/lighting' && method === 'PUT') {
      const parsed = LightingEffectSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid lighting payload', issues: parsed.error.issues });
        return;
      }
      const cfg: LightingEffectConfig = {
        ...parsed.data,
        effectIndex: parsed.data.effectIndex as EffectIndex,
      };
      const prof = this.db.getActiveProfile(model);
      this.db.saveLightingEffect(prof.id, cfg);
      await driver.setEffect(cfg);
      this.broadcast({
        type: 'device:effectChanged',
        deviceId: driver.id,
        effectIndex: cfg.effectIndex,
      });
      sendJson(res, 200, { ok: true, effect: cfg });
      return;
    }

    if (subPath === '/lighting/custom' && method === 'PUT') {
      const parsed = CustomLedSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, {
          error: 'Invalid custom lighting payload',
          issues: parsed.error.issues,
        });
        return;
      }
      const prof = this.db.getActiveProfile(model);
      const customEffect: LightingEffectConfig = {
        effectIndex: 7,
        colorType: 0,
        speed: 50,
        brightness: parsed.data.brightness,
        direction: 0,
        colors: [
          { r: 0, g: 68, b: 255 },
          { r: 0, g: 148, b: 242 },
          { r: 239, g: 191, b: 23 },
        ],
        syncAcrossProfiles: false,
        syncAcrossDevices: false,
      };
      this.db.saveLightingEffect(prof.id, customEffect, JSON.stringify(parsed.data.entries));
      await driver.setCustomLighting(parsed.data.entries, parsed.data.brightness);
      sendJson(res, 200, { ok: true, count: parsed.data.entries.length });
      return;
    }

    if (subPath === '/lighting/edge-bar' && method === 'PUT') {
      const parsed = EdgeBarSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid edge bar payload', issues: parsed.error.issues });
        return;
      }
      await driver.setEdgeBar(parsed.data);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (subPath === '/keybindings' && method === 'GET') {
      const prof = this.db.getActiveProfile(model);
      const layerParam = url.searchParams.get('layer');
      const layer = layerParam === '3' ? 3 : layerParam === '1' ? 1 : undefined;
      sendJson(res, 200, { profileId: prof.id, bindings: this.db.getKeyBindings(prof.id, layer) });
      return;
    }

    if (subPath === '/keybindings' && method === 'PUT') {
      const parsed = KeyBindingUpsertSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid keybinding payload', issues: parsed.error.issues });
        return;
      }
      const prof = this.db.getActiveProfile(model);
      this.db.upsertKeyBinding({ profileId: prof.id, ...parsed.data });
      if (parsed.data.action.type === 'default') {
        await driver.remapKey(parsed.data.layer, parsed.data.dllKeyId, parsed.data.dllKeyId);
      } else if (parsed.data.action.type === 'disable') {
        await driver.remapKey(parsed.data.layer, parsed.data.dllKeyId, 0);
      } else if (parsed.data.action.type === 'key') {
        await driver.remapKey(parsed.data.layer, parsed.data.dllKeyId, parsed.data.action.hidCode);
      } else if (parsed.data.action.type === 'shortcut') {
        await driver.remapShortcutKey(
          parsed.data.dllKeyId,
          parsed.data.action.hidCode,
          parsed.data.action.modifierMask,
        );
      } else if (parsed.data.action.type === 'macro') {
        const macroAction = parsed.data.action;
        const macro = this.db.listMacros().find((m) => m.id === macroAction.macroId);
        if (macro !== undefined) {
          const repeatType =
            macro.playbackMode === 'once'
              ? 0
              : macro.playbackMode === 'while-held'
                ? 1
                : macro.playbackMode === 'toggle'
                  ? 2
                  : 3;
          await driver.uploadMacro(
            parsed.data.layer,
            parsed.data.dllKeyId,
            repeatType,
            macro.repeatCount,
            macro.events,
          );
        }
      }
      sendJson(res, 200, { ok: true });
      return;
    }

    const kbDelMatch = /^\/keybindings\/([13])\/(\d+)$/.exec(subPath);
    if (kbDelMatch?.[1] !== undefined && kbDelMatch[2] !== undefined && method === 'DELETE') {
      const layer = Number.parseInt(kbDelMatch[1], 10) === 3 ? 3 : 1;
      const keyId = Number.parseInt(kbDelMatch[2], 10);
      const prof = this.db.getActiveProfile(model);
      const existing = this.db.getKeyBindings(prof.id, layer).find((b) => b.keyId === keyId);
      const ok = this.db.deleteKeyBinding(prof.id, layer, keyId);
      if (ok && existing !== undefined) {
        await driver.remapKey(layer, existing.dllKeyId, existing.dllKeyId);
      }
      sendJson(res, ok ? 200 : 404, { ok });
      return;
    }

    if (subPath === '/dial' && method === 'GET') {
      sendJson(res, 200, this.db.getDisplayDialConfig());
      return;
    }

    if (subPath === '/dial' && method === 'PUT') {
      const parsed = DisplayDialSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid display dial payload', issues: parsed.error.issues });
        return;
      }
      this.db.saveDisplayDialConfig(parsed.data);
      await driver.setDialClock(new Date(), parsed.data.clock24Hour, parsed.data.clockStyle);
      sendJson(res, 200, parsed.data);
      return;
    }

    if (subPath === '/display-keys' && method === 'GET') {
      sendJson(res, 200, { icons: this.db.listDisplayKeyIcons() });
      return;
    }

    const dkMatch = /^\/display-keys\/([0-3])$/.exec(subPath);
    if (dkMatch?.[1] !== undefined && method === 'PUT') {
      const slot = Number.parseInt(dkMatch[1], 10);
      const parsed = DisplayKeyIconSchema.safeParse(await readJsonBody(req));
      if (!parsed.success) {
        sendJson(res, 400, { error: 'Invalid display key icon', issues: parsed.error.issues });
        return;
      }
      this.db.saveDisplayKeyIcon(slot, parsed.data.dataUrl, parsed.data.label);
      if (parsed.data.dataUrl === null) {
        await driver.resetDisplayKeyImage(slot);
      } else {
        const rgb565 =
          parsed.data.rgb565Base64 !== undefined && parsed.data.rgb565Base64 !== ''
            ? new Uint8Array(Buffer.from(parsed.data.rgb565Base64, 'base64'))
            : new Uint8Array(72 * 72 * 2);
        await driver.uploadDisplayKeyImage(slot, rgb565);
      }
      sendJson(res, 200, { ok: true, slot });
      return;
    }

    if (subPath === '/flash/save' && method === 'POST') {
      const prof = this.db.getActiveProfile(model);
      await driver.saveFlash(prof.slotIndex);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (subPath === '/flash/reset' && method === 'POST') {
      const prof = this.db.getActiveProfile(model);
      await driver.resetFlash(prof.slotIndex);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (subPath === '/flash/reset-keys' && method === 'POST') {
      const prof = this.db.getActiveProfile(model);
      await driver.resetKeys(prof.slotIndex);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (subPath === '/flash/reset-effects' && method === 'POST') {
      const prof = this.db.getActiveProfile(model);
      await driver.resetEffects(prof.slotIndex);
      sendJson(res, 200, { ok: true });
      return;
    }

    if (subPath === '/export' && method === 'GET') {
      const prof = this.db.getActiveProfile(model);
      sendJson(res, 200, {
        schemaVersion: 1,
        exportedAt: new Date().toISOString(),
        profile: prof,
        lighting: this.db.getLightingEffects(prof.id),
        keyBindings: this.db.getKeyBindings(prof.id),
        macros: this.db.listMacros(),
      });
      return;
    }

    sendJson(res, 404, { error: `Unknown device route: ${subPath}` });
  }

  private serveStaticUi(pathname: string, res: ServerResponse): void {
    if (this.uiDistPath === undefined) return;
    const root = path.resolve(this.uiDistPath);
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const candidate = path.resolve(root, rel);
    if (candidate !== root && !candidate.startsWith(root + path.sep)) {
      sendJson(res, 403, { error: 'Path traversal blocked' });
      return;
    }
    const target =
      fs.existsSync(candidate) && fs.statSync(candidate).isFile()
        ? candidate
        : path.join(root, 'index.html');
    if (!fs.existsSync(target)) {
      sendJson(res, 404, { error: 'UI bundle not built yet' });
      return;
    }
    const ext = path.extname(target).toLowerCase();
    const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
    res.writeHead(200, {
      'Content-Type': mime,
      'X-Content-Type-Options': 'nosniff',
    });
    fs.createReadStream(target).pipe(res);
  }
}

export function normalizeHex(raw: string): string {
  return formatHexColor(parseCssColor(raw));
}
