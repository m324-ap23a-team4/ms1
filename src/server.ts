import 'dotenv/config';
import { Pool } from 'pg';
import { createApp } from './app';
import { migrate, PostgresOrtschaftenRepository } from './db';
import { PostgresOrtschaftenLeseRepository } from './ortschaften/ortschaften-lese-repository';

const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 });

async function start() {
  await migrate(pool);

  const app = createApp(new PostgresOrtschaftenRepository(pool), new PostgresOrtschaftenLeseRepository(pool));

  const port = Number(process.env.PORT || 3000);
  app.listen(port, () => console.log(`MS1 hört auf Port ${port}`));
}

pool.on('error', (error) => console.error('MS1-Datenbankverbindung unterbrochen', error));
start().catch(async (error) => {
  console.error('MS1 konnte nicht gestartet werden', error);
  await pool.end();
  process.exitCode = 1;
});
