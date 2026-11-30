/**
 * Integrationstests für MS1 gegen eine echte PostgreSQL-16-Datenbank (Issue m324-ap23a-team4/team#15).
 *
 * Anders als die Unit-Tests in `test/` gibt es hier keine Fakes: die App läuft mit
 * den echten Postgres-Repositories aus `src/db.ts` und `src/ortschaften/`.
 *
 * Isolation: Jeder Testlauf legt ein eigenes Schema `it_<zufall>` an und löscht es
 * am Ende wieder. Bestehende Daten in der Datenbank bleiben unberührt.
 *
 * Ausführen: `npm run test:integration`
 * Datenbank: `TEST_DATABASE_URL` (Standard: postgres://postgres:postgres@localhost:5433/postgres)
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, beforeEach, describe, test } from 'node:test';
import { Pool } from 'pg';
import { createApp, type Ortschaft } from '../src/app';
import { migrate, PostgresOrtschaftenRepository } from '../src/db';
import { PostgresOrtschaftenLeseRepository } from '../src/ortschaften/ortschaften-lese-repository';

const DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgres://postgres:postgres@localhost:5433/postgres';
const SCHEMA = `it_${randomUUID().replace(/-/g, '').slice(0, 12)}`;

const NIEDERHASLI = { name: 'Niederhasli', plz: '8155', gruendungsdatum: '1899-05-15', einwohner: 5543 };

let pool: Pool;
let server: Server;
let baseUrl: string;

function post(body: object) {
  return fetch(`${baseUrl}/ortschaften`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

before(async () => {
  const admin = new Pool({ connectionString: DATABASE_URL, connectionTimeoutMillis: 5000 });
  try {
    await admin.query(`CREATE SCHEMA ${SCHEMA}`);
  } catch (error) {
    throw new Error(`Keine Verbindung zu PostgreSQL unter ${DATABASE_URL}. Läuft die Test-Datenbank? (${error})`);
  } finally {
    await admin.end();
  }

  pool = new Pool({ connectionString: DATABASE_URL, options: `-c search_path=${SCHEMA}` });
  await migrate(pool);

  server = createApp(new PostgresOrtschaftenRepository(pool), new PostgresOrtschaftenLeseRepository(pool))
    .listen(0, '127.0.0.1');
  await once(server, 'listening');
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(async () => {
  await pool.query('TRUNCATE ortschaften');
});

after(async () => {
  await new Promise<void>((resolve) => server?.close(() => resolve()) ?? resolve());
  await pool?.query(`DROP SCHEMA IF EXISTS ${SCHEMA} CASCADE`);
  await pool?.end();
});

describe('MS1 Integration: Ortschaften mit PostgreSQL', () => {
  /**
   * Schreib-/Lesezyklus (US1 + US2).
   *
   * - Ausgangslage: leere Tabelle `ortschaften`.
   * - Aktion: `POST /ortschaften`, danach `GET /ortschaften/:id` und `GET /ortschaften`.
   * - Erwartung: 201 mit UUID, die Zeile steht wirklich in Postgres, und beide GETs
   *   liefern genau dieses Objekt (Datum als YYYY-MM-DD, Einwohner als Zahl).
   */
  test('speichert eine Ortschaft in Postgres und liest sie wieder (201/200)', async () => {
    const created = await post(NIEDERHASLI);
    assert.equal(created.status, 201);
    const ortschaft = (await created.json()) as Ortschaft;
    assert.match(ortschaft.id, /^[0-9a-f-]{36}$/);

    const rows = await pool.query('SELECT name, plz FROM ortschaften WHERE id = $1', [ortschaft.id]);
    assert.deepEqual(rows.rows, [{ name: 'Niederhasli', plz: '8155' }]);

    const einzeln = await fetch(`${baseUrl}/ortschaften/${ortschaft.id}`);
    assert.equal(einzeln.status, 200);
    assert.deepEqual(await einzeln.json(), { id: ortschaft.id, ...NIEDERHASLI });

    const liste = await fetch(`${baseUrl}/ortschaften`);
    assert.equal(liste.status, 200);
    assert.deepEqual(await liste.json(), [{ id: ortschaft.id, ...NIEDERHASLI }]);
  });

  /**
   * Duplikat-PLZ über den echten UNIQUE-Constraint.
   *
   * - Ausgangslage: Ortschaft mit PLZ 8155 ist gespeichert.
   * - Aktion: zweite Ortschaft mit derselben PLZ erfassen.
   * - Erwartung: 400 mit `field: "plz"`, in der Datenbank bleibt genau 1 Zeile.
   */
  test('lehnt eine doppelte PLZ über den DB-Constraint ab (400)', async () => {
    assert.equal((await post(NIEDERHASLI)).status, 201);

    const duplikat = await post({ ...NIEDERHASLI, name: 'Anderer Ort' });
    assert.equal(duplikat.status, 400);
    assert.equal(((await duplikat.json()) as { field: string }).field, 'plz');

    const count = await pool.query('SELECT COUNT(*)::int AS n FROM ortschaften');
    assert.equal(count.rows[0].n, 1);
  });

  /**
   * Einzelabruf mit unbekannter ID (wichtig für MS2/US3).
   *
   * - Ausgangslage: leere Tabelle.
   * - Aktion: `GET /ortschaften/{zufällige UUID}`
   * - Erwartung: 404 – genau diesen Status wertet MS2 als «Ortschaft existiert nicht».
   */
  test('meldet 404 für eine unbekannte ID', async () => {
    const response = await fetch(`${baseUrl}/ortschaften/${randomUUID()}`);
    assert.equal(response.status, 404);
  });

  /**
   * Leere Datenbank.
   *
   * - Aktion: `GET /ortschaften` ohne gespeicherte Ortschaften.
   * - Erwartung: 200 mit `[]`.
   */
  test('liefert ein leeres Array bei leerer Tabelle (200)', async () => {
    const response = await fetch(`${baseUrl}/ortschaften`);
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), []);
  });
});
