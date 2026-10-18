# PostgreSQL API integration

The React dashboard now uses Express + PostgreSQL for assignment CRUD.
The planner's priority algorithm and study plan remain client-side computations over server data.

## Run locally

1. Start the Docker PostgreSQL container: `docker start planner-postgres` (only if it is stopped).
2. In `backend/`, make sure `.env` is configured; run `npm run dev` (Express on port 3001).
3. In `frontend/`, run `npm run dev` (Vite on port 5173).
4. Open http://localhost:5173 and add an assignment.
5. Confirm it appears at http://localhost:3001/api/assignments; refresh the frontend.

Vite proxies requests starting with `/api` to the backend. Do not add localhost:3001 to the frontend source; in production Nginx will proxy `/api` to Express.

## Migrating previous browser assignments

The old localStorage key `smart-assignment-planner.v1` is **read but not overwritten**. When valid legacy records exist, the UI offers an explicit **Import saved browser assignments** button. No automatic migration occurs. Import creates the records in PostgreSQL; existing IDs are skipped on repeated imports.

## Checks

From `frontend/` run `npm test` and `npm run build`.
From `backend/` run `npm test`.

## Deployment warning

The existing backend does not have user authentication or authorization. Do not deploy an internet-accessible assignment CRUD API for real users until you add access controls and separate records per user. The local integration is for MVP development/testing.
