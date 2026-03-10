import Link from "next/link";

import AuthShell from "@/features/auth/AuthShell";

const loginOptions = [
  {
    href: "/login/customer",
    label: "Customer login",
    description:
      "Booking access, profile updates, and customer account details.",
    eyebrow: "For customers",
  },
  {
    href: "/login/cleaner",
    label: "Cleaner login",
    description:
      "Application status, cleaner profile updates, and approval progress.",
    eyebrow: "For cleaners",
  },
] as const;

export default function LoginPage() {
  return (
    <AuthShell
      eyebrow="Sign in"
      title="Choose your Clara login."
      description="Pick the account access that matches what you need right now: booking as a customer or status updates as a cleaner."
      highlights={[
        "Customer access stays focused on booking and account readiness.",
        "Cleaner access stays focused on applications and profile updates.",
      ]}
    >
      <div className="flex h-full flex-col gap-8 lg:justify-between">
        <div className="max-w-2xl">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500">
            Select access
          </p>
          <p className="mt-2 text-sm leading-6 text-slate-600 sm:hidden">
            Pick customer or cleaner access.
          </p>
          <h2 className="mt-3 hidden font-display text-3xl font-semibold tracking-tight text-slate-950 sm:block sm:text-4xl">
            Go straight to the right account.
          </h2>
          <p className="mt-3 hidden text-sm leading-6 text-slate-600 sm:block sm:text-base">
            Choose the Clara login you already use. New accounts still start
            from the main site or the cleaner application flow.
          </p>
        </div>

        <div className="grid gap-3 sm:gap-4">
          {loginOptions.map((loginOption) => (
            <Link
              key={loginOption.href}
              href={loginOption.href}
              className="group rounded-[26px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] transition hover:-translate-y-1 hover:border-teal-300 hover:shadow-[0_28px_70px_rgba(15,34,39,0.12)] sm:p-6"
            >
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-800">
                {loginOption.eyebrow}
              </p>
              <div className="mt-3 flex items-center justify-between gap-4">
                <h3 className="text-2xl font-semibold tracking-tight text-slate-950">
                  {loginOption.label}
                </h3>
                <span className="rounded-full border border-stone-200 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 transition group-hover:border-teal-300 group-hover:text-teal-800">
                  Continue
                </span>
              </div>
              <p className="mt-2 max-w-xl text-sm leading-6 text-slate-600">
                {loginOption.description}
              </p>
            </Link>
          ))}
        </div>

        <div className="flex flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:gap-3">
          <Link
            href="/#experience"
            className="font-medium text-slate-700 transition hover:text-slate-950"
          >
            New customer? Start on the home page.
          </Link>
          <Link
            href="/cleaners/apply"
            className="font-medium text-teal-700 transition hover:text-teal-800"
          >
            Need cleaner access? Apply here.
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
