import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { desktopConfigPath } from '../src/cli/desktop_config.js';
import * as os from 'node:os';

const ENV = 'CADENCE_DESKTOP_CONFIG_PATH';
const HOME = '/home/testuser';

vi.mock('node:os', () => ({
  homedir: vi.fn(() => HOME),
  platform: vi.fn(() => 'linux'),
}));

const mocked = vi.mocked(os);

describe('desktopConfigPath', () => {
  beforeEach(() => {
    delete process.env[ENV];
    delete process.env.APPDATA;
  });

  afterEach(() => {
    delete process.env[ENV];
    delete process.env.APPDATA;
    vi.clearAllMocks();
  });

  it('honors CADENCE_DESKTOP_CONFIG_PATH when set', () => {
    process.env[ENV] = '/tmp/fake/claude_desktop_config.json';
    expect(desktopConfigPath()).toBe('/tmp/fake/claude_desktop_config.json');
  });

  it('returns the macOS path on darwin', () => {
    mocked.platform.mockReturnValue('darwin');
    expect(desktopConfigPath()).toBe(
      '/home/testuser/Library/Application Support/Claude/claude_desktop_config.json',
    );
  });

  it('returns the Linux path on linux', () => {
    mocked.platform.mockReturnValue('linux');
    expect(desktopConfigPath()).toBe('/home/testuser/.config/Claude/claude_desktop_config.json');
  });

  it('returns the APPDATA path on win32 when APPDATA is set', () => {
    mocked.platform.mockReturnValue('win32');
    process.env.APPDATA = 'C:\\Users\\test\\AppData\\Roaming';
    expect(desktopConfigPath()).toContain('Claude');
    expect(desktopConfigPath()).toContain('claude_desktop_config.json');
  });

  it('returns null on win32 when APPDATA is unset', () => {
    mocked.platform.mockReturnValue('win32');
    expect(desktopConfigPath()).toBeNull();
  });

  it('returns null on an unsupported platform', () => {
    // 'freebsd' is a valid NodeJS.Platform value not handled by the helper.
    mocked.platform.mockReturnValue('freebsd' as NodeJS.Platform);
    expect(desktopConfigPath()).toBeNull();
  });
});
