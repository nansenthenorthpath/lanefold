<p align="center">
  <img src="docs/brand/wordmark.svg" alt="Lanefold" height="56">
</p>

<p align="center"><strong>Plan work in lanes. Find anything in a second.</strong><br>Плануйте роботу по колонках. Знаходьте будь-що за секунду.</p>

Lanefold is a collaborative Kanban board with fast search, filters with live counters, dependencies, automations and real-time updates.

The full documentation (run instructions, test logins, schema, design notes and measurements) is written as the project is built; this page is a placeholder until the first release.

## License

MIT

## Security notes

- **`MAIL_PREVIEW` is a demo and review setting.** `docker-compose.yml` and `.env.example` turn it on so that registration works without a mail server: the e-mail verification code is returned by the API and shown on the verification screen in a card headed "TESTING ONLY EMAIL CODE". With it on, anyone who knows an address can confirm it. **Set `MAIL_PREVIEW=false` for any real deployment.** The API logs a warning at startup while it is on, and never returns a code while it is off.
