---
applyTo: "frontend/src/app/**/page.tsx, frontend/src/features/**/Header.tsx, frontend/src/features/**/*Flow*.tsx, frontend/src/features/**/*Status*.tsx, frontend/src/features/auth/**"
---

# UI layout conventions

## Page types and ThemeToggle

Every user-facing page MUST include a `ThemeToggle`.
Clara uses two placement patterns.

### Public navigation pages (landing, public home)

Use `Header` (`@/features/onboarding/Header`). It includes the
Clara logo with tagline, nav links, `ThemeToggle`, and auth
actions in a sticky bordered bar.

### Authenticated workspace pages

Covers customer bookings/settings and cleaner
dashboard/bookings/settings.

Use a workspace shell (`CustomerWorkspaceShell` or
`CleanerWorkspaceShell`). The shell provides a sidebar
(desktop) or mobile header + drawer with `ThemeToggle`,
navigation, and logout built in. Pages inside the shell
render content only -- no header bar or standalone
`ThemeToggle` needed.

### Focused flow pages (login, cleaner application, status, onboarding)

No header bar. Two sub-patterns:

**Login** (single-screen): Logo centered above the card,
`ThemeToggle` absolute top-right. Entire layout is vertically
centered.

**Multi-step flows** (cleaner application, status, onboarding):
A transparent flex row at the top of the document flow (not
sticky, no border, no background). Logo link left, ThemeToggle
right:

```tsx
<div className="relative z-10 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6">
  <Link href="/" className="flex items-center gap-2">
    <Image … /> <span>Clara</span>
  </Link>
  <ThemeToggle />
</div>
```

This matches top-tier SaaS patterns (Vercel, Supabase, Linear,
Stripe) where focused flows are bar-less and immersive.

## Auth / login pages

Auth pages are focused utility screens. Credentials must be
visible without scrolling on mobile.

- **No header bar, no product copy.** Logo + tagline live
  above the card; ThemeToggle floats top-right.
- **Centered card:** max-width ~400 px, glass effect
  (`bg-surface/60 backdrop-blur-xl border-border/60`).
- **Inside card:** heading + subtitle + form only.
- **Below card:** navigation links (create account, apply).

## Typography

Primary font: Inter (`font-sans`). No serif fonts.
Use `font-bold` for headings, `font-medium` or `font-normal`
for body. Use `tracking-tight` for large headings and
`tracking-wider` for eyebrows/labels.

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
| Card | `rounded-2xl bg-surface shadow-sm` |
| Input | `rounded-xl border-border bg-surface-alt/80` |
| Button | `rounded-xl bg-linear-to-r from-teal-light …` |
| Eyebrow | `text-xs font-semibold uppercase tracking-wider text-teal` |
| Shadow | `shadow-sm` or `shadow-md` (never custom `shadow-[…]`) |
| Focus | `focus:ring-2 focus:ring-teal/50 focus:outline-none` |
