import { homedir } from 'node:os';
import { join } from 'node:path';

export const config = {
  dbPath: process.env.CADENCE_DB_PATH ?? join(homedir(), '.cadence', 'cadence.db'),
  tz: process.env.CADENCE_TZ ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
  forgottenSuppressionHours: 6,
  forgottenAgeThresholdDays: 2,
};
