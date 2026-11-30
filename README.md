# ms1 – Microservice 1: Ortschaften

Dieser Service ist für die Verwaltung der Ortschaften zuständig (Projekt 5: Immobilienplattform).

- **Entwicklung (Dev):** Service-Code, Unit-Tests und Dockerfile
- **Betrieb (Ops):** Docker Compose, Deployment und Betriebsdokumentation

## Lokal ausführen

Node.js 20 und eine PostgreSQL-Datenbank für MS1 werden benötigt.
Setze `DATABASE_URL` auf die Verbindung zu dieser Datenbank. Der Service legt
seine Tabelle beim Start an, falls sie noch fehlt. `PORT` ist optional
(Standard: `3000`).

```bash
npm ci
npm run dev
npm test
```

Die Unit-Tests (`npm test`) benötigen keine laufende Datenbank.

## Integrationstests

`npm run test:integration` testet gegen eine echte PostgreSQL-16-Datenbank
(Ordner `test-integration/`). Jeder Lauf verwendet ein eigenes Schema und
räumt danach auf.

```bash
docker run -d --name it-db-ms1 -p 5433:5432 -e POSTGRES_PASSWORD=postgres postgres:16-alpine
npm run test:integration
```

`TEST_DATABASE_URL` überschreibt die Verbindung (Standard:
`postgres://postgres:postgres@localhost:5433/postgres`). In GitHub Actions
laufen die Tests im Workflow `integration.yml`. Details:
[team/docs/p3-ci-artefakte.md](https://github.com/m324-ap23a-team4/team/blob/main/docs/p3-ci-artefakte.md).
