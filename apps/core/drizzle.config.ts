import { defineConfig } from 'drizzle-kit';

// `pnpm --filter @miu/core db:generate` writes a new SQL migration after a schema change.
// Core applies pending migrations itself when it opens the database.
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/store/schema.ts',
  out: './drizzle',
});
