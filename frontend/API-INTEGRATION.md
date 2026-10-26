# API integration

The React dashboard uses Express and the existing PostgreSQL assignment database.
Supabase is used only for authentication. Each API request carries the current
session's bearer token; Express verifies it and scopes every query by user UUID.

Local Vite proxies `/api` to `http://localhost:3001`. Render uses the build-time
`VITE_API_BASE_URL` setting. Do not put secret keys in frontend environment files.

Old shared browser assignments are left intact and no longer displayed to each
new account. Database legacy rows are also left unclaimed. See the explicit
[legacy migration and Render setup](../docs/SETUP.md) before deployment.

The dedicated `/planner` page posts preferences to `/api/planner`; it never calls
OpenAI directly. The server validates schema, ownership, remaining work and the
total schedule before returning it. Provider failure leaves a clearly labeled
local fallback. Changing preferences invalidates the previous AI plan. Checklists
load and save through the assignment's owner-checked `/subtasks` endpoint. Drafts
are memory-only until explicitly saved; navigating away discards unsaved work.
