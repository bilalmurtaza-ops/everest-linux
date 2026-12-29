/**
 * systemd-logind D-Bus sleep/resume & session lock watcher.
 * Gracefully no-ops when running outside Linux or when `gdbus` is unavailable.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';

export interface PowerMonitorEvents {
  prepareForSleep: [sleeping: boolean];
  sessionLocked: [locked: boolean];
}

export class PowerMonitor extends EventEmitter<PowerMonitorEvents> {
  private proc: ChildProcess | null = null;

  public start(): void {
    if (process.platform !== 'linux' || this.proc !== null) return;
    try {
      this.proc = spawn(
        'gdbus',
        [
          'monitor',
          '--system',
          '--dest',
          'org.freedesktop.login1',
          '--object-path',
          '/org/freedesktop/login1',
        ],
        { stdio: ['ignore', 'pipe', 'ignore'] },
      );
      this.proc.stdout?.on('data', (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        if (text.includes('PrepareForSleep (true)')) {
          this.emit('prepareForSleep', true);
        } else if (text.includes('PrepareForSleep (false)')) {
          this.emit('prepareForSleep', false);
        }
      });
      this.proc.on('error', () => {
        this.proc = null;
      });
      this.proc.on('exit', () => {
        this.proc = null;
      });
    } catch {
      this.proc = null;
    }
  }

  public stop(): void {
    if (this.proc !== null) {
      this.proc.kill('SIGTERM');
      this.proc = null;
    }
  }
}
