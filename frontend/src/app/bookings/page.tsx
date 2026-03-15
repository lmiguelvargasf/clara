"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import CustomerBookingsSection from "@/features/bookings/CustomerBookingsSection.client";

const panelClasses =
  "rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8";

export default function BookingsPage() {
  const router = useRouter();
  const { isReady, userId, userType } = useAuthSession();

  useEffect(() => {
    if (isReady && userType === "cleaner") {
      router.replace("/cleaner/bookings");
    }
  }, [isReady, userType, router]);

  if (!isReady || userType === "cleaner") {
    return (
      <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
        <div
          aria-hidden="true"
          className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
        />
        <main className="relative mx-auto max-w-7xl">
          <section className={panelClasses}>
            <p className="text-sm text-slate-600">
              Loading your booking workspace...
            </p>
          </section>
        </main>
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-7xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Bookings
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            Your booking workspace
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Track upcoming cleanings, review completed work, and keep the next
            action for your account close at hand.
          </p>
        </section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-6">
            {!userId ? (
              <section className={panelClasses}>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Sign in to see your bookings
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Clara keeps booking history and job status attached to your
                  account, so you need to be signed in to review it.
                </p>
              </section>
            ) : null}

            {userType === "customer" ? <CustomerBookingsSection /> : null}
          </div>

          <aside className="space-y-6">
            <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                Next step
              </p>
              <p className="mt-3 text-lg font-semibold tracking-tight text-slate-950">
                {userType === "customer"
                  ? "Need another cleaning?"
                  : "Sign in to review or start a booking."}
              </p>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                {userType === "customer"
                  ? "Start a new booking whenever you need another visit. Clara will reuse your saved address and current account details."
                  : "Once you sign in, Clara can show the jobs attached to your account and guide you back into booking."}
              </p>
              <div className="mt-6 flex flex-col gap-3">
                {userType === "customer" ? (
                  <Link
                    href="/bookings/new"
                    className="inline-flex items-center justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105"
                  >
                    Book a cleaning
                  </Link>
                ) : (
                  <Link
                    href="/login"
                    className="inline-flex items-center justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105"
                  >
                    Login
                  </Link>
                )}
              </div>
            </section>

            <AccountActionCluster
              description={null}
              isReadyOverride={Boolean(userId) || isReady}
              logoutRedirectHref="/"
              showProfileLink={false}
              title="Actions"
              userTypeOverride={userType}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
