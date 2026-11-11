# Supabase Auth and Render setup

This release is prepared on **dev only**. Keep production services on `main`.
For staging, deploy separate Render services from `dev` and a separate staging
PostgreSQL database (or a restored backup). Never connect staging to the live
shared database: the old production API does not enforce ownership.

## 1. Configure Supabase Auth

1. Create or choose a Supabase project for this environment. It is used for
   authentication only; do not move the Render assignments table to Supabase.
2. In **Project Settings → API Keys**, copy the **publishable key** (or legacy
   `anon` key). Copy the project URL from **Connect** or **Settings → Data API**.
   The same project URL/key must be used by frontend and backend. No service-role
   or secret key is needed anywhere in this app.
3. In **Authentication → Sign In / Providers → Email**, enable email/password
   signup and **Confirm email**. Leave anonymous sign-ins disabled. Set the
   minimum password length to **12** to match the forms. Configure additional
   password protection if your plan supports it.
4. In **Authentication → URL Configuration**, set **Site URL** to the exact
   staging frontend origin, e.g. `https://YOUR-DEV-FRONTEND.onrender.com`.
   Add these exact **Redirect URLs** (replace the placeholder hostname):

   ```text
   http://localhost:5173/dashboard
   http://localhost:5173/reset-password
   https://YOUR-DEV-FRONTEND.onrender.com/dashboard
   https://YOUR-DEV-FRONTEND.onrender.com/reset-password
   ```

5. In **Authentication → Email → SMTP Settings**, configure a production-capable
   SMTP provider, verified sender/domain, host, port, username and password.
   The default Supabase mail service is for testing and restricts recipients;
   it is not sufficient for the 100-student launch target. Review the provider's
   sending limits and Supabase **Authentication → Rate Limits**.
6. Keep the standard confirmation and reset templates using
   `{{ .ConfirmationURL }}`. This SPA uses the Supabase JavaScript implicit
   callback flow: the SDK consumes tokens in the URL fragment. Do not substitute
   an SSR token-hash template without implementing its corresponding endpoint.
7. Test verification and password recovery with an address outside your project
   team after SMTP is configured. Avoid broad production redirect wildcards.

