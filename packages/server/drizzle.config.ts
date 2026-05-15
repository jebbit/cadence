import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/db/schema.ts',
  out: './src/db/migrations',
  dbCredentials: {
    url: process.env.CADENCE_DB_PATH ?? `${process.env.HOME}/.cadence/cadence.db`,
  },
});
