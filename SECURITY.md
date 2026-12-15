# Security policy

## Supported versions

Only the latest release receives security fixes.

## Reporting a vulnerability

Please do not open a public issue. Report it privately through the repository's "Security" tab (private vulnerability reporting). Include the affected version, steps to reproduce and the impact you see. You will get a first answer within five working days.

## Scope notes

- Secrets are read from environment variables only; the repository contains no real credentials. `.env.example` lists every variable.
- The default Compose file is meant for local evaluation. Follow `docs/RUNBOOK.md` before exposing an instance to a network.
