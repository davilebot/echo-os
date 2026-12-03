/*
 * TEST_DATABASE_URL aponta para um Postgres onde o usuário pode criar bancos.
 * Ex.: postgres://echo:echo@localhost:5432/postgres
 */
export function adminUrl() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Defina TEST_DATABASE_URL (um Postgres onde o usuário pode criar bancos).');
  return url;
}

export function urlFor(database: string) {
  const u = new URL(adminUrl());
  u.pathname = `/${database}`;
  return u.toString();
}

export const TEMPLATE_DB = 'echoos_teste_modelo';
