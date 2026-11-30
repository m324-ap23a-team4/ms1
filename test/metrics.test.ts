/**
 * Unit-Tests für Z3-1: Prometheus-Metriken und strukturiertes Logging (Issue m324-ap23a-team4/team#24).
 *
 * Die App läuft mit Fake-Repositories (ohne Datenbank). Jede App hat ihre eigene
 * Metrik-Registry, und die Logs werden in einem Array gesammelt statt ausgegeben.
 *
 * Ausführen: `npm test`
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { test, type TestContext } from 'node:test';
import { createApp, type Ortschaft } from '../src/app';
import type { RequestLogEntry } from '../src/observability';

const NIEDERHASLI: Ortschaft = {
  id: 'c3f8a4b2-9d1e-4f7a-8b2c-1e4d5a6b7c8d',
  name: 'Niederhasli',
  plz: '8155',
  gruendungsdatum: '1899-05-15',
  einwohner: 5543,
};

async function setup(t: TestContext) {
  const logs: RequestLogEntry[] = [];
  const ortschaften = [NIEDERHASLI];
  const app = createApp(
    { async insert() { return true; } },
    {
      async findAll() { return ortschaften; },
      async findById(id) { return ortschaften.find((o) => o.id === id) ?? null; },
    },
    { log: (entry) => logs.push(entry) },
  );
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { logs, baseUrl };
}

/**
 * `GET /metrics` liefert gültige Prometheus-Metriken.
 *
 * - Aktion: `GET /metrics` ohne vorherige Requests.
 * - Erwartung: 200 im Prometheus-Textformat (`text/plain; version=0.0.4`) mit
 *   Standard-Systemmetriken (CPU, RAM, Event-Loop) und dem Label `service="ms1"`.
 */
test('GET /metrics liefert Prometheus-Systemmetriken (200)', async (t) => {
  const { baseUrl } = await setup(t);
  const response = await fetch(`${baseUrl}/metrics`);

  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') ?? '', /^text\/plain; version=0\.0\.4/);
  const body = await response.text();
  assert.match(body, /^# TYPE process_cpu_user_seconds_total counter$/m);
  assert.match(body, /^process_resident_memory_bytes\{service="ms1"\} \d+/m);
  assert.match(body, /^nodejs_eventloop_lag_seconds\{service="ms1"\} /m);
  assert.match(body, /^# TYPE http_requests_total counter$/m);
  assert.match(body, /^# TYPE http_request_duration_seconds histogram$/m);
});

/**
 * HTTP-Metriken zählen Requests pro Route und Statusklasse.
 *
 * - Aktion: `GET /health` (200), `GET /ortschaften/{id}` (200), `GET /ortschaften/{unbekannt}` (404),
 *   `POST /ortschaften` ohne Body (400) und `GET /gibt-es-nicht` (404 ohne Route).
 * - Erwartung: Die Zähler verwenden die Route-Vorlage `/ortschaften/:id` statt der
 *   konkreten UUID, unbekannte Pfade landen unter `unmatched`, und das Histogramm
 *   enthält Antwortzeiten. `/metrics` selbst wird nicht gezählt.
 */
test('zählt Requests nach Route und Statusklasse (2xx/4xx)', async (t) => {
  const { baseUrl } = await setup(t);
  await (await fetch(`${baseUrl}/health`)).text();
  await (await fetch(`${baseUrl}/ortschaften/${NIEDERHASLI.id}`)).text();
  await (await fetch(`${baseUrl}/ortschaften/11111111-2222-4333-8444-555555555555`)).text();
  await (await fetch(`${baseUrl}/ortschaften`, { method: 'POST' })).text();
  await (await fetch(`${baseUrl}/gibt-es-nicht`)).text();
  await (await fetch(`${baseUrl}/metrics`)).text();

  const body = await (await fetch(`${baseUrl}/metrics`)).text();
  const zeile = (labels: string) => new RegExp(`^http_requests_total\\{${labels},service="ms1"\\} (\\d+)$`, 'm');

  assert.match(body, zeile('method="GET",route="/health",status_code="200",status_class="2xx"'));
  assert.match(body, zeile('method="GET",route="/ortschaften/:id",status_code="200",status_class="2xx"'));
  assert.match(body, zeile('method="GET",route="/ortschaften/:id",status_code="404",status_class="4xx"'));
  assert.match(body, zeile('method="POST",route="/ortschaften",status_code="400",status_class="4xx"'));
  assert.match(body, zeile('method="GET",route="unmatched",status_code="404",status_class="4xx"'));
  assert.doesNotMatch(body, /route="\/metrics"/);
  assert.doesNotMatch(body, /c3f8a4b2-9d1e/, 'keine IDs als Label');
  // Histogramm: genau eine Messung für /health (Reihenfolge der Labels ist egal)
  assert.match(body, /^http_request_duration_seconds_count\{(?=[^}]*route="\/health")(?=[^}]*status_code="200")[^}]*\} 1$/m);
});

/**
 * Strukturiertes Request-Logging.
 *
 * - Aktion: `GET /health` und `GET /ortschaften/{unbekannt}`.
 * - Erwartung: Pro Request genau ein Log-Eintrag mit Timestamp, Service, Methode,
 *   Pfad, Route, Status und Dauer in ms. 4xx-Antworten haben `level: "warn"`.
 *   `/metrics` erzeugt keinen Log-Eintrag.
 */
test('schreibt pro Request einen strukturierten JSON-Log-Eintrag', async (t) => {
  const { logs, baseUrl } = await setup(t);
  await (await fetch(`${baseUrl}/health`)).text();
  await (await fetch(`${baseUrl}/ortschaften/11111111-2222-4333-8444-555555555555`)).text();
  await (await fetch(`${baseUrl}/metrics`)).text();

  assert.equal(logs.length, 2);
  const [health, notFound] = logs;
  assert.deepEqual(Object.keys(health).sort(), ['durationMs', 'level', 'method', 'path', 'route', 'service', 'status', 'timestamp']);
  assert.equal(new Date(health.timestamp).toISOString(), health.timestamp);
  assert.equal(health.service, 'ms1');
  assert.equal(health.level, 'info');
  assert.equal(health.method, 'GET');
  assert.equal(health.path, '/health');
  assert.equal(health.status, 200);
  assert.ok(health.durationMs >= 0);
  assert.equal(notFound.path, '/ortschaften/11111111-2222-4333-8444-555555555555', 'voller Pfad, auch innerhalb des Routers');
  assert.equal(notFound.route, '/ortschaften/:id');
  assert.equal(notFound.status, 404);
  assert.equal(notFound.level, 'warn');
});
