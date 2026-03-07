import Link from "next/link";

import AuthShell from "@/features/auth/AuthShell";

const loginOptions = [
  {
    href: "/login/customer",
    label: "Customer login",
    description:
      "Access your Clara account, update your profile, and head into booking.",
    eyebrow: "For customers",
  },
  {
    href: "/login/cleaner",
    label: "Cleaner login",
    description:
      "Check application status, review your account details, and stay ready for approval.",
    eyebrow: "For cleaners",
  },
] as const;

export default function LoginPage() {
  return (
    <AuthShell
      eyebrow="Sign in"
      title="Choose the Clara path you need."
      description="Customers and cleaners use the same Clara account system, but the starting point should be obvious. Pick the entry that matches what you need today."
      highlights={[
        "Customer login leads toward account readiness and booking.",
        "Cleaner login keeps applications and profile updates easy to reach.",
        "The Clara home experience stays focused on onboarding the customer path.",
      ]}
    >
      <div className="flex h-full flex-col justify-between">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-slate-500">
            Login destination
          </p>
          <h2 className="mt-3 font-display text-4xl font-semibold tracking-tight text-slate-950">
            Start in the right place.
          </h2>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
            This keeps customer booking access and cleaner application access
            distinct without changing Clara&apos;s main landing page.
          </p>
        </div>

        <div className="mt-8 grid gap-4">
          {loginOptions.map((loginOption) => (
            <Link
              key={loginOption.href}
              href={loginOption.href}
              className="group rounded-[30px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] transition hover:-translate-y-1 hover:border-teal-300 hover:shadow-[0_28px_70px_rgba(15,34,39,0.12)]"
            >
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal-800">
                {loginOption.eyebrow}
              </p>
              <div className="mt-3 flex items-center justify-between gap-4">
                <h3 className="text-2xl font-semibold tracking-tight text-slate-950">
                  {loginOption.label}
                </h3>
                <span className="rounded-full border border-stone-200 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500 transition group-hover:border-teal-300 group-hover:text-teal-800">
                  Open
                </span>
              </div>
              <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600">
                {loginOption.description}
              </p>
            </Link>
          ))}
        </div>

        <div className="mt-8 flex flex-wrap gap-3 text-sm">
          <Link
            href="/#experience"
            className="font-medium text-slate-700 transition hover:text-slate-950"
          >
            New customer? Start account creation on the home page.
          </Link>
          <Link
            href="/cleaners/apply"
            className="font-medium text-teal-700 transition hover:text-teal-800"
          >
            Need a cleaner account? Apply here.
          </Link>
        </div>
      </div>
    </AuthShell>
  );
}
