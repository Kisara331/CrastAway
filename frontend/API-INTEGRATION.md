# API integration

The React dashboard uses Express and the existing PostgreSQL assignment database.
Supabase is used only for authentication. Each API request carries the current
session's bearer token; Express verifies it and scopes every query by user UUID.

Local Vite proxies `/api` to `http://localhost:3001`. Render uses the build-time
`VITE_API_BASE_URL` setting. Do not put secret keys in frontend environment files.

Old shared browser assignments are left intact and no longer displayed to each
new account. Database legacy rows are also left unclaimed. See the explicit
[legacy migration and Render setup](../docs/SETUP.md) before deployment.
