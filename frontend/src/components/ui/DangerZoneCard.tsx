"use client";

import { ErrorMessage } from "@/components/ui";

type DangerZoneCardProps = {
  title: string;
  description: string;
  buttonLabel: string;
  busyLabel: string;
  isBusy: boolean;
  errorMessage: string | null;
  onAction: () => void;
};

export default function DangerZoneCard({
  title,
  description,
  buttonLabel,
  busyLabel,
  isBusy,
  errorMessage,
  onAction,
}: DangerZoneCardProps) {
  return (
    <section className="rounded-2xl border border-border bg-surface/80 p-5 backdrop-blur dark:bg-surface">
      <div className="flex items-center gap-2.5">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-red-100 dark:bg-red-500/15">
          <svg
            aria-hidden="true"
            className="h-3.5 w-3.5 text-red-500 dark:text-red-400"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
            <path d="M12 9v4M12 17h.01" />
          </svg>
        </div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-red-500 dark:text-red-400">
          Danger zone
        </p>
      </div>
      <h2 className="mt-3 text-lg font-semibold tracking-tight text-foreground">
        {title}
      </h2>
      <p className="mt-1.5 max-w-2xl text-sm leading-6 text-muted">
        {description}
      </p>
      {errorMessage ? (
        <div className="mt-4">
          <ErrorMessage message={errorMessage} />
        </div>
      ) : null}
      <button
        type="button"
        onClick={onAction}
        disabled={isBusy}
        className="mt-4 inline-flex justify-center rounded-xl border border-border px-5 py-2.5 text-sm font-medium text-red-600 transition hover:border-red-300 hover:bg-red-50/50 disabled:cursor-not-allowed disabled:opacity-50 dark:text-red-400 dark:hover:border-red-500/40 dark:hover:bg-red-500/20"
      >
        {isBusy ? busyLabel : buttonLabel}
      </button>
    </section>
  );
}
