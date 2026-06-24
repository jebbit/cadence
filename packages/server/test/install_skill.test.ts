import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

import { installSkill } from '../src/cli/install-skill.js';

let scratch: string;
let prevHome: string | undefined;
let prevUserProfile: string | undefined;

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), 'cadence-skill-'));
  prevHome = process.env.HOME;
  prevUserProfile = process.env.USERPROFILE;
  process.env.HOME = scratch;
  process.env.USERPROFILE = scratch;
});

afterEach(() => {
  if (prevHome === undefined) delete process.env.HOME; else process.env.HOME = prevHome;
  if (prevUserProfile === undefined) delete process.env.USERPROFILE; else process.env.USERPROFILE = prevUserProfile;
  rmSync(scratch, { recursive: true, force: true });
});

describe('installSkill', () => {
  it('installs PROACTIVITY.md into ~/.claude/cadence', () => {
    installSkill();

    const p = join(scratch, '.claude', 'cadence', 'PROACTIVITY.md');
    expect(existsSync(p)).toBe(true);
    expect(readFileSync(p, 'utf8')).toContain('Cadence proactivity levels');
  });
});
