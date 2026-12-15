# Runbook

How to run, check, back up and recover a Lanefold instance. Commands run from the repository root.

## Services

| Service         | Image                                       | Purpose                                                         | Port on the host          |
| --------------- | ------------------------------------------- | --------------------------------------------------------------- | ------------------------- |
| `db`            | PostgreSQL 16 with the Ukrainian dictionary | all data                                                        | 5432                      |
| `redis`         | Redis 7                                     | queues, real-time fan-out, presence                             | 6379                      |
| `mailpit`       | Mailpit                                     | catches outgoing mail in development                            | 8025 (inbox), 1025 (SMTP) |
| `migrate`       | API image                                   | applies migrations and the seed, then exits                     | none                      |
| `api`           | API image, non-root                         | HTTP and WebSocket                                              | 3000                      |
| `worker`        | API image, non-root                         | background jobs: automations, bulk, import, digest              | none                      |
| `web`           | unprivileged nginx                          | static app, proxy for `/api` and `/socket.io`, security headers | 8080                      |
| `api-2`, `edge` | profile `scale`                             | second API replica and a balancing proxy                        | 8081                      |

## Start, stop, upgrade

```bash
cp .env.example .env
docker compose up --build -d
```

`migrate` runs `prisma migrate deploy` and the seed before `api` and `worker` start, so one command is enough on an empty machine. The app is then at http://localhost:8080.

```bash
docker compose --profile scale up --build -d   # two API replicas behind http://localhost:8081
docker compose stop                              # graceful: the API turns unready, queues drain
docker compose down                              # keeps volumes; add -v only to destroy all data
```

To upgrade, pull the new code, run `docker compose up --build -d` again. Migrations are written to be backwards compatible with the previous release, so the old API can keep running while `migrate` executes.

## Configuration

Every variable has a safe local default (see `.env.example`). The ones that matter outside a laptop:

| Variable                                                                       | Meaning                                                                                            | Default                                       |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------- | --------------------------------------------- |
| `JWT_SECRET`                                                                   | signing key for access tokens, at least 16 characters                                              | a local placeholder: change it                |
| `JWT_EXPIRES_IN`                                                               | token lifetime                                                                                     | `12h`                                         |
| `DATABASE_URL`, `REDIS_URL`                                                    | connections                                                                                        | compose service names                         |
| `CORS_ORIGINS`                                                                 | allowed browser origins, comma separated                                                           | `http://localhost:8080,http://localhost:8081` |
| `APP_URL`                                                                      | public address used in e-mails                                                                     | `http://localhost:8080`                       |
| `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM`                                          | outgoing mail                                                                                      | Mailpit                                       |
| `RATE_LIMIT_PER_MINUTE`, `LOGIN_LIMIT_PER_MINUTE`, `REGISTER_LIMIT_PER_MINUTE` | per address limits, per API instance (the last covers sign-up and resending the confirmation link) | 600, 10 and 5                                 |
| `RATE_LIMIT_ENABLED`, `LOG_REQUESTS`                                           | switches                                                                                           | `true`                                        |
| `BODY_LIMIT`                                                                   | maximum JSON body                                                                                  | `256kb`                                       |
| `SHUTDOWN_GRACE_MS`, `SHUTDOWN_TIMEOUT_MS`                                     | wait before closing, and the hard limit                                                            | 2000 and 30000                                |

## Before exposing an instance to a network

1. Set a long random `JWT_SECRET` and a real `POSTGRES_PASSWORD`; do not publish ports 5432 and 6379.
2. Terminate TLS in front of the `web` service (the proxy sets `X-Forwarded-Proto`) and add HSTS there.
3. Set `CORS_ORIGINS` and `APP_URL` to the public address and point `SMTP_*` at a real mail server.
4. Remove or re-password the demo users (`*@lanefold.test`, password `Password123!`) and set `DEMO_MODE=false` on the api (Compose turns it on by default; the api default is off) to hide the one-click demo sign-in on the login page; they exist so the seed can be explored.
5. Restrict the Mailpit ports or drop the service.
6. Set `MAIL_PREVIEW=false`. It is on in the compose file so a reviewer can register without a mail server; with it on, the verification code is shown on screen and anyone who knows an address can confirm it.

## Health and logs

- `GET /api/health/live`: the process answers. `GET /api/health/ready`: Postgres and Redis are reachable and the process is not draining; it answers 503 otherwise. Compose uses `live` for the container health check; a balancer should use `ready`.
- The API writes one JSON line per request with `requestId`, `method`, `path`, `status` and `durationMs`. Send your own `X-Request-Id` to trace a call across systems; the same id comes back in the response.
- `docker compose logs -f api worker`

## Backup and restore

```bash
scripts/backup.sh            # writes backups/lanefold-<UTC time>.sql.gz
scripts/restore.sh backups/lanefold-20261215T120000Z.sql.gz
```

The backup is a plain SQL dump taken while the system runs. Restore stops `api` and `worker`, replaces the data after you type `restore` (or pass `--yes`) and starts them again. Uploaded import files live in the `uploads` volume and are only needed while an import runs. Redis holds queues and presence only; losing it loses no cards, and queued automation runs are recovered from the database by the sweeper.

Restore drill (do this once on a copy): run `scripts/backup.sh`, change a card, run `scripts/restore.sh <dump> --yes`, and check the card is back.

## Scaling

The API is stateless: real-time events, presence and queues go through Redis, so any number of replicas can run against one Postgres and one Redis (`--profile scale` shows two). The worker can also be replicated: jobs are claimed through the queue and the digest and deadline sweeps use row locks and unique keys, so two workers never do the same work twice. Rate limit counters are per instance.

## Troubleshooting

| Symptom                                   | Check                                                                                                                                                                                       |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `api` restarts or stays unhealthy         | `docker compose logs api`; usually a wrong `DATABASE_URL`, or `migrate` has not finished (`docker compose ps migrate`).                                                                     |
| Sign-in answers 429                       | more than 10 attempts a minute from one address; wait a minute.                                                                                                                             |
| Live updates stop                         | `GET /api/health/ready` shows Redis `down`; boards still work and reload fixes the view once Redis is back.                                                                                 |
| Search does not find Ukrainian word forms | the database image must be the one built from `docker/postgres.Dockerfile` (it carries the dictionary).                                                                                     |
| An import hangs at "queued"               | the `worker` container is not running.                                                                                                                                                      |
| A new account cannot sign in              | it has not confirmed its e-mail: open the link from the mail (Mailpit on 8025 in development), or use "Send the link again" on the sign-in page. Links work once and expire after 24 hours. |
| Mail is not sent                          | open Mailpit on 8025 in development; elsewhere check `SMTP_*` and the worker log.                                                                                                           |
