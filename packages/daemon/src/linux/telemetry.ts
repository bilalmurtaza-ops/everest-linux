/**
 * Live Linux hardware telemetry reader feeding the Mountain Everest Max
 * Media Dock Display Dial (`PC Info` & `Volume` modes).
 *
 * Uses `/proc/stat`, `/proc/meminfo`, `/sys/class/drm`, `/proc/net/dev`,
 * and PipeWire `wpctl` (with PulseAudio `pactl` fallback).
 */

import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { promisify } from 'node:util';
import type { PcTelemetryData } from '@everest-linux/protocol';

const execFileAsync = promisify(execFile);

interface CpuSnapshot {
  readonly idle: number;
  readonly total: number;
}

export class LinuxTelemetryReader {
  private prevCpu: CpuSnapshot | null = null;
  private prevNetBytes: number | null = null;
  private prevNetTime = 0;

  public readCpuPercent(): number {
    if (process.platform !== 'linux') return 0;
    try {
      const line = fs.readFileSync('/proc/stat', 'utf8').split('\n')[0] ?? '';
      const parts = line
        .trim()
        .split(/\s+/)
        .slice(1)
        .map((n) => Number.parseInt(n, 10));
      if (parts.length < 4 || parts.some((n) => Number.isNaN(n))) return 0;
      const idle = (parts[3] ?? 0) + (parts[4] ?? 0);
      const total = parts.reduce((a, b) => a + b, 0);
      const prev = this.prevCpu;
      this.prevCpu = { idle, total };
      if (prev === null || total <= prev.total) return 0;
      const busy = 1 - (idle - prev.idle) / (total - prev.total);
      return Math.max(0, Math.min(100, Math.round(busy * 100)));
    } catch {
      return 0;
    }
  }

  public readRamPercent(): number {
    if (process.platform !== 'linux') return 0;
    try {
      const text = fs.readFileSync('/proc/meminfo', 'utf8');
      const totalMatch = /^MemTotal:\s+(\d+)/m.exec(text);
      const availMatch = /^MemAvailable:\s+(\d+)/m.exec(text);
      const total = totalMatch?.[1] ? Number.parseInt(totalMatch[1], 10) : 0;
      const avail = availMatch?.[1] ? Number.parseInt(availMatch[1], 10) : 0;
      if (total <= 0) return 0;
      return Math.max(0, Math.min(100, Math.round(((total - avail) / total) * 100)));
    } catch {
      return 0;
    }
  }

  public readGpuPercent(): number {
    if (process.platform !== 'linux') return 0;
    try {
      const cards = fs.readdirSync('/sys/class/drm').filter((n) => /^card\d+$/.test(n));
      for (const card of cards) {
        const busyPath = `/sys/class/drm/${card}/device/gpu_busy_percent`;
        if (fs.existsSync(busyPath)) {
          const val = Number.parseInt(fs.readFileSync(busyPath, 'utf8').trim(), 10);
          if (!Number.isNaN(val)) return Math.max(0, Math.min(100, val));
        }
      }
    } catch {
      // GPU busy sysfs not exposed on all drivers
    }
    return 0;
  }

  public readNetworkKbps(): number {
    if (process.platform !== 'linux') return 0;
    try {
      const lines = fs.readFileSync('/proc/net/dev', 'utf8').split('\n').slice(2);
      let totalBytes = 0;
      for (const line of lines) {
        const trimmed = line.trim();
        if (trimmed === '' || trimmed.startsWith('lo:')) continue;
        const afterColon = trimmed.split(':')[1];
        if (!afterColon) continue;
        const cols = afterColon.trim().split(/\s+/);
        const rx = Number.parseInt(cols[0] ?? '0', 10);
        const tx = Number.parseInt(cols[8] ?? '0', 10);
        if (!Number.isNaN(rx) && !Number.isNaN(tx)) {
          totalBytes += rx + tx;
        }
      }
      const now = Date.now();
      const prevBytes = this.prevNetBytes;
      const prevTime = this.prevNetTime;
      this.prevNetBytes = totalBytes;
      this.prevNetTime = now;
      if (prevBytes === null || now <= prevTime) return 0;
      const dtSec = (now - prevTime) / 1000;
      return Math.max(0, Math.round((totalBytes - prevBytes) / dtSec / 1024));
    } catch {
      return 0;
    }
  }

  public readDiskPercent(): number {
    if (process.platform !== 'linux') return 0;
    try {
      const st = fs.statfsSync('/');
      if (st.blocks <= 0) return 0;
      const used = st.blocks - st.bavail;
      return Math.max(0, Math.min(100, Math.round((used / st.blocks) * 100)));
    } catch {
      return 0;
    }
  }

  public async readMasterVolume(): Promise<{ percent: number; muted: boolean }> {
    if (process.platform !== 'linux') {
      return { percent: 50, muted: false };
    }
    try {
      const { stdout } = await execFileAsync('wpctl', ['get-volume', '@DEFAULT_AUDIO_SINK@'], {
        timeout: 1500,
      });
      const match = /Volume:\s*([0-9.]+)/i.exec(stdout);
      const val = match?.[1] ? Number.parseFloat(match[1]) : 0.5;
      return {
        percent: Math.max(0, Math.min(100, Math.round(val * 100))),
        muted: stdout.includes('[MUTED]'),
      };
    } catch {
      // Fallback to PulseAudio pactl when PipeWire wpctl is unavailable
    }
    try {
      const [volRes, muteRes] = await Promise.all([
        execFileAsync('pactl', ['get-sink-volume', '@DEFAULT_SINK@'], { timeout: 1500 }),
        execFileAsync('pactl', ['get-sink-mute', '@DEFAULT_SINK@'], { timeout: 1500 }),
      ]);
      const match = /(\d+)%/.exec(volRes.stdout);
      const pct = match?.[1] ? Number.parseInt(match[1], 10) : 50;
      return {
        percent: Math.max(0, Math.min(100, pct)),
        muted: /yes/i.test(muteRes.stdout),
      };
    } catch {
      return { percent: 50, muted: false };
    }
  }

  public snapshot(): PcTelemetryData {
    return {
      cpuPercent: this.readCpuPercent(),
      gpuPercent: this.readGpuPercent(),
      ramPercent: this.readRamPercent(),
      diskPercent: this.readDiskPercent(),
      netKbps: this.readNetworkKbps(),
    };
  }
}
