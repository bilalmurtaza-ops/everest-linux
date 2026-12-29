import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { parseArgs, runCli } from '../src/cli.js';
import { resolveDaemonEndpoint } from '../src/client.js';

describe('everest-ctl argument parser & endpoint resolution', () => {
  it('parses positional arguments, value flags, and boolean flags', () => {
    const parsed = parseArgs([
      'lighting',
      'set',
      'wave',
      '--color',
      '#0094f2',
      '--brightness=75',
      '--json',
    ]);
    expect(parsed.positionals).toEqual(['lighting', 'set', 'wave']);
    expect(parsed.flags.get('color')).toBe('#0094f2');
    expect(parsed.flags.get('brightness')).toBe('75');
    expect(parsed.flags.get('json')).toBe(true);
  });

  it('resolves explicit HTTP and unix socket daemon endpoints', () => {
    expect(resolveDaemonEndpoint({ baseUrl: 'http://127.0.0.1:14000' })).toEqual({
      kind: 'tcp',
      host: '127.0.0.1',
      port: 14000,
      basePath: '',
    });
    expect(
      resolveDaemonEndpoint({ baseUrl: 'unix:///run/user/1000/everest-linux/everestd.sock' }),
    ).toEqual({
      kind: 'unix',
      socketPath: '/run/user/1000/everest-linux/everestd.sock',
      basePath: '',
    });
  });
});

describe('everest-ctl commands against stub HTTP server', () => {
  let server: http.Server | null = null;

  afterEach(async () => {
    if (server !== null) {
      await new Promise<void>((resolve) => server?.close(() => resolve()));
      server = null;
    }
  });

  it('prints status, switches lighting, and handles errors cleanly in JSON mode', async () => {
    const received: { method: string; url: string; body: unknown }[] = [];
    server = http.createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        received.push({
          method: req.method ?? '',
          url: req.url ?? '',
          body: text ? (JSON.parse(text) as unknown) : undefined,
        });
        res.setHeader('Content-Type', 'application/json');
        if (req.url === '/api/v1/health') {
          res.end(
            JSON.stringify({
              status: 'ok',
              version: '1.0.0',
              mockMode: true,
              deviceCount: 1,
              uptimeSeconds: 4,
            }),
          );
          return;
        }
        if (req.url === '/api/v1/devices') {
          res.end(
            JSON.stringify({
              devices: [
                {
                  id: 'mock-ev60',
                  model: 'everest-60-ansi',
                  displayName: 'Mountain Everest 60 (ANSI)',
                  protocolFamily: 'everest60-sonix',
                  firmwareVersion: 'v1.05',
                  connected: true,
                  isMock: true,
                  capabilities: { hasDisplayDial: false, ledCount: 192 },
                  activeProfile: {
                    id: 1,
                    slotIndex: 0,
                    name: 'Default',
                    gameMode: {
                      enabled: false,
                      disableWin: true,
                      disableAltTab: false,
                      disableAltF4: false,
                      disableShiftTab: false,
                    },
                  },
                },
              ],
            }),
          );
          return;
        }
        res.end(JSON.stringify({ ok: true }));
      });
    });

    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    const addr = server.address();
    if (addr === null || typeof addr === 'string') throw new Error('Expected TCP address');
    const url = `http://127.0.0.1:${addr.port}`;

    let out = '';
    let err = '';
    const io = {
      stdout: (t: string) => {
        out += t;
      },
      stderr: (t: string) => {
        err += t;
      },
    };

    const statusCode = await runCli(['--url', url, '--json', 'status'], io);
    expect(statusCode).toBe(0);
    expect(err).toBe('');
    expect((JSON.parse(out) as { devices: unknown[] }).devices).toHaveLength(1);

    out = '';
    const lightCode = await runCli(
      [
        '--url',
        url,
        '--json',
        'lighting',
        'set',
        'breathing',
        '--color',
        '#efbf17',
        '--brightness',
        '80',
      ],
      io,
    );
    expect(lightCode).toBe(0);
    const putReq = received.find((r) => r.method === 'PUT' && r.url.endsWith('/lighting'));
    expect(putReq).toBeDefined();
    expect(putReq?.body).toMatchObject({
      effectIndex: 4,
      brightness: 80,
      colors: [
        { r: 239, g: 191, b: 23 },
        { r: 0, g: 148, b: 242 },
        { r: 239, g: 191, b: 23 },
      ],
    });

    const badCode = await runCli(['--url', url, '--json', 'lighting', 'set', 'nonexistent'], io);
    expect(badCode).toBe(1);
    expect(err).toContain('Unknown effect');

    // Exercise additional CLI subcommands
    out = '';
    expect(await runCli(['--url', url, 'profile', 'list'], io)).toBe(1); // stub returns empty object
    expect(await runCli(['--url', url, '--json', 'custom-rgb', 'set', '5', '#0094f2'], io)).toBe(0);
    expect(await runCli(['--url', url, '--json', 'custom-rgb', 'fill', '#efbf17'], io)).toBe(0);
    expect(
      await runCli(['--url', url, '--json', 'game-mode', 'on', '--disable-win', 'on'], io),
    ).toBe(0);
    expect(await runCli(['--url', url, '--json', 'flash', 'save'], io)).toBe(0);
    expect(await runCli(['--url', url, '--json', 'flash', 'reset'], io)).toBe(0);
    expect(await runCli(['--url', url, '--json', 'dial', 'clock-format', '24', 'analog'], io)).toBe(
      0,
    );
    expect(await runCli(['--url', url, '--json', 'dial', 'mode', 'cpu-bad', 'on'], io)).toBe(1);
    expect(await runCli(['--help'], io)).toBe(0);
  });
});
