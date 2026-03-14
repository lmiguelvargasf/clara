---
applyTo: "frontend/src/app/**/page.tsx, frontend/src/features/**/Header.tsx, frontend/src/features/**/*Flow*.tsx, frontend/src/features/**/*Status*.tsx, frontend/src/features/auth/**"
---

# UI layout conventions

## Page types and headers

Every user-facing page MUST include a `ThemeToggle`.

### Navigation pages (home, profile, bookings)

Use `Header` (`@/features/onboarding/Header`). It includes the
Clara logo with tagline, nav links, `ThemeToggle`, and auth
actions. Never add a second `ThemeToggle` on these pages.

### Multi-step flow pages (cleaner application, status, onboarding)

Use `MinimalHeader` (`@/features/onboarding/MinimalHeader`).
Same sticky bar as `Header` (border, backdrop-blur, height) but
shows only Clara logo + tagline + `ThemeToggle`.

### Single-purpose utility pages (login)

No header bar. Full-viewport centered layout with the logo and
brand above the form card. `ThemeToggle` is positioned
absolutely in the top-right corner. This matches best-in-class
SaaS patterns (Vercel, Supabase, Linear, Stripe).

`Header` uses a bordered bar (`border-b border-border
bg-background/80 min-h-16`). `MinimalHeader` uses a lighter,
borderless bar (`bg-background/60 min-h-14`) for a smoother
transition from login to multi-step flows.

## Auth / login pages

Auth pages are focused utility screens. Credentials must be
visible without scrolling on mobile.

- **No header bar, no product copy.** Logo + tagline live
  above the card; ThemeToggle floats top-right.
- **Centered card:** max-width ~400 px, glass effect
  (`bg-surface/60 backdrop-blur-xl border-border/60`).
- **Inside card:** heading + subtitle + form only.
- **Below card:** navigation links (create account, apply).

## Styling tokens

Always use semantic CSS variables for automatic dark-mode
support. Never hardcode `stone-*`, `slate-*`, or raw hex for
surfaces, text, or borders.

| Element | Pattern |
| ------- | ------- |
| Surface | `bg-surface`, `bg-surface/60` |
| Text | `text-foreground`, `text-muted` |
| Border | `border-border`, `border-border/60` |
| Teal | `text-teal`, `from-teal-light to-teal-bright` |
| Card | `rounded-3xl bg-surface/60 backdrop-blur-xl` |
| Input | `rounded-xl border-border bg-surface-alt/80` |
| Button | `rounded-xl bg-linear-to-r from-teal-light …` |
| Eyebrow | `text-xs font-semibold uppercase text-teal` |