See [password authentication](https://supabase.com/docs/guides/auth/passwords),
[redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), and
[custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp).

## 2. Environment variables

Set these on the **Render Express Web Service**, never the Static Site:

| Variable | Value |
| --- | --- |
| `DATABASE_URL` | Existing environment's PostgreSQL connection string; for staging use staging DB |
| `DATABASE_SSL` | `true` if that connection requires TLS; certificates stay verified |
| `SUPABASE_URL` | `https://YOUR_PROJECT.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | Public publishable or legacy anon key |
| `CORS_ORIGIN` | Exact frontend origin; comma-separated if local access is needed |
| `OPENAI_API_KEY` | Optional server-only project API key |
| `OPENAI_MODEL` | Responses + Structured Outputs compatible model ID available to that OpenAI project |
| `NODE_ENV` | `production` |

Render supplies `PORT`. The API refuses to start without database and Supabase
configuration. Leaving either AI setting empty disables only the AI assistant.
Set provider project spend limits before enabling AI. A ChatGPT subscription
does not supply API credentials. Select a model in your own API project; the
application deliberately does not hardcode one or silently choose an expensive
model. See the [Responses guide](https://developers.openai.com/api/docs/guides/migrate-to-responses).

Set these on the **Render React Static Site** at build time:

| Variable | Value |
| --- | --- |
| `VITE_API_BASE_URL` | `https://YOUR-DEV-API.onrender.com` (no `/api` suffix) |
| `VITE_SUPABASE_URL` | Same Supabase project URL as the backend |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Same public key as the backend |

All `VITE_` values are visible in the browser. Never add database credentials,
Supabase service-role/secret keys, SMTP passwords, or AI API keys there.
Rebuild the Static Site after changing its environment variables.

## 3. Render dev services

- **Web Service**: branch `dev`; root directory `backend`; build command
  `npm ci`; start command `npm start`; health-check path `/api/health`.
- **Static Site**: branch `dev`; root directory `frontend`; build command
  `npm ci && npm run build`; publish directory `dist`.
- In Static Site **Redirects/Rewrites**, add source `/*`, destination
  `/index.html`, action **Rewrite**. This supports refreshing `/dashboard`,
  `/assignments`, `/planner`, `/settings`, `/login`, `/signup`, `/forgot-password`, and `/reset-password` directly.
- Use Node 22.12 or later. Keep production branch settings on `main`.
- Supabase and OpenAI must be reachable by the Express service. Browser CORS
  must match the exact frontend origin, without a trailing slash.

## 4. Existing-data migration

Back up the database before deploying to any environment with real records.
The server runs `migrations/001_private_assignments.sql` then `002_planning.sql` during startup after
creating the original table if absent. The script is repeatable and additive:

- Adds nullable UUID `user_id` plus `(user_id, due)` index.
- Leaves existing rows with `user_id IS NULL`. No rows are deleted or claimed.
- Adds a `CHECK (user_id IS NOT NULL) NOT VALID` constraint: old shared rows
  remain valid legacy data, but new inserts/updates require an owner.
- Adds an AI usage counter table. It stores no messages.
- Migration 002 adds `assignments.subtasks` (JSONB, default empty array) and
  `assistant_usage.last_request_at` for a persistent 10-second AI cooldown.
  Existing assignments, owners, and unclaimed legacy records are preserved.
  Checklist saves update only that field on a row owned by the authenticated user.

Students cannot access unclaimed rows through any API operation. There is no
public claim endpoint. If old records belong to the project owner, an operator
must first verify ownership and the exact Supabase user UUID, then explicitly
assign only individually reviewed record IDs in a database transaction. Example
using parameters through a trusted database client:

```sql
BEGIN;
UPDATE assignments SET user_id = $1::uuid
WHERE id = ANY($2::uuid[]) AND user_id IS NULL
RETURNING id;
-- Review returned IDs, then COMMIT; otherwise ROLLBACK.
```

Do not apply a blanket update or attach records to the first new signup. The
app deliberately has no self-service access to the old shared browser key
`smart-assignment-planner.v1` either. Its content remains unchanged on the old
device. A verified owner can recreate those records while logged into their
own account, or arrange a reviewed import; do not display them to other people
using the same browser.

Supabase user IDs refer to an external identity service, so there is no SQL
foreign key into Supabase Auth. If an account is deleted in Supabase, its Render
records become inaccessible and need a separately reviewed retention/deletion
process. No account deletion UI is included in this release.

Do not roll back to the unauthenticated API against this migrated database:
it would expose owned records, and new inserts would fail the ownership check.
Keep the authenticated API or restore a reviewed backup in an isolated environment.

## 5. Local development and validation

Copy each directory's `.env.example` to `.env` and enter your development values.
Keep `VITE_API_BASE_URL` empty locally; Vite proxies `/api` to port 3001.

```sh
cd backend
npm ci
npm test
npm run dev
# In another terminal:
cd frontend
npm ci
npm test
npm run build
npx playwright install chromium
npm run test:e2e
npm run dev
```

Backend tests use PGlite (PostgreSQL compiled to WASM) and do not touch your
configured database. Browser tests use the actual Supabase client and intercept
provider/API responses. They need no real credentials or paid AI calls.

Before inviting students, manually validate on staging: signup → email link →
login → create assignment → refresh → logout; password reset from a fresh browser;
two separate student accounts; rejected cross-account PUT/DELETE; AI request and
provider-unavailable feedback. Automated mocks cannot confirm real SMTP delivery,
Render configuration, or the selected model's planning quality.

## 6. Structured AI planner

Create an OpenAI API project and a server key. Set `OPENAI_API_KEY` and
`OPENAI_MODEL` in the backend environment only. Choose a model that supports
the Responses API and Structured Outputs. Set provider project budget alerts
and limits available to your account. No model is selected automatically.
The [official Structured Outputs guide](https://developers.openai.com/api/docs/guides/structured-outputs)
describes the SDK format used here.

The planner uses the official `openai` SDK, Zod schemas, `store: false`, a 30-second
timeout, no automatic retries, and at most 4,000 output tokens. A persistent
per-student counter allows 20 requests per database calendar date and a 10-second
cooldown between planner requests. Failed provider attempts count too. These
limits bound per-account use; they are not a global dollar cap. Monitor the
provider dashboard as enrollment grows.

Only the authenticated student's active assignments are loaded by Express.
A breakdown sends only the selected assignment. No email, name, access token,
password, or database credentials are sent to the model. Assignment text and
goals are explicitly untrusted input, and the model has no tools. Zod validates
the output; separate checks reject unknown assignment IDs, excessive session
length, invalid breaks, excess remaining work, or schedules over the time budget.
Invalid or unavailable output returns a friendly error and the frontend displays
a labeled deterministic fallback. AI-generated checklists remain editable drafts
until Save tasks is clicked. Saved task completion does not automatically change
assignment progress, and manually edited estimates may differ from the original estimate.

The older `/api/assistant` plain-text endpoint remains for compatibility and shares
the daily quota; the new UI uses `/api/planner` exclusively. The old endpoint's
text is not used as a structured schedule. To change AI providers, replace
`createPlanningProvider` while retaining the route-level validation contract.

No lint script is configured in the repository. TypeScript compilation, unit/API
tests, and browser flows run in CI. Browser screenshots and traces are uploaded
as CI artifacts on failure. No paid model request or real SMTP delivery is exercised
by the automated tests; complete the staging smoke test above with your own accounts.

### Password recovery sessions

The standard Supabase email link establishes an authenticated session. CrastAway opens its password form after the SDK emits `PASSWORD_RECOVERY`. The browser remembers only the non-secret Supabase session ID to resume the flow across refreshes, tab changes, and direct navigation. Canceling or saving a new password signs out that session with local scope. After saving, the student signs in with the new password.

This route guard controls the CrastAway interface. A recovery access token has the normal authenticated user's API permissions until it expires. Signing out revokes the session's refresh capability. Supabase handles email-link expiry and one-time redemption; a callback fragment containing already-issued, still-valid bearer credentials must be treated as sensitive. The application does not implement server-enforced recovery-only sessions.
