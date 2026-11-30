# AI planner session limits and corrective retry

The prior plan schema allowed any block up to 480 minutes. The sessionMinutes limit existed only in prompt text and semantic validation, so a schema-valid model response could still fail with session_budget.

Plan requests now use separate study and break schema variants with request-specific maximum durations. Disabled breaks are excluded. Cross-block totals, assignment ownership, remaining workload, and break placement remain strictly validated on the server, both within the provider and at the route boundary.

A semantic plan failure permits one fresh generation with fixed, reason-specific corrective instructions and the same original input. Invalid output is never edited, truncated, persisted, or returned as a valid plan. Structural errors, provider errors, refusals, incomplete responses, and task breakdown failures do not trigger this retry.

Both attempts share a 30-second monotonic deadline and abort signal, with an outer deadline timer and decreasing per-call SDK timeout. SDK transport retries are disabled. Each attempt allows at most 4,000 output tokens. The existing daily limit remains 20 user requests with a 10-second cooldown, including failed requests. An admitted request can now make two model calls (at most 40 calls/day/user), so occasional failures can increase provider cost. A retry is not a second rate-limit admission.

If both drafts fail, the existing 502 error and rule-based fallback remain available. Privacy-safe diagnostics still record the final failure category and reason without user content or tokens.

Tests use mocked OpenAI responses and disposable PGlite databases; they do not contact production. Live model reliability and provider acceptance of the generated schema still require post-release observation. No schema change can guarantee semantic allocation correctness; validation remains authoritative.
