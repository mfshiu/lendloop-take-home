# LendLoop

**Borrow what you need. Lend what you don't.** A tool-lending board for neighbors: list the drill you use twice a year, borrow a tent for the weekend.

Built with Next.js 16 (App Router), Clerk, Convex and n8n, all in TypeScript.

**Live demo: <https://lendloop.gigoo.co>.** Sign up with any email address or Google account.
- To see both sides of a loan, use two accounts: list a tool with one, request it with the other, then approve it with the first under *Incoming requests*.
- Notifications are mocked. n8n records them instead of sending email, and each loan shows what n8n wrote back, such as "Notification sent".
- Admin pages need the `admin` role, which only the CLI can grant. Send me the email you signed up with and I'll add it.
- The demo runs on Convex's cloud, a Clerk development instance and a self-hosted n8n 2.50.7 that exposes only the one webhook.

- **Public page:** the tagline, a read-only list of tool names and categories, and a "Sign in to lend or borrow" button.
- **Members:** list tools, request one for a date range, approve or decline requests for their own tools, and mark loans returned. The views are *All tools*, *My listings*, *My requests* and *Incoming requests*.
- **Admins:** remove any listing, see every loan, mark a lender as *Trusted Lender*, and see what the automations failed to do.
- **Automations (n8n):**
  - Every loan event is sent to the person it concerns.
  - Overdue borrowers get a daily reminder.
  - Both workflows write their result back to Convex, so each loan shows its recent automation activity (the bonus).

```
src/app/            Next.js pages: / (public) and /board/* (signed in)
src/proxy.ts        Clerk: /board needs a session
convex/             schema, queries/mutations (all access checks), HTTP endpoints for n8n
convex/*.test.ts    21 tests: access control, HMAC endpoints, retries, idempotency
n8n/workflows/      the three exported workflows
n8n/docker-compose.yml
```

## Running it

