import { homedir, platform } from 'node:os';
import { join } from 'node:path';

/**
 * Returns the platform-appropriate path to claude_desktop_config.json, or
 * null if the platform isn't supported (or on Windows when APPDATA is unset).
 *
 * Honors the CADENCE_DESKTOP_CONFIG_PATH env var so tests can sandbox the
 * write target.
 */
export function desktopConfigPath(): string | null {
  const override = process.env.CADENCE_DESKTOP_CONFIG_PATH;
  if (override) return override;

  const home = homedir();
  const p = platform();

  if (p === 'darwin') {
    return join(home, 'Library', 'Application Support', 'Claude', 'claude_desktop_config.json');
  }
  if (p === 'linux') {
    return join(home, '.config', 'Claude', 'claude_desktop_config.json');
  }
  if (p === 'win32' && process.env.APPDATA) {
    return join(process.env.APPDATA, 'Claude', 'claude_desktop_config.json');
  }

  return null;
}
