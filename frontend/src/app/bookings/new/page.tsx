import Link from "next/link";

export default function NewBookingPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-6 py-16 text-slate-900">
      <main className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-700">
          Booking
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">
          Start your first cleaning request
        </h1>
        <p className="mt-4 text-sm text-slate-600">
          This is a placeholder route for CLA-8. Booking workflow screens will
          be added in a follow-up task.
        </p>
        <Link
          href="/home"
          className="mt-6 inline-flex rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
        >
          Back to onboarding
        </Link>
      </main>
    </div>
  );
}
