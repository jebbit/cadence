import { describe, expect, it, beforeEach } from 'vitest';

import { makeTestEnv, type TestEnv } from './helpers.js';
import { handleRecordCapacity } from '../src/tools/record_capacity.js';
import { handleStartDay } from '../src/tools/start_day.js';

let env: TestEnv;

beforeEach(() => {
  env = makeTestEnv('UTC');
});

describe('record_capacity', () => {
  it('stores meeting hours on the day row', async () => {
    await handleStartDay(env, {});

    const day = handleRecordCapacity(env, { meeting_hours: 3.5, note: '1:1s stacked pm' });

    expect(day?.meetingHours).toBe(3.5);
    expect(day?.capacityNote).toBe('1:1s stacked pm');
  });
});
