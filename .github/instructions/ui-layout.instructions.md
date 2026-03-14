---
applyTo: "frontend/src/app/**/page.tsx, frontend/src/features/**/Header.tsx, frontend/src/features/**/*Flow*.tsx, frontend/src/features/**/*Status*.tsx, frontend/src/features/auth/**"
---

# UI layout conventions

## Page types

Clara has two page categories. Every page MUST include `ThemeToggle`.

### Navigation pages (home, profile, bookings)

Use the shared `Header` component (`@/features/onboarding/Header`).
`ThemeToggle` is already inside `Header` — never add a second instance.

### Standalone flow pages (login, cleaner application, cleaner status, onboarding)

Render a minimal top bar. Do not use the full `Header`.

```tsx
<header className="relative z-10 flex items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
  {/* Left: Clara logo link OR contextual eyebrow label */}
  <ThemeToggle />
</header>
```

When `ThemeToggle` sits next to other action buttons (e.g. logout), group
them: `<div className="flex items-center gap-2">`.

## Auth / login pages

Auth pages are focused utility screens. Credentials must be visible without
scrolling on mobile.

- **No product descriptions, subtitles, or marketing copy.** Returning users
  already know what the app does.
- **Allowed text:** an eyebrow (e.g. "WELCOME BACK"), a headline
  (e.g. "Sign in to Clara."), and navigation links (sign up, apply, switch
  role).
- **Desktop:** center the form card, max-width ~440 px, generous whitespace.

## Styling tokens

Always use semantic CSS variables for automatic dark-mode support. Never
hardcode `stone-*`, `slate-*`, or raw hex for surfaces, text, or borders.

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
