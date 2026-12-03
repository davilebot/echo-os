import { execFileSync } from 'node:child_process';
import path from 'node:path';

import postgres from 'postgres';

/** Recria o banco do roteiro com a base fictícia da demonstração. */
export default async function setup() {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error('Defina E2E_DATABASE_URL (um banco que pode ser apagado e recriado).');
  const target = new URL(url);
  const name = target.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const sql = postgres(admin.toString(), { max: 1, onnotice: () => {} });
  await sql.unsafe(`drop database if exists ${name} with (force)`);
  await sql.unsafe(`create database ${name}`);
  await sql.end();
  const root = path.resolve(__dirname, '..');
  const tsx = path.join(root, 'node_modules/.bin/tsx');
  const env = { ...process.env, DATABASE_URL: url };
  execFileSync(tsx, ['scripts/migrate.ts'], { cwd: root, env, stdio: 'pipe' });
  execFileSync(tsx, ['scripts/seed.ts'], { cwd: root, env, stdio: 'pipe' });
}
