---
applyTo: "backend/**/*, Taskfile.yml, compose.yaml"
---

# Backend instructions

## Scope boundary

- Keep all backend logic within `backend/`. Do not import from `frontend/`.
- Cross-repo changes are allowed only when required by the task.
- Update `.env.example` / README when backend env vars or workflows change.

## Technology stack & standards

- Framework: Litestar (`litestar[standard]`). Prefer `async def` handlers for
  IO.
- ORM: SQLAlchemy via Advanced Alchemy (async, Postgres via `asyncpg`).
- API: REST controllers under `backend/src/backend/apps/**/controllers.py`.
- Python: `>=3.14` (modern typing; keep type hints accurate for `ty`).
- Settings/validation: `pydantic-settings` (Pydantic v2).
- Package manager: `uv` (`uv.lock` exists). Do not add packages without explicit
  permission.

## Conventions

- Follow existing Litestar conventions and project structure.
- Avoid drive-by refactors; change only what the task requires.

## Code organization

- Keep handlers thin and readable. Move multi-step logic into local
  `services.py` modules.
- Keep auth/session helpers in `backend/src/backend/auth/`.

## Database & migrations

- Do not manually change DB schema/state outside the migration workflow.
- Any SQLAlchemy model/table change requires a migration and a note on how to
  apply it.
- Prefer Taskfile workflows. If a required workflow is missing,
  add a Task target rather than documenting manual commands.
- AI agents must not hand-create migration files from scratch.
- AI agents must generate migration files using Taskfile commands only.
- Default migration generation path for AI agents: `task backend:migrations:make`
  (autogenerate).
- If autogenerate is insufficient (for example: data backfills, custom SQL,
  ordering-sensitive upgrades/downgrades), AI agents must use
  `task backend:migrations:make:empty` and then manually populate
  `schema_upgrades`, `data_upgrades`, `schema_downgrades`, and
  `data_downgrades` as needed.
- AI agents may edit migration contents after generation, including custom
  upgrade/downgrade data logic.
- If migrations are executed, validate reversibility by running
  `task backend:migrations:migrate` and `task backend:migrations:revert`, then
  re-apply migrations unless instructed otherwise.

## REST endpoints (Litestar controllers)

- REST endpoints live in `backend/src/backend/apps/**/controllers.py` and should
  use Litestar `Controller` classes.
- Prefer `msgspec.Struct` for request/response bodies (Pydantic only for
  settings).
- Keep handlers thin; move non-trivial logic into `services.py`.
- Pagination (lists):
  - Prefer cursor/keyset pagination over offsets.
  - Use Litestar’s `AbstractAsyncCursorPaginator` and return
    `{ items: [...], page: { next_cursor, limit, has_next } }`.
  - If filters/sorts change, clients should reset pagination (`cursor` must not
    be reused across changed filters).

## Backend entity definition (when creating a new entity)

### Naming conventions

| Layer       | Pattern              | Example          |
| ----------- | -------------------- | ---------------- |
| Model (ORM) | `{Entity}Model`      | `UserModel`      |
| Service     | `{Entity}Service`    | `UserService`    |
| Controller  | `{Entity}Controller` | `UserController` |
| Admin View  | `{Entity}AdminView`  | `UserAdminView`  |
| Table name  | lowercase singular   | `"user"`         |

### File structure

```text
backend/src/backend/
├── apps/{app_name}/
│   ├── __init__.py
│   ├── models.py           # SQLAlchemy models
│   ├── services.py         # Service + Repository
│   ├── schemas.py          # Request/response payload structs
│   └── controllers.py      # REST endpoints
└── admin/views/
    ├── __init__.py         # ADMIN_VIEWS registry
    └── {entity}.py         # Admin view for entity
```

### Required steps

1. Model (`models.py`)
   - Inherit from `IdentityAuditBase`.
   - Use `Mapped[]` with `mapped_column()`.
   - Set `__tablename__` to lowercase singular.
2. Service (`services.py`)
   - Inherit from `SQLAlchemyAsyncRepositoryService[EntityModel]`.
   - Define nested `Repo` with `model_type`.
3. Schemas (`schemas.py`)
   - Define request/response structs for create/update/read flows.
4. Controller (`controllers.py`)
   - Add endpoints using Litestar route decorators.
   - Validate auth/session requirements in handlers.
5. Admin view (`backend/src/backend/admin/views/{entity}.py`)
   - Inherit from `ModelView`, set label/name/identity, and export `view`.
6. Admin registration (`backend/src/backend/admin/views/__init__.py`)
   - Add the new view to `ADMIN_VIEWS`.
7. Migration
   - Generate and apply a migration using Taskfile targets.
   - For AI agents: use `task backend:migrations:make` by default; use
     `task backend:migrations:make:empty` only when autogenerate is not
     sufficient, then fill the migration manually.

## Validation workflow

Before declaring a backend task complete:

- Run `task backend:format`, `task backend:lint`, `task backend:typecheck`,
  `task backend:test`.