You need Node 20.9+, a free [Clerk](https://clerk.com) app and a free [Convex](https://convex.dev) account. For n8n you also need Docker, or Node 24 to run n8n 2.x with `npx`.

### 1. App and database

```bash
npm install
npx convex dev          # first run: log in, create a project; writes .env.local
```

In the Clerk dashboard:
1. Under **JWT templates**, create a new template from the **Convex** preset. Keep its name `convex`, since that template carries the `name` and `email` claims LendLoop stores.
2. Copy the template's **Issuer** URL.

Then, with `npx convex dev` still running in another terminal:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-app>.clerk.accounts.dev
```

Add the Clerk API keys to `.env.local` (see `.env.example`), then:

```bash
npm run dev             # http://localhost:3000
```

Sign in once. Then make yourself an admin. Roles can only be changed from the CLI; no client can call this function.

```bash
npx convex run users:setRole '{"email":"you@example.com","role":"admin"}'
```

### 2. Automations

Generate two secrets, one per direction:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```bash
npx convex env set LENDLOOP_OUTBOUND_SECRET <secret 1>    # Convex -> n8n
npx convex env set LENDLOOP_INBOUND_SECRET <secret 2>     # n8n -> Convex
```

Copy `n8n/.env.example` to `n8n/.env` and fill in:
- the same two secrets;
- `CONVEX_SITE_URL`, which is your deployment's `https://<name>.convex.site` URL.

Then:

```bash
cd n8n
docker compose up
```

1. Open http://localhost:5678 and create the owner account.
2. Publish (activate) all three workflows. n8n 2.x runs an error workflow only once it is published.

Finally, tell Convex where to send loan events. A cloud deployment cannot reach `localhost`, so expose n8n first. For example, `cloudflared tunnel --url http://localhost:5678` gives you a public HTTPS URL.

```bash
npx convex env set N8N_LOAN_EVENTS_URL https://<public-n8n-host>/webhook/lendloop-loan-events
```

Until `N8N_LOAN_EVENTS_URL` is set, events are marked *skipped* and the app works without automations.

**Without Docker:** run n8n with `npx` and import the workflows from the CLI. The CLI keeps the workflow ids, which the error-workflow link depends on. Importing through the editor gives new ids, so you would have to re-pick the error workflow in each workflow's settings.

```bash
export NODE_FUNCTION_ALLOW_BUILTIN=crypto N8N_BLOCK_ENV_ACCESS_IN_NODE=false
export CONVEX_SITE_URL=... LENDLOOP_OUTBOUND_SECRET=... LENDLOOP_INBOUND_SECRET=...
npx n8n import:workflow --separate --input=n8n/workflows
for id in LendLoopNotify01 LendLoopOverdue1 LendLoopErrors01; do npx n8n publish:workflow --id=$id; done
npx n8n start
```

### Tests

```bash
npm test                # convex-test + vitest, no accounts needed
npm run typecheck && npm run lint && npm run build
```

The workflows were also run end to end against a local Convex backend, on n8n 2.50.7 (the version in `docker-compose.yml`) and on 1.123:
- missing, wrong and stale signatures got 401;
- a request notification was sent and written back;
- a recipient without an email address was written back as *failed*;
- an overdue loan got one reminder, and a second run sent none;
- a write-back that Convex rejected reached the error workflow and showed up as an automation error.

## Architecture

```mermaid
sequenceDiagram
    participant B as Browser (Next.js)
    participant C as Convex
    participant N as n8n
    B->>C: mutation, with the Clerk JWT
    C->>C: check identity and role, write loan + outbox row
    C-)N: POST /webhook/lendloop-loan-events (HMAC signed, retried)
    N->>N: verify signature, answer 202
    N->>N: send notification (mock)
    N->>C: POST /n8n/automation-events (HMAC signed)
    C-->>B: live query update: "Notification sent 1 minute ago"
    Note over N,C: daily 09:00 UTC
    N->>C: POST /n8n/overdue-loans (signed)
    C-->>N: approved loans past their end date, not yet reminded today
    N->>C: one signed write-back per reminder
```

- **Convex is the only place with rules.** Every query and mutation finds the caller from the Clerk token, then checks ownership or the admin role. The UI hides buttons people cannot use, but the server refuses them anyway. `convex/access.test.ts` calls the functions directly as the wrong user to prove it.
- **Writes that trigger automation go through an outbox.** The mutation that approves a loan also inserts an `outbox` row and schedules delivery, in one transaction. Delivery to n8n runs as a separate action. It makes up to 5 attempts, waiting 30 s, 1, 2 and 4 minutes between them. After the last attempt it records a failure that shows on the loan and on the admin page. A dead n8n therefore never blocks or rolls back a user's action.
- **n8n acknowledges first, then works.** Once the signature checks out, the webhook answers 202. Convex's retries are only for reaching n8n, so a slow email provider never makes Convex resend the event and cause a duplicate email. From that point on, n8n owns the work:
  - HTTP calls retry 3 times;
  - a failed notification goes down the node's error output and is reported as *failed*;
  - anything else ends in the error workflow, which reports to `/n8n/workflow-errors`.
- **Write-backs are idempotent.** Each write-back carries a key and Convex stores at most one row per key:
  - notifications use `notify:<outbox id>`;
  - reminders use `overdue:<loan id>:<date>`;
  - errors use `error:<execution id>@<error time>`.

  A retry returns `duplicate` and changes nothing, except that a later *sent* replaces an earlier *failed*. Because the overdue query skips loans already reminded today, a re-run or a second trigger cannot send a second reminder that day.
- **Activity on each loan.** Loan cards show the last three automation events for that loan ("Reminder sent 2 hours ago", "Notification failed …"), updated live by Convex.

## Security decisions

- **Signed in both directions with separate secrets.**
  - `LENDLOOP_OUTBOUND_SECRET` signs Convex → n8n. `LENDLOOP_INBOUND_SECRET` signs n8n → Convex. A leak of one does not let an attacker forge the other direction.
  - The signature is `HMAC-SHA256(secret, timestamp + "." + raw body)`, sent as `x-lendloop-timestamp` and `x-lendloop-signature: sha256=<hex>`.
  - Requests older than 5 minutes are refused, which stops replays.
  - Signatures are compared in constant time.
  - It is the same scheme as Stripe's and Slack's, so it is easy to review.
- **The HTTP endpoints are the only way in for n8n.**
  - The functions they call are `internal`, so no browser can call them.
  - Bodies over 10 KB get 413.
  - Unsigned, stale or tampered requests get 401. Tests cover each case.
- **Secrets live in environment variables:** the Convex deployment env, and `n8n/.env` passed to the container. They never appear in code or in the exported workflow JSON.
  - The n8n Code nodes read them via `$env`, which is why the compose file sets `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`. That setting exposes the container's env to whoever can edit workflows on this instance, so the instance should be dedicated to LendLoop.
  - Once the mock is replaced, a real email or SMS provider's key belongs in an **n8n credential**, attached to that node.
- **Least privilege by default.**
  - New accounts are plain users.
  - Admin is granted only from the Convex CLI.
  - Admins can remove listings but not edit other people's.
  - Nobody can mark themselves trusted.
- **Validation on the server:** date formats, past dates, at most 30 days, overlapping approved loans, duplicate pending requests, text lengths.

## Data minimization

- **Public page:** tool names and categories only. No owners, descriptions or availability.
- **Other members** see a first name only, never an email address.
- **Event payloads to n8n** carry only what the message needs:
  - the recipient's first name and email;
  - the tool name and dates;
  - the event and the ids n8n echoes back.

  No user ids, roles, descriptions or the other party's details.
- **Error reports** from n8n carry the workflow, node and error message, not the run's input data.
- **Execution logs:** n8n deletes them after 7 days (`EXECUTIONS_DATA_PRUNE`), because they contain email addresses.
- **Clerk holds the account.** Convex keeps only the token identifier, name, email, role and the trusted flag.

## Production note

See [PRODUCTION.md](PRODUCTION.md).
