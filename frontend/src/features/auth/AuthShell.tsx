import Link from "next/link";
import type { ReactNode } from "react";

type AuthShellProps = {
  children: ReactNode;
  description: string;
  eyebrow: string;
  highlights?: readonly string[];
  title: string;
};

const defaultHighlights = [
  "A clear split for customers and cleaners.",
  "Familiar account surfaces that still feel like Clara.",
  "Fast access to booking, profile, and application status.",
] as const;

export default function AuthShell({
  children,
  description,
  eyebrow,
  highlights = defaultHighlights,
  title,
}: AuthShellProps) {
  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-4 text-slate-900 sm:px-6 sm:py-6 lg:px-8 lg:py-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[30rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.16),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.14),_transparent_30%)]"
      />
      <div
        aria-hidden="true"
        className="absolute right-[-4rem] top-40 h-72 w-72 rounded-full bg-teal-100/70 blur-3xl"
      />

      <main className="relative mx-auto flex w-full max-w-7xl flex-col gap-4 lg:grid lg:min-h-[calc(100vh-3rem)] lg:grid-cols-[1.05fr_0.95fr] lg:gap-6">
        <section className="order-1 rounded-[32px] border border-white/85 bg-[rgba(255,252,247,0.94)] p-4 shadow-[0_26px_80px_rgba(15,34,39,0.1)] sm:p-6 lg:order-2 lg:rounded-[38px] lg:p-10">
          <div className="rounded-[28px] bg-[linear-gradient(160deg,_rgba(18,53,58,0.98)_0%,_rgba(24,82,82,0.94)_52%,_rgba(31,111,102,0.88)_100%)] p-5 text-white shadow-[0_24px_70px_rgba(15,34,39,0.18)] lg:hidden">
            <div className="flex items-center justify-between gap-4">
              <Link
                href="/"
                className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-semibold text-white/92 transition hover:bg-white/16"
              >
                Clara
              </Link>
              <Link
                href="/"
                className="text-sm font-medium text-white/72 transition hover:text-white"
              >
                Back to home
              </Link>
            </div>

            <div className="mt-8 max-w-xl space-y-3">
              <p className="text-xs font-semibold uppercase tracking-[0.28em] text-teal-100">
                {eyebrow}
              </p>
              <h1 className="font-display text-4xl font-semibold leading-none tracking-tight">
                {title}
              </h1>
              <p className="max-w-lg text-sm leading-6 text-slate-100/78">
                {description}
              </p>
            </div>
          </div>

          <div className="mt-6 lg:mt-0">{children}</div>
        </section>

        <section className="order-2 hidden overflow-hidden rounded-[38px] border border-white/80 bg-[linear-gradient(160deg,_rgba(18,53,58,0.96)_0%,_rgba(24,82,82,0.92)_52%,_rgba(31,111,102,0.86)_100%)] p-6 text-white shadow-[0_28px_90px_rgba(15,34,39,0.18)] sm:p-8 lg:order-1 lg:block lg:p-10">
          <div className="flex items-center justify-between gap-4">
            <Link
              href="/"
              className="inline-flex items-center rounded-full border border-white/15 bg-white/10 px-4 py-2 text-sm font-semibold text-white/92 transition hover:bg-white/16"
            >
              Clara
            </Link>
            <Link
              href="/"
              className="text-sm font-medium text-white/72 transition hover:text-white"
            >
              Back to home
            </Link>
          </div>

          <div className="mt-16 max-w-xl space-y-6 lg:mt-20">
            <p className="text-sm font-semibold uppercase tracking-[0.26em] text-teal-100">
              {eyebrow}
            </p>
            <h1 className="font-display text-5xl font-semibold leading-[0.95] tracking-tight sm:text-6xl">
              {title}
            </h1>
            <p className="max-w-lg text-base leading-7 text-slate-100/80 sm:text-lg">
              {description}
            </p>
          </div>

          <div className="mt-12 grid gap-3 sm:grid-cols-2">
            {highlights.map((highlight) => (
              <article
                key={highlight}
                className="rounded-[26px] border border-white/12 bg-white/10 p-5 backdrop-blur"
              >
                <p className="text-sm leading-6 text-white/84">{highlight}</p>
              </article>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
