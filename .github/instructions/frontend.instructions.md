---
applyTo: "frontend/**/*, Taskfile.yml, compose.yaml"
---

# Frontend instructions

## Scope boundary

- Keep all frontend logic within `frontend/`. Do not import from `backend/`.
- Cross-repo changes are allowed only when required by the task.
- Update `.env` examples and README when frontend workflows/env vars change.

## Technology stack & standards

- Framework: Next.js 16 (App Router).
- Runtime: Node.js 24.
- Styling: Tailwind CSS 4. Follow existing utility patterns.
- Language: TypeScript with strict typing; avoid `any`.
- Package manager: `pnpm` (`pnpm-lock.yaml`). Do not add packages without
  explicit permission.
- Data fetching: REST via shared client utilities in `src/lib/`.
- Linting/formatting: Biome; use `task frontend:check`.

## Conventions

- Follow existing Next.js conventions and project structure.
- Avoid drive-by refactors; change only what the task requires.

## Code organization

- `src/app/`: routes, layouts, `loading.tsx`, `error.tsx`.
- `src/components/`: reusable UI components.
- `src/features/`: domain features and UI flows.
- `src/lib/`: shared utilities (REST client, helpers).
- `src/stories/`: Storybook stories.

## Server vs Client Components

- Default to Server Components for static content and server-side fetching.
- Use `"use client"` only when state/effects/browser APIs are required.
- Place `"use client"` at the top of the file.
- Keep Client Components near leaves where possible.

## API integration

- Prefer typed helpers in `src/lib/restClient.ts` for API calls.
- Keep request/response mapping close to the call site.
- Handle auth/session expiration consistently.

## Component development & testing

- Create stories for new UI components where appropriate.
- Testing hierarchy:
  - Unit/Component: Vitest (`task frontend:test:unit:run`).
  - Story tests: `task frontend:test:story:run`.
  - E2E: Playwright (`task frontend:test:e2e`).
- Implement `loading.tsx` and `error.tsx` where meaningful.

## Validation workflow

Before declaring a frontend task complete:

- Run `task frontend:format` and `task frontend:check`.
- Ensure `task frontend:check:types`, `task frontend:test:unit:run`, and
  `task frontend:test:story:run` pass.
- Verify accessibility and responsive behavior.
- Check env examples if new environment variables were introduced.
