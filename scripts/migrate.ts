/*
 * Aplica as migrações de ./drizzle no banco de DATABASE_URL. Roda ao subir o container,
 * antes do app; aplicar de novo não faz nada.
 */
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL não definida.');
  const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
  await migrate(drizzle(sql), { migrationsFolder: './drizzle' });
  console.log('Banco atualizado.');
  await sql.end();
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
