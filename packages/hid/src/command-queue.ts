/**
 * Epoch-guarded single-writer FIFO command queue.
 *
 * Eliminates the exact race conditions and null-handle crashes observed in
 * Windows Base Camp's native DLLs:
 * - Every USB transaction runs strictly sequentially (no interleaved reports).
 * - Disconnecting or suspending atomically increments `epoch`, causing stale
 *   queued operations to reject cleanly with `DeviceDisconnectedError` without
 *   ever touching a closed file descriptor.
 * - Transient I/O failures (`EAGAIN`, `EPIPE`, GSPY `0xFB` busy) retry with
 *   bounded exponential backoff.
 */

import { HidTransportError } from './transport.js';

export class DeviceDisconnectedError extends Error {
  public constructor(message = 'Device disconnected or suspended during transaction') {
    super(message);
    this.name = 'DeviceDisconnectedError';
  }
}

export interface QueueTaskOptions {
  /** Minimum delay (ms) after executing the operation before the next op runs. */
  readonly settleMs?: number | undefined;
  /** Maximum retries on retryable errors. Default `2`. */
  readonly maxRetries?: number | undefined;
  /** Per-operation timeout (ms). Default `4000`. */
  readonly timeoutMs?: number | undefined;
}

interface QueuedEntry {
  readonly epoch: number;
  readonly run: () => Promise<void>;
  readonly reject: (reason: Error) => void;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function withTimeout<T>(promise: Promise<T>, timeoutMs: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(
        new HidTransportError(`HID operation timed out after ${timeoutMs}ms`, { retryable: true }),
      );
    }, timeoutMs);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err: unknown) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}

export class EpochCommandQueue {
  private epoch = 0;
  private paused = false;
  private draining = false;
  private readonly queue: QueuedEntry[] = [];
  private pauseWaiters: (() => void)[] = [];

  public get currentEpoch(): number {
    return this.epoch;
  }

  public get pendingCount(): number {
    return this.queue.length;
  }

  public get isPaused(): boolean {
    return this.paused;
  }

  /**
   * Atomically advance the epoch and reject all queued work from prior epochs.
   * Call on USB unplug, close, or system suspend.
   */
  public invalidate(reason = 'Device session invalidated'): void {
    this.epoch += 1;
    while (this.queue.length > 0) {
      const entry = this.queue.shift();
      entry?.reject(new DeviceDisconnectedError(reason));
    }
  }

  /** Temporarily pause draining (e.g. during firmware suspend transition). */
  public pause(): void {
    this.paused = true;
  }

  /** Resume draining paused queue entries. */
  public resume(): void {
    if (!this.paused) return;
    this.paused = false;
    const waiters = this.pauseWaiters;
    this.pauseWaiters = [];
    for (const wake of waiters) {
      wake();
    }
    void this.drain();
  }

  /**
   * Enqueue an async hardware operation bound to the current epoch.
   */
  public enqueue<T>(fn: () => Promise<T>, options?: QueueTaskOptions): Promise<T> {
    const capturedEpoch = this.epoch;
    const settleMs = options?.settleMs ?? 0;
    const maxRetries = options?.maxRetries ?? 2;
    const timeoutMs = options?.timeoutMs ?? 4000;

    return new Promise<T>((resolve, reject) => {
      const entry: QueuedEntry = {
        epoch: capturedEpoch,
        reject: (err) => reject(err),
        run: async () => {
          if (this.epoch !== capturedEpoch) {
            reject(new DeviceDisconnectedError());
            return;
          }
          let attempt = 0;
          for (;;) {
            if (this.epoch !== capturedEpoch) {
              reject(new DeviceDisconnectedError());
              return;
            }
            try {
              const result = await withTimeout(fn(), timeoutMs);
              if (settleMs > 0 && this.epoch === capturedEpoch) {
                await delay(settleMs);
              }
              resolve(result);
              return;
            } catch (err: unknown) {
              if (this.epoch !== capturedEpoch) {
                reject(new DeviceDisconnectedError());
                return;
              }
              const isRetryable =
                err instanceof HidTransportError && err.retryable && !err.disconnected;
              if (isRetryable && attempt < maxRetries) {
                attempt += 1;
                await delay(15 * Math.pow(2, attempt - 1));
                continue;
              }
              reject(err instanceof Error ? err : new Error(String(err)));
              return;
            }
          }
        },
      };
      this.queue.push(entry);
      void this.drain();
    });
  }

  private async waitIfPaused(): Promise<void> {
    if (!this.paused) return;
    await new Promise<void>((resolve) => {
      this.pauseWaiters.push(resolve);
    });
  }

  private async drain(): Promise<void> {
    if (this.draining) return;
    this.draining = true;
    try {
      while (this.queue.length > 0) {
        await this.waitIfPaused();
        const entry = this.queue.shift();
        if (entry === undefined) break;
        if (entry.epoch !== this.epoch) {
          entry.reject(new DeviceDisconnectedError());
          continue;
        }
        await entry.run();
      }
    } finally {
      this.draining = false;
    }
  }
}
