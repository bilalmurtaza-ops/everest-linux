import { describe, expect, it, vi } from 'vitest';
import { EffectIndex, encodeRgbaToRgb565 } from '@everest-linux/protocol';
import {
  DeviceDisconnectedError,
  EpochCommandQueue,
  EverestDeviceManager,
  MockEverest60Transport,
  MockEverestMaxTransport,
} from '@everest-linux/hid';

describe('@everest-linux/hid — EpochCommandQueue safety & concurrency', () => {
  it('executes 50 concurrent operations strictly in FIFO order', async () => {
    const queue = new EpochCommandQueue();
    const order: number[] = [];
    const promises = Array.from({ length: 50 }, (_, i) =>
      queue.enqueue(async () => {
        order.push(i);
        return i;
      }),
    );
    const results = await Promise.all(promises);
    expect(results).toEqual(Array.from({ length: 50 }, (_, i) => i));
    expect(order).toEqual(Array.from({ length: 50 }, (_, i) => i));
  });

  it('rejects stale queued operations cleanly on epoch invalidation (disconnect)', async () => {
    const queue = new EpochCommandQueue();
    queue.pause();
    const p1 = queue.enqueue(async () => 'never');
    const p2 = queue.enqueue(async () => 'also-never');
    expect(queue.pendingCount).toBe(2);
    queue.invalidate('USB unplugged');
    await expect(p1).rejects.toBeInstanceOf(DeviceDisconnectedError);
    await expect(p2).rejects.toBeInstanceOf(DeviceDisconnectedError);
    expect(queue.pendingCount).toBe(0);
    queue.resume();
    expect(await queue.enqueue(async () => 'recovered')).toBe('recovered');
  });
});

describe('@everest-linux/hid — EverestDeviceManager & Mock MCUs', () => {
  it('discovers and controls Everest 60 and Everest Max simultaneously', async () => {
    const mock60 = new MockEverest60Transport('ansi');
    const mockMax = new MockEverestMaxTransport();
    const manager = new EverestDeviceManager([mock60, mockMax], {
      isMock: true,
      fastTimings: true,
      pollIntervalMs: 0,
    });

    const added: string[] = [];
    manager.on('deviceAdded', (d) => added.push(d.capabilities.model));

    await manager.scan();
    expect(added).toEqual(['everest-60-ansi', 'everest-max']);
    expect(manager.list().length).toBe(2);

    const ev60 = manager.list().find((d) => d.capabilities.model === 'everest-60-ansi')!;
    const evMax = manager.list().find((d) => d.capabilities.model === 'everest-max')!;

    // Everest 60 transient EPIPE retry recovery
    mock60.injectTransientErrors(2);
    await ev60.setEffect({
      effectIndex: EffectIndex.Breathing,
      colorType: 0,
      speed: 60,
      brightness: 80,
      direction: 0,
      colors: [
        { r: 0, g: 68, b: 255 },
        { r: 0, g: 0, b: 0 },
        { r: 0, g: 0, b: 0 },
      ],
      syncAcrossProfiles: false,
      syncAcrossDevices: false,
    });
    expect(mock60.activeEffect).toBe(EffectIndex.Breathing);

    // Everest 60 custom LEDs + live color readback
    await ev60.setCustomLighting([{ matrixIndex: 10, color: { r: 255, g: 128, b: 0 } }], 100);
    const live = await ev60.readLiveColors();
    expect(live.length).toBe(192);
    expect(live[10]).toEqual({ r: 255, g: 128, b: 0 });

    // Everest 60 hardware profile switch & key callback events
    const profSpy = vi.fn();
    const cbSpy = vi.fn();
    ev60.on('profileChanged', profSpy);
    ev60.on('keyCallback', cbSpy);
    mock60.simulateHardwareProfileSwitch(3);
    mock60.injectKeyCallback(0x1e, true);
    await (ev60 as unknown as { pollOnce(): Promise<void> }).pollOnce();
    expect(profSpy).toHaveBeenCalledWith(3);
    expect(cbSpy).toHaveBeenCalledWith({ keyCode: 0x1e, isPressed: true });

    // Everest Max GSPY 0xFB busy retry + Display Dial + 4 OLED Display Keys + Edge Bar
    mockMax.injectBusyResponses(2);
    await evMax.setDialVolume(65, false);
    expect(mockMax.lastVolume).toBe(65);
    await evMax.setDialPcMetric('cpu', 72);
    expect(mockMax.lastPcMetrics.get(1)).toBe(72);
    await evMax.setDialEq([10, 30, 50, 70, 90]);
    expect(mockMax.lastEqBands.slice(0, 5)).toEqual([10, 30, 50, 70, 90]);
    await evMax.setEdgeBar({
      mode: 'static',
      brightness: 100,
      speed: 50,
      direction: 0,
      colors: [{ r: 0, g: 148, b: 242 }],
    });
    expect(mockMax.edgeBarUpdates).toBe(1);
    const rgb565 = encodeRgbaToRgb565(new Uint8Array(72 * 72 * 4).fill(255), 72, 72);
    await evMax.uploadDisplayKeyImage(0, rgb565);
    expect(mockMax.displayKeyUploads).toBe(1);

    // Hotplug removal
    mock60.pluggedIn = false;
    const removed: string[] = [];
    manager.on('deviceRemoved', (id) => removed.push(id));
    await manager.scan();
    expect(removed).toContain(ev60.id);
    expect(manager.list().length).toBe(1);

    await manager.shutdown();
    expect(manager.list().length).toBe(0);
  });
});
