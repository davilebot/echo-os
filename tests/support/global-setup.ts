import { execFileSync } from 'node:child_process';
import path from 'node:path';

import postgres from 'postgres';

import { TEMPLATE_DB, adminUrl, urlFor } from './db-urls';

/** Recria o banco modelo: migrações do projeto + base fictícia da demonstração. */
export default async function setup() {
  const root = path.resolve(__dirname, '../..');
  const admin = postgres(adminUrl(), { max: 1, onnotice: () => {} });
  await admin.unsafe(`drop database if exists ${TEMPLATE_DB} with (force)`);
  await admin.unsafe(`create database ${TEMPLATE_DB}`);
  await admin.end();
  const env = { ...process.env, DATABASE_URL: urlFor(TEMPLATE_DB) };
  const tsx = path.join(root, 'node_modules/.bin/tsx');
  execFileSync(tsx, ['scripts/migrate.ts'], { cwd: root, env, stdio: 'pipe' });
  execFileSync(tsx, ['scripts/seed.ts'], { cwd: root, env, stdio: 'pipe' });
}
