import Link from "next/link";

import AuthShell from "@/features/auth/AuthShell";

export default function RegisterPage() {
  return (
    <AuthShell
      eyebrow="Account creation"
      title="Clara no longer splits customer sign-up into two places."
      description="Customer account creation now starts inside the Clara home onboarding flow. Cleaner sign-up stays in the dedicated application flow."
      highlights={[
        "Customer accounts begin with the Clara conversation on the home page.",
        "Cleaner accounts still use the full application with identity review.",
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
            We keep Clara&apos;s customer onboarding on the home page and leave
            the cleaner application flow in its own dedicated route.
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
              Clara creates the customer account naturally inside the onboarding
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
              Cleaner accounts still require the dedicated application, identity
              review, and manual approval flow.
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
