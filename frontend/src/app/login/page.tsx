import Image from "next/image";
import Link from "next/link";

import LoginForm from "@/features/auth/LoginForm";
import ThemeToggle from "@/features/onboarding/ThemeToggle";

export default function LoginPage() {
  return (
    <div className="relative flex min-h-[100dvh] items-center justify-center overflow-hidden px-4 py-12 sm:px-6">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0">
        <div className="absolute left-1/2 top-1/3 h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-glow/20 blur-[160px]" />
        <div className="absolute right-[12%] top-[18%] h-36 w-36 rounded-full bg-teal/8 blur-[100px]" />
        <div className="absolute bottom-[12%] left-[10%] h-28 w-28 rounded-full bg-amber-500/5 blur-[80px]" />
      </div>

      <div className="absolute right-4 top-4 z-20 sm:right-6 sm:top-6">
        <ThemeToggle />
      </div>

      <div className="relative z-10 w-full max-w-[400px]">
        <div className="mb-8 flex flex-col items-center gap-3">
          <Link href="/" className="group flex flex-col items-center gap-3">
            <div className="relative">
              <div
                aria-hidden="true"
                className="absolute -inset-3 rounded-2xl bg-teal/8 blur-xl transition-all duration-500 group-hover:bg-teal/12 group-hover:blur-2xl"
              />
              <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-2xl ring-1 ring-border shadow-sm">
                <Image
                  src="/favicon.svg"
                  alt=""
                  aria-hidden="true"
                  width={48}
                  height={48}
                  unoptimized
                  className="h-full w-full object-contain"
                />
              </div>
            </div>
            <div className="text-center">
              <p className="font-display text-2xl font-semibold tracking-tight text-foreground">
                Clara
              </p>
              <p className="mt-0.5 text-xs font-medium tracking-wide text-muted">
                Every home has context
              </p>
            </div>
          </Link>
        </div>

        <div className="rounded-3xl border border-border/60 bg-surface/60 p-6 shadow-[0_8px_40px_rgba(0,0,0,0.06)] backdrop-blur-xl sm:p-8">
          <h1 className="text-center font-display text-2xl font-semibold tracking-tight text-foreground">
            Welcome back
          </h1>
          <p className="mt-1.5 text-center text-sm text-muted">
            Sign in to your account
          </p>

          <div className="mt-7">
            <LoginForm submitLabel="Sign in" />
          </div>
        </div>

        <div className="mt-6 flex flex-col gap-2 text-center text-[13px]">
          <span className="text-muted-foreground">
            New here?{" "}
            <Link
              href="/#experience"
              className="font-medium text-foreground underline decoration-border underline-offset-2 transition hover:decoration-teal"
            >
              Create an account
            </Link>
          </span>
          <Link
            href="/cleaners/apply"
            className="font-medium text-teal transition hover:brightness-110"
          >
            Apply as a cleaner
          </Link>
        </div>
      </div>
    </div>
  );
}
