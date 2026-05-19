import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Resolves a fixture file shipped at packages/server/fixtures/<name>.
 * Works for both `tsx src/...` (rootDir=src) and the built `dist/...` layout.
 */
function fixturePath(name: string): string {
  const here = dirname(fileURLToPath(import.meta.url));
  // src/tools or dist/tools → ../../fixtures
  return resolve(here, '..', '..', 'fixtures', name);
}

export function readFixture<T>(name: string): T {
  return JSON.parse(readFileSync(fixturePath(name), 'utf8')) as T;
}
