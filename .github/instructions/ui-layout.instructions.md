---
applyTo: "frontend/src/app/**/page.tsx, frontend/src/features/**/Header.tsx, frontend/src/features/**/*Flow*.tsx, frontend/src/features/**/*Status*.tsx, frontend/src/features/auth/**"
---

# UI layout conventions

## Page types and headers

Every user-facing page MUST have a header bar with `ThemeToggle`.
Clara provides two header components to keep placement uniform.

### Navigation pages (home, profile, bookings)

Use `Header` (`@/features/onboarding/Header`). It includes the
Clara logo with tagline, nav links, `ThemeToggle`, and auth
actions. Never add a second `ThemeToggle` on these pages.

### Standalone flow pages (login, cleaner application, onboarding)

Use `MinimalHeader` (`@/features/onboarding/MinimalHeader`). It
renders the same sticky bar (border, backdrop-blur, height) as
`Header` but shows only the Clara logo and `ThemeToggle`. Do not
use the full `Header` and do not add a loose `ThemeToggle`.

Both headers share identical visual treatment:

```text
sticky top-0 z-30 border-b border-border bg-background/80
backdrop-blur-xl  ·  min-h-16  ·  max-w-7xl
```

## Auth / login pages

Auth pages are focused utility screens. Credentials must be
visible without scrolling on mobile.

- **No product descriptions, subtitles, or marketing copy.**
  Returning users already know what the app does.
- **Allowed text:** an eyebrow (e.g. "WELCOME BACK"), a
  headline (e.g. "Sign in to Clara."), and navigation links.
- **Desktop:** center the form card, max-width ~440 px.

## Styling tokens

Always use semantic CSS variables for automatic dark-mode
support. Never hardcode `stone-*`, `slate-*`, or raw hex for
surfaces, text, or borders.

| Element | Pattern |
| ------- | ------- |
| Surface | `bg-surface`, `bg-surface/80` |
| Text | `text-foreground`, `text-muted` |
| Border | `border-border`, `border-border-subtle` |
| Teal | `text-teal`, `from-teal-light to-teal-bright` |
| Card | `rounded-[28px] border border-border bg-surface/80` |
| Input | `rounded-2xl border border-border bg-surface-alt` |
| Button | `rounded-full bg-linear-to-r from-teal-light …` |
| Eyebrow | `text-xs font-semibold uppercase text-teal` |
