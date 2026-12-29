/**
 * `everest-ctl doctor` environment and Ubuntu permission diagnostics.
 */

import fs from 'node:fs';
import os from 'node:os';

export interface DoctorCheck {
  readonly id: string;
  readonly label: string;
  readonly status: 'ok' | 'warn' | 'error';
  readonly detail: string;
  readonly fix?: string | undefined;
}

export function runDoctorChecks(connectedCount: number, isMockMode: boolean): DoctorCheck[] {
  const checks: DoctorCheck[] = [];

  checks.push({
    id: 'platform',
    label: 'Operating System',
    status: process.platform === 'linux' ? 'ok' : 'warn',
    detail: `${os.platform()} ${os.release()} (${os.arch()})`,
    ...(process.platform !== 'linux'
      ? { fix: 'Hardware hidraw control targets Ubuntu/Linux; mock mode works cross-platform.' }
      : {}),
  });

  checks.push({
    id: 'node-version',
    label: 'Node.js Runtime',
    status: 'ok',
    detail: `Node ${process.version} (built-in node:sqlite available)`,
  });

  if (process.platform === 'linux') {
    const udevPath = '/etc/udev/rules.d/99-mountain-everest.rules';
    const hasUdev = fs.existsSync(udevPath);
    checks.push({
      id: 'udev-rule',
      label: 'udev Rules (3282:0001 / 0005 / 0006)',
      status: hasUdev ? 'ok' : isMockMode ? 'warn' : 'error',
      detail: hasUdev
        ? `Installed at ${udevPath}`
        : isMockMode
          ? 'Missing udev rule file (optional in mock mode)'
          : 'Missing udev rule file',
      ...(hasUdev
        ? {}
        : {
            fix: 'sudo cp packaging/ubuntu/99-mountain-everest.rules /etc/udev/rules.d/ && sudo udevadm control --reload-rules && sudo udevadm trigger',
          }),
    });

    const hasUinput = fs.existsSync('/dev/uinput');
    let uinputWritable = false;
    if (hasUinput) {
      try {
        fs.accessSync('/dev/uinput', fs.constants.W_OK);
        uinputWritable = true;
      } catch {
        uinputWritable = false;
      }
    }
    checks.push({
      id: 'uinput',
      label: 'Software Macro Playback (/dev/uinput)',
      status: uinputWritable ? 'ok' : 'warn',
      detail: uinputWritable
        ? 'Writable (Wayland + X11 macro playback ready)'
        : 'Not writable (needed only for software macro playback)',
      ...(uinputWritable ? {} : { fix: 'sudo usermod -aG input $USER && newgrp input' }),
    });
  } else {
    checks.push({
      id: 'udev-rule',
      label: 'udev Rules',
      status: 'warn',
      detail: 'Skipped on non-Linux host',
    });
  }

  checks.push({
    id: 'devices',
    label: 'Connected Everest Keyboards',
    status: connectedCount > 0 ? 'ok' : 'warn',
    detail: isMockMode
      ? `${connectedCount} virtual emulator device(s) active (mock mode)`
      : `${connectedCount} physical keyboard(s) detected`,
    ...(connectedCount === 0
      ? { fix: 'Plug in a Mountain Everest keyboard or start everestd with --mock' }
      : {}),
  });

  return checks;
}
