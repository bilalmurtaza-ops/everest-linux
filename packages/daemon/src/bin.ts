#!/usr/bin/env node
/**
 * Executable entry point for `everestd` (Mountain Everest Linux daemon).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EverestDeviceManager,
  LinuxHidrawTransport,
  MockEverest60Transport,
  MockEverestMaxTransport,
  type HidTransport,
} from '@everest-linux/hid';
import { EverestDatabase } from './db/database.js';
import { EverestDaemonServer } from './server.js';

function parseArgs(argv: readonly string[]): {
  mock: boolean;
  tcpPort: number | undefined;
  socketPath: string | undefined;
  serveUi: boolean;
  dbPath: string | undefined;
} {
  let mock = false;
  let tcpPort: number | undefined;
  let socketPath: string | undefined;
  let serveUi = false;
  let dbPath: string | undefined;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--mock') mock = true;
    else if (arg === '--serve-ui') serveUi = true;
    else if (arg === '--tcp' && argv[i + 1] !== undefined) {
      i += 1;
      const raw = argv[i];
      if (raw !== undefined) {
        const parts = raw.split(':');
        const portStr = raw.includes(':') ? (parts[1] ?? raw) : raw;
        tcpPort = Number.parseInt(portStr, 10);
      }
    } else if (arg === '--socket' && argv[i + 1] !== undefined) {
      i += 1;
      socketPath = argv[i];
    } else if (arg === '--db' && argv[i + 1] !== undefined) {
      i += 1;
      dbPath = argv[i];
    }
  }

  if (tcpPort === undefined && socketPath === undefined) {
    if (process.platform === 'linux') {
      const rt =
        process.env['XDG_RUNTIME_DIR'] ??
        path.join(os.tmpdir(), `everest-${process.getuid?.() ?? 0}`);
      socketPath = path.join(rt, 'everest-linux', 'everestd.sock');
      tcpPort = 13488;
    } else {
      tcpPort = 13488;
    }
  }

  return { mock, tcpPort, socketPath, serveUi, dbPath };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const db = new EverestDatabase(args.dbPath);

  const transports: HidTransport[] = args.mock
    ? [new MockEverest60Transport('ansi'), new MockEverestMaxTransport()]
    : [new LinuxHidrawTransport()];

  const manager = new EverestDeviceManager(transports, {
    isMock: args.mock,
    fastTimings: args.mock,
  });

  await manager.scan();
  if (!args.mock) {
    manager.startHotplugWatch();
  }

  const here = path.dirname(fileURLToPath(import.meta.url));
  const uiCandidates = [path.resolve(here, '../../ui/dist'), path.resolve(here, '../ui/dist')];
  const uiDistPath = args.serveUi ? uiCandidates.find((p) => fs.existsSync(p)) : undefined;

  const server = new EverestDaemonServer({
    db,
    deviceManager: manager,
    isMockMode: args.mock,
    socketPath: args.socketPath,
    tcpPort: args.tcpPort,
    uiDistPath,
  });

  await server.start();

  const endpoint =
    server.port !== null ? `http://127.0.0.1:${server.port}` : (args.socketPath ?? 'unknown');
  process.stdout.write(
    `everestd listening on ${endpoint} (mock=${args.mock}, devices=${manager.list().length})\n`,
  );

  const shutdown = async (): Promise<void> => {
    await server.stop();
    await manager.shutdown();
    db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

void main().catch((err: unknown) => {
  process.stderr.write(`everestd fatal: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
