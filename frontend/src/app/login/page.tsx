import Image from "next/image";
import Link from "next/link";

import LoginForm from "@/features/auth/LoginForm";
import ThemeToggle from "@/features/onboarding/ThemeToggle";

export default function LoginPage() {
  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute -right-24 top-32 h-72 w-72 rounded-full bg-teal-glow/30 blur-3xl" />
        <div className="absolute -left-16 bottom-24 h-56 w-56 rounded-full bg-teal/10 blur-3xl" />
        <div className="absolute right-1/4 top-2/3 h-40 w-40 rounded-full bg-amber-500/5 blur-3xl" />
      </div>

      <header className="relative z-10 flex items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="h-9 w-9 overflow-hidden rounded-xl ring-1 ring-border">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              className="h-full w-full"
            />
          </div>
          <p className="font-display text-xl font-semibold leading-none tracking-tight text-foreground">
            Clara
          </p>
        </Link>
        <ThemeToggle />
      </header>

      <main className="relative z-10 flex flex-1 items-center justify-center px-4 pb-16 sm:px-6">
        <div className="w-full max-w-[440px]">
          <div className="rounded-[28px] border border-border bg-surface/80 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur-sm sm:p-8">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal">
              Welcome back
            </p>
            <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl">
              Sign in to Clara.
            </h1>
            <p className="mt-2 text-sm leading-6 text-muted">
              Bookings, profile updates, and cleaner status in one place.
            </p>

            <div className="mt-8">
              <LoginForm
                submitLabel="Sign in"
                footer={
                  <div className="flex flex-col gap-2 text-center text-sm">
                    <Link
                      href="/#experience"
                      className="font-medium text-muted transition hover:text-foreground"
                    >
                      New customer? Start on the home page.
                    </Link>
                    <Link
                      href="/cleaners/apply"
                      className="font-medium text-teal transition hover:text-foreground"
                    >
                      Want to clean with Clara? Apply here.
                    </Link>
                  </div>
                }
              />
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
