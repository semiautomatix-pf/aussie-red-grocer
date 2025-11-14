# Repository Guidelines

## Project Structure & Module Organization
Core logic lives in `src`. Use `src/modules` for reusable commerce modules (each module exports an `index.ts`, `service.ts`, and optional `models/`). `src/api` mirrors route paths, `src/workflows` coordinates long-running jobs, and `src/subscribers`/`src/jobs` react to events. Admin assets sit in `src/admin`, seed utilities in `src/scripts`, and any observability hook in `instrumentation.ts`. Configuration defaults are centralized in `medusa-config.ts`, while black-box integration specs live in `integration-tests/http` alongside the shared Jest setup file.

## Build, Test, and Development Commands
- `npm run dev` – Medusa develop server on port 9001 with live reload.
- `npm run start` – Runs the compiled `.medusa/server` bundle for production-style smoke tests.
- `npm run build` – Executes `medusa build`, bundling workflows, modules, and admin artifacts.
- `npm run seed` – Calls `medusa exec ./src/scripts/seed.ts` to load baseline catalog data.
- `npm run test:unit` / `test:integration:http` / `test:integration:modules` – Jest suites filtered via `TEST_TYPE`; prefer the narrowest suite that exercises your change.

## Coding Style & Naming Conventions
TypeScript (ES2021 target, strict null checks) is mandatory; stick to two-space indentation and keep imports absolute where possible. Name services and workflow handlers with `PascalCase`, functions/variables with `camelCase`, and exported module tokens with `SCREAMING_SNAKE_CASE`. Directory names follow kebab-case so API folders match URL segments. Keep shared helpers colocated with the feature they serve to avoid a monolithic utils folder.

## Testing Guidelines
Jest (`jest.config.js`) uses `@swc/jest`, Node environment, and `integration-tests/setup.js` for env loading. Place fast assertions in `src/**/__tests__/**/*.unit.spec.ts`, module-level specs under `src/modules/*/__tests__/`, and HTTP contract tests in `integration-tests/http/*.spec.ts`. Seed only the data a test needs and prefer behavior-focused assertions so refactors do not break the suite.

## Commit & Pull Request Guidelines
The branch currently lacks history; start with Conventional Commit prefixes (`feat:`, `fix:`, `chore:`) and keep each commit scoped to one concern including tests/docs. Pull requests should explain the business goal, list notable changes, reference an issue or ticket, and note which test command ran. Attach screenshots or API responses for customer-facing updates.

## Configuration & Instrumentation
All secrets (database URL, CORS domains, JWT/cookie secrets) load through `medusa-config.ts` via `.env`; document new keys when adding them. Uncomment `instrumentation.ts` to register OpenTelemetry exporters (Zipkin scaffold included) and scope instrumentation to only the domains you need to keep traces readable.
