# Clara Greptile Review Context

Use the same instruction hierarchy used by coding agents in this repository.

## Rule hierarchy

1. Start with `AGENTS.md` at the repo root for routing and command policy.
2. Follow the canonical rules in `.github/instructions/*.instructions.md` for
   the relevant path/language.
3. Use the more specific router files (`backend/AGENTS.md`, `frontend/AGENTS.md`)
   for path-local delegation.
4. Prefer Taskfile workflows (`task ...`) before ad-hoc commands when a task
   exists.

## Backend runtime/tooling context

- Backend Python runtime is **3.14** (see `backend/.python-version` and
  `backend/pyproject.toml`).
- Backend Python/tooling rules should respect the py314 target and ty/ruff
  configuration in `backend/pyproject.toml`.

## Review behavior guidance

- Treat `.github/instructions/` as canonical; avoid contradicting or duplicating
  those rules in comments.
- Apply backend + Python rules to backend changes, frontend + TypeScript rules
  to frontend changes.
- Favor high-signal correctness/architecture feedback over stylistic churn when
  the canonical rules already define tooling/formatting.
