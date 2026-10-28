# Stage 3 — Dark Mode

CrastAway supports Light, Dark and System in Account Settings > Appearance. System is the default and follows live operating-system changes. A keyboard-accessible Dark mode toggle in navigation and on authentication pages switches to an explicit light/dark preference; select System in settings to resume automatic changes.

The preference uses the browser-local `crastaway-theme` key, survives reload/logout, and synchronizes between tabs. It is not an account database setting and does not synchronize across devices. If storage is blocked, switching still works for the current visit. Invalid stored values fall back to System.

`public/theme-init.js` runs before React/styles to set the initial appearance. `Theme.tsx` manages the shared state, system-change subscription and accessible controls. `theme.css` defines shared canvas, surface, text and border roles, maps existing light-brand shades to those dark roles, and adapts the existing Tailwind palette. Calendar event categories retain muted distinguishing colors. Charts, native controls, focus rings, notifications and dialogs follow the theme. Reduced-motion rules remain in effect. No dependencies, backend logic, database records or scheduling rules changed.

## Validation

Local checks: 47 backend tests, 9 frontend unit tests, 17 Chromium browser tests, both TypeScript projects and Vite production build. Theme coverage includes explicit/system choices, persistence, cross-tab updates, live OS changes, blocked storage, pre-React initialization, keyboard focus, reduced motion and representative page/dialog colors. Existing calendar, recovery and adaptive approval regressions remain covered. Dark authentication, dashboard and mobile adaptive screenshots were inspected.

The build reports a non-blocking chunk-size warning: the main JavaScript chunk is approximately 500.4 kB before gzip (147 kB compressed). Browser automation uses mocked authentication/API responses; backend tests use disposable PGlite instances. No live service or existing database was used.

## Manual checks recommended

- On an isolated local test setup, switch all three choices, refresh and change the OS preference while System is selected.
- Check desktop and phone layouts, keyboard-only navigation, native date/select controls and screen-reader toggle announcements, particularly in Safari/Firefox (automated coverage is Chromium).
- Review populated AI plans, assignment states, calendar event categories, Recovery previews and adaptive before/after dialogs in both themes. Check readability under your screen brightness and zoom settings.
- If a future hosting CSP is tightened, allow the same-origin `/theme-init.js` script so the pre-React theme initialization can run.

No deployment, service flag change or database migration was performed. Commits use `[skip render]`. Stage 4 has not started.