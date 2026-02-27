# AGENTS.md

## General Instruction

- Use tasks defined in [Taskfile.yml](Taskfile.yml) as the source
  of truth and first choice for running project commands.
- If a needed operation is not represented as a task, you may use direct
  commands that are appropriate for the repository.
- Keep Taskfile focused on project workflows; routine shell/git commands
  (for example `git`, `ls`, `rm`) do not need Taskfile targets.

## Prompt-Scoped Command Exception

- If a command is explicitly documented in a prompt file under
  [`.github/prompts/`](.github/prompts/), that command is allowed when running
  that specific prompt.
- If both a Taskfile task and an explicit prompt command exist for the same
  operation, prefer the Taskfile task.
- For recurring workflows, add/update a Taskfile task and then update the prompt
  to call the task so the workflow remains single-sourced.

## Canonical Rule Source

- Canonical coding policies live in [`.github/instructions/`](.github/instructions/).
- `AGENTS.md` files are cross-agent adapters and should reference canonical
  instruction files instead of duplicating their policy bodies.

## Routing by Path

- `backend/`: apply
  [`.github/instructions/backend.instructions.md`](.github/instructions/backend.instructions.md)
  and
  [`.github/instructions/python.instructions.md`](.github/instructions/python.instructions.md).
- `frontend/`: apply
  [`.github/instructions/frontend.instructions.md`](.github/instructions/frontend.instructions.md)
  and
  [`.github/instructions/typescript.instructions.md`](.github/instructions/typescript.instructions.md).

## Precedence and Conflicts

- The most specific `AGENTS.md` in scope applies first (for example,
  `backend/AGENTS.md` or `frontend/AGENTS.md` over this file for matching
  paths).
- Avoid policy duplication across `AGENTS.md` and
  `.github/instructions/*.instructions.md`.

## Cursor Cloud specific instructions

### Services overview

Clara is a full-stack cleaning marketplace with four required services:

| Service | Start command | Port | Notes |
|---|---|---|---|
| DB + PostGIS | `task infra:up` (Docker) | dynamic (see `task infra:env`) | Also starts Redis |
| Redis | (started with `task infra:up`) | dynamic | Celery broker |
| Backend (Litestar) | `task backend:dev` | 8000 | Auto-runs migrations on start |
| Frontend (Next.js) | `task frontend:dev` | 3000 | Connects to backend at `:8000/api` |
| Celery Worker | `task worker:dev` | — | Background jobs |
| Celery Beat | `task beat:dev` | — | Periodic scheduler |

### Startup sequence

1. Start Docker daemon: `sudo dockerd &` (wait ~5 seconds, then `sudo chmod 666 /var/run/docker.sock`).
2. Copy env files if missing: `cp -n .env.example .env && cp -n backend/.env.example backend/.env && cp -n frontend/.env.local.example frontend/.env.local`.
3. Start infrastructure: `task infra:up` (DB + Redis in Docker).
4. Start backend: `task backend:dev` (runs migrations automatically, then serves on `:8000`).
5. Start worker + beat in background: `task worker:dev` and `task beat:dev`.
6. Start frontend: `task frontend:dev` (serves on `:3000`).
7. Create admin user (first time): `task backend:create-admin-user -- --email admin@local.dev --password <choose-a-password>`.

### Non-obvious caveats

- **Docker-in-Docker**: This VM uses `fuse-overlayfs` storage driver and `iptables-legacy`. Docker is installed with `sudo` but the socket must be made accessible (`chmod 666 /var/run/docker.sock`).
- **Dynamic ports**: DB/Redis ports are derived from the workspace path hash (see `task infra:env`). The Taskfile automatically passes these to backend commands.
- **Python 3.14**: The backend requires Python >= 3.14. `uv` automatically downloads the correct CPython version when running `uv sync`.
- **esbuild/msw build scripts**: `frontend/pnpm-workspace.yaml` must include `esbuild` and `msw` in `onlyBuiltDependencies` for Vite/Vitest to work. If these are missing, `pnpm install` will silently skip their build scripts and tools like Vitest will fail.
- **Lint/test/build commands**: See `Taskfile.yml` and the README for all available `task` commands. Key ones: `task backend:check`, `task backend:test`, `task frontend:check`, `task frontend:test:unit:run`, `task validate`.
