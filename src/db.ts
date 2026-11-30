import type { Pool } from 'pg';
import type { OrtschaftenRepository } from './app';

/**
 * Legt die Tabelle `ortschaften` an, falls sie noch fehlt.
 * Wird beim Start (`server.ts`) und von den Integrationstests verwendet.
 */
export async function migrate(pool: Pool): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS ortschaften (
      id UUID PRIMARY KEY,
      name TEXT NOT NULL,
      plz TEXT NOT NULL UNIQUE,
      gruendungsdatum DATE NOT NULL,
      einwohner BIGINT NOT NULL CHECK (einwohner >= 0)
    )
  `);
}

/**
 * Postgres-Implementierung von {@link OrtschaftenRepository} (US1).
 * Eine doppelte PLZ wird nicht gespeichert: `insert` liefert dann `false`.
 */
export class PostgresOrtschaftenRepository implements OrtschaftenRepository {
  private readonly pool: Pool;

  constructor(pool: Pool) {
    this.pool = pool;
  }

  async insert({ id, name, plz, gruendungsdatum, einwohner }: Parameters<OrtschaftenRepository['insert']>[0]): Promise<boolean> {
    const result = await this.pool.query(
      `INSERT INTO ortschaften (id, name, plz, gruendungsdatum, einwohner)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (plz) DO NOTHING`,
      [id, name, plz, gruendungsdatum, einwohner],
    );
    return result.rowCount === 1;
  }
}
