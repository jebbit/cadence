import { sqliteTable, text, integer, real } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  timezone: text('timezone').notNull(),
  createdAt: text('created_at').notNull().default(sql`(current_timestamp)`),
});

export const days = sqliteTable('days', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  date: text('date').notNull(), // YYYY-MM-DD in user's tz
  startedAt: text('started_at'),
  endedAt: text('ended_at'),
  reflectionNotes: text('reflection_notes'),
  meetingHours: real('meeting_hours'),
  capacityNote: text('capacity_note'),
});

export const tasks = sqliteTable('tasks', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  dayId: text('day_id').notNull().references(() => days.id),
  originDayId: text('origin_day_id').notNull().references(() => days.id),
  source: text('source').notNull(), // 'user' | 'jira' | 'slack' | 'github' | 'agent-suggested'
  externalRef: text('external_ref'),
  text: text('text').notNull(),
  sizeEstimate: text('size_estimate'), // 'xs' | 's' | 'm' | 'l' | 'xl'
  sizeActual: text('size_actual'),
  category: text('category'),
  energyTag: text('energy_tag'), // 'morning' | 'afternoon' | 'whenever'
  status: text('status').notNull().default('planned'), // 'planned' | 'in_progress' | 'done' | 'dropped' | 'carried'
  carryCount: integer('carry_count').notNull().default(0),
  carryReasons: text('carry_reasons').notNull().default('[]'), // JSON array of {date, reason}
  doneAt: text('done_at'),
  createdAt: text('created_at').notNull().default(sql`(current_timestamp)`),
});

export const taskSignals = sqliteTable('task_signals', {
  id: text('id').primaryKey(),
  taskId: text('task_id').notNull().references(() => tasks.id),
  kind: text('kind').notNull(),
  value: text('value').notNull(), // JSON
  recordedAt: text('recorded_at').notNull().default(sql`(current_timestamp)`),
});

export const checkIns = sqliteTable('check_ins', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  dayId: text('day_id').notNull().references(() => days.id),
  kind: text('kind').notNull(), // 'checkin' | 'checkoff' | 'plan' | 'wrap'
  prompt: text('prompt'),
  response: text('response'),
  createdAt: text('created_at').notNull().default(sql`(current_timestamp)`),
});

export const userPatterns = sqliteTable('user_patterns', {
  id: text('id').primaryKey(),
  userId: text('user_id').notNull().references(() => users.id),
  patternKey: text('pattern_key').notNull(),
  patternKind: text('pattern_kind').notNull(), // 'velocity' | 'estimate_bias' | 'procrastination' | 'energy'
  sampleSize: integer('sample_size').notNull(),
  observation: text('observation').notNull(),
  confidence: real('confidence').notNull(),
  computedAt: text('computed_at').notNull().default(sql`(current_timestamp)`),
  supersededAt: text('superseded_at'),
});

// Tracks the last time a forgotten_check_off task was surfaced — used by §3.8 suppression rule.
export const forgottenSuppression = sqliteTable('forgotten_suppression', {
  taskId: text('task_id').primaryKey().references(() => tasks.id),
  surfacedAt: text('surfaced_at').notNull(),
});
