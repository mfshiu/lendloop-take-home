# Production note

What I would change before real neighbors use LendLoop, roughly in order.

**Deploy**
- Vercel for Next.js, a Convex production deployment (`npx convex deploy`), and a Clerk production instance on your own domain.
- n8n self-hosted behind HTTPS on its own subdomain, with Postgres rather than SQLite, `N8N_ENCRYPTION_KEY` set and backed up, and the editor behind SSO or at least not on the open internet. Only `/webhook/*` needs to be public.
- Pin every image and package version. Here, n8n `2.50.7` is pinned in `docker-compose.yml`.

**Secrets**
- Keep them in a secret manager (Vercel/Convex env, Docker secrets or Vault), not in `.env` files on a server.
- Rotate the two HMAC secrets on a schedule. To rotate without downtime, the verifier accepts a current and a previous secret for one deploy cycle. It is a small change in `verifyBody` and in the n8n verify node.
- Use an n8n instance dedicated to LendLoop, since `$env` access exposes the container environment to workflow editors. On n8n Enterprise, external secrets would replace that.

**Messages**
- Replace the two mock nodes with a real provider (SES, Postmark, Twilio), keeping their "continue on error" output so failures are still written back.
- Add an unsubscribe and notification-preference setting per user.
- Send in the user's timezone. Dates are UTC calendar days today, which is fine for one neighborhood but not across timezones.

**Data and privacy**
- Handle Clerk's `user.deleted` webhook (signed with Svix): delete or anonymize the user row, their listings and personal details on past loans.
- Write a retention policy: closed loans and automation events older than 12 months get archived or deleted.
- Keep the n8n execution-log pruning, and keep personal data out of error messages.

**Abuse and limits**
- Rate-limit requests per user (for example with the Convex rate-limiter component).
- Cap the number of listings per user.
- Add a report button for listings, so admins are not the only moderation.

**Observability**
- Send Convex logs and n8n errors to one place (Sentry or Datadog).
- Alert when the outbox has failed rows, or when the overdue workflow has not run in 26 hours (a dead-man's switch). The admin page shows failures, but nobody watches a page at 3 a.m.

**Scale**
- The list queries take at most 200 rows. Past a few hundred tools they need pagination (`usePaginatedQuery`) and search.
- The overdue query reads at most 500 loans per run. A loop or a cursor would be needed beyond that.
