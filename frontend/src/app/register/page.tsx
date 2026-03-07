import Link from "next/link";

import AuthShell from "@/features/auth/AuthShell";

export default function RegisterPage() {
  return (
    <AuthShell
      eyebrow="Account creation"
      title="Clara no longer splits customer sign-up into two places."
      description="Clara now starts sign-up on the home onboarding flow, while cleaner applications stay in their own dedicated route."
      highlights={[
        "Start on the home page for the Clara onboarding flow.",
        "Use the dedicated application when applying as a cleaner.",
        "This route stays available as a compatibility bridge for older links.",
      ]}
    >
      <div className="space-y-6">
        <div className="space-y-3">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500">
            Where to go now
          </p>
          <h2 className="font-display text-4xl font-semibold tracking-tight text-slate-950">
            Pick the right sign-up path.
          </h2>
          <p className="max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
            Clara keeps the home onboarding flow and the cleaner application
            path clearly separated.
          </p>
        </div>

        <div className="grid gap-4">
          <Link
            href="/#experience"
            className="rounded-[30px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] transition hover:-translate-y-1 hover:border-teal-300 hover:shadow-[0_28px_70px_rgba(15,34,39,0.12)]"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-800">
              Customer sign-up
            </p>
            <h3 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">
              Start on the Clara home page
            </h3>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Clara creates the profile naturally inside the onboarding
              experience before the booking flow continues.
            </p>
          </Link>

          <Link
            href="/cleaners/apply"
            className="rounded-[30px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] transition hover:-translate-y-1 hover:border-teal-300 hover:shadow-[0_28px_70px_rgba(15,34,39,0.12)]"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-800">
              Cleaner sign-up
            </p>
            <h3 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">
              Apply as a cleaner
            </h3>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              This route still handles identity review and the manual approval
              flow.
            </p>
          </Link>
        </div>

        <div className="flex flex-wrap gap-3 text-sm">
          <Link
            href="/login"
            className="font-medium text-slate-700 transition hover:text-slate-950"
          >
            Already have an account? Go to login.
          </Link>
          <Link
            href="/"
            className="font-medium text-teal-700 transition hover:text-teal-800"
          >
            Back to Clara home
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
