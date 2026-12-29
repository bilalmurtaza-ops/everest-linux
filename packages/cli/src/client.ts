/**
 * Lightweight zero-dependency HTTP/Unix-socket client for `everestd`.
 *
 * Resolution order:
 * 1. Explicit `baseUrl` / `socketPath` options
 * 2. `EVEREST_DAEMON_URL` environment variable (`http://127.0.0.1:13488` or `unix:///path/to.sock`)
 * 3. Linux default Unix socket `$XDG_RUNTIME_DIR/everest-linux/everestd.sock` (if present)
 * 4. Loopback fallback `http://127.0.0.1:13488`
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

export interface DaemonClientOptions {
  readonly baseUrl?: string | undefined;
  readonly socketPath?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

export class DaemonClientError extends Error {
  public readonly statusCode: number;

  public constructor(statusCode: number, message: string) {
    super(message);
    this.name = 'DaemonClientError';
    this.statusCode = statusCode;
  }
}

export interface EndpointConfig {
  readonly kind: 'unix' | 'tcp';
  readonly socketPath?: string | undefined;
  readonly host?: string | undefined;
  readonly port?: number | undefined;
  readonly basePath: string;
}

export function resolveDaemonEndpoint(options: DaemonClientOptions = {}): EndpointConfig {
  if (options.socketPath !== undefined && options.socketPath !== '') {
    return { kind: 'unix', socketPath: options.socketPath, basePath: '' };
  }

  const rawUrl = options.baseUrl ?? process.env['EVEREST_DAEMON_URL'];
  if (rawUrl !== undefined && rawUrl.trim() !== '') {
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith('unix://')) {
      return { kind: 'unix', socketPath: trimmed.slice('unix://'.length), basePath: '' };
    }
    const parsed = new URL(trimmed);
    return {
      kind: 'tcp',
      host: parsed.hostname,
      port:
        parsed.port !== ''
          ? Number.parseInt(parsed.port, 10)
          : parsed.protocol === 'https:'
            ? 443
            : 80,
      basePath: parsed.pathname === '/' ? '' : parsed.pathname.replace(/\/+$/, ''),
    };
  }

  if (process.platform !== 'win32') {
    const runtimeDir = process.env['XDG_RUNTIME_DIR'];
    if (runtimeDir !== undefined && runtimeDir !== '') {
      const candidate = path.join(runtimeDir, 'everest-linux', 'everestd.sock');
      if (fs.existsSync(candidate)) {
        return { kind: 'unix', socketPath: candidate, basePath: '' };
      }
    }
  }

  return { kind: 'tcp', host: '127.0.0.1', port: 13488, basePath: '' };
}

export class EverestDaemonClient {
  private readonly endpoint: EndpointConfig;
  private readonly timeoutMs: number;

  public constructor(options: DaemonClientOptions = {}) {
    this.endpoint = resolveDaemonEndpoint(options);
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  public describeEndpoint(): string {
    if (this.endpoint.kind === 'unix') {
      return `unix://${this.endpoint.socketPath ?? ''}`;
    }
    return `http://${this.endpoint.host ?? '127.0.0.1'}:${this.endpoint.port ?? 13488}${this.endpoint.basePath}`;
  }

  public async request<T = unknown>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    apiPath: string,
    body?: unknown,
  ): Promise<T> {
    const payload = body !== undefined ? JSON.stringify(body) : undefined;
    const reqPath = `${this.endpoint.basePath}${apiPath}`;
    const headers: Record<string, string> = {
      Accept: 'application/json',
    };
    if (payload !== undefined) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = String(Buffer.byteLength(payload, 'utf8'));
    }

    const requestOptions: http.RequestOptions =
      this.endpoint.kind === 'unix'
        ? {
            socketPath: this.endpoint.socketPath,
            path: reqPath,
            method,
            headers,
            timeout: this.timeoutMs,
          }
        : {
            host: this.endpoint.host,
            port: this.endpoint.port,
            path: reqPath,
            method,
            headers,
            timeout: this.timeoutMs,
          };

    return new Promise<T>((resolve, reject) => {
      const req = http.request(requestOptions, (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => {
          chunks.push(chunk);
        });
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          const status = res.statusCode ?? 0;
          let parsed: unknown = null;
          if (text.trim() !== '') {
            try {
              parsed = JSON.parse(text) as unknown;
            } catch {
              if (status >= 200 && status < 300) {
                reject(
                  new DaemonClientError(
                    status,
                    `Invalid JSON response from daemon: ${text.slice(0, 120)}`,
                  ),
                );
                return;
              }
            }
          }
          if (status < 200 || status >= 300) {
            const errObj =
              parsed !== null && typeof parsed === 'object' && 'error' in parsed
                ? (parsed as { error: string }).error
                : `HTTP ${status}`;
            reject(new DaemonClientError(status, errObj));
            return;
          }
          resolve(parsed as T);
        });
      });

      req.on('timeout', () => {
        req.destroy(
          new DaemonClientError(
            0,
            `Request timed out after ${this.timeoutMs}ms (${this.describeEndpoint()})`,
          ),
        );
      });

      req.on('error', (err) => {
        if (err instanceof DaemonClientError) {
          reject(err);
          return;
        }
        reject(
          new DaemonClientError(
            0,
            `Failed to connect to everestd at ${this.describeEndpoint()}: ${err.message}`,
          ),
        );
      });

      if (payload !== undefined) {
        req.write(payload);
      }
      req.end();
    });
  }

  public get<T = unknown>(apiPath: string): Promise<T> {
    return this.request<T>('GET', apiPath);
  }

  public post<T = unknown>(apiPath: string, body?: unknown): Promise<T> {
    return this.request<T>('POST', apiPath, body);
  }

  public put<T = unknown>(apiPath: string, body?: unknown): Promise<T> {
    return this.request<T>('PUT', apiPath, body);
  }

  public patch<T = unknown>(apiPath: string, body?: unknown): Promise<T> {
    return this.request<T>('PATCH', apiPath, body);
  }
}
