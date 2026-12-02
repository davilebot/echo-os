import { defineConfig } from 'drizzle-kit';
// As migrações ficam em ./drizzle e rodam sozinhas quando o container sobe (scripts/migrate.ts).
export default defineConfig({ dialect: 'postgresql', schema: './src/db/schema.ts', out: './drizzle', dbCredentials: { url: process.env.DATABASE_URL! } });
