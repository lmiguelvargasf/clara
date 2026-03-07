"use client";

import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { restGetMe, type User } from "@/lib/restClient";

type ReadinessItem = {
  isComplete: boolean;
  label: string;
};

function getReadinessItems(user: User | null): ReadinessItem[] {
  return [
    {
      label: "First name",
      isComplete: Boolean(user?.first_name?.trim()),
    },
    {
      label: "Last name",
      isComplete: Boolean(user?.last_name?.trim()),
    },
    {
      label: "Email",
      isComplete: Boolean(user?.email?.trim()),
    },
    {
      label: "Phone number",
      isComplete: Boolean(user?.phone_number?.trim()),
    },
  ];
}

export default function NewBookingPage() {
  const { isReady, userId, userType } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || !userId) {
      if (isReady && !userId) {
        setUser(null);
      }
      return;
    }

    let active = true;
    setLoading(true);
    setErrorMessage(null);

    restGetMe()
      .then((response) => {
        if (!active) {
          return;
        }
        setUser(response);
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load your booking space.";
        setErrorMessage(message);
      })
      .finally(() => {
        if (!active) {
          return;
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isReady, userId]);

  const readinessItems = getReadinessItems(user);
  const missingItems = readinessItems.filter((item) => !item.isComplete);

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-7xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Booking
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            Your Clara booking space is ready for the next task.
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            This placeholder keeps the customer path feeling intentional after
            login. The real booking workflow will be implemented in the
            follow-up task, but the account no longer lands in a dead end.
          </p>
        </section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-6">
            {!isReady || loading ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <p className="text-sm text-slate-600">
                  Loading your booking space...
                </p>
              </section>
            ) : null}

            {errorMessage ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <ErrorMessage message={errorMessage} />
              </section>
            ) : null}

            {isReady && !userId ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Sign in to reach booking
                </h2>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Booking is tied to the customer account so Clara can keep the
                  profile, context, and next-step actions together.
                </p>
              </section>
            ) : null}

            {isReady && userType === "cleaner" ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Booking is reserved for customer accounts
                </h2>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Cleaner accounts use the application-status and profile
                  surfaces instead of the customer booking area.
                </p>
              </section>
            ) : null}

            {isReady && user && user.user_type === "customer" ? (
              <>
                <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
                    Current state
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    Book a cleaning
                  </h2>
                  <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-600">
                    The real booking flow lands next. For now, this keeps the
                    customer journey coherent and gives Clara a clear place to
                    lead customers after authentication.
                  </p>
                  <div className="mt-6 flex flex-wrap items-center gap-4">
                    <button
                      type="button"
                      disabled={true}
                      className="inline-flex cursor-not-allowed items-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white opacity-70"
                    >
                      Book a cleaning
                    </button>
                    <p className="text-sm text-slate-500">
                      Booking UI arrives in the next implementation task.
                    </p>
                  </div>
                </section>

                <section className="rounded-[32px] border border-stone-200 bg-[linear-gradient(180deg,_#f8f5f0_0%,_#f4efe7_100%)] p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                    Account readiness
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    {missingItems.length === 0
                      ? "Your account is ready for booking."
                      : "Complete the account before booking opens."}
                  </h2>
                  <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-600">
                    Clara now keeps the signed-in experience intentional. The
                    final booking flow will build on the account details below.
                  </p>

                  <div className="mt-6 grid gap-3 sm:grid-cols-2">
                    {readinessItems.map((item) => (
                      <div
                        key={item.label}
                        className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3"
                      >
                        <p className="text-sm font-medium text-slate-700">
                          {item.label}
                        </p>
                        <span
                          className={`inline-flex h-3 w-3 rounded-full ${
                            item.isComplete ? "bg-teal-600" : "bg-stone-300"
                          }`}
                        />
                      </div>
                    ))}
                  </div>
                </section>
              </>
            ) : null}
          </div>

          <aside className="space-y-6">
            {user ? (
              <section className="rounded-[30px] border border-stone-200 bg-white p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                  Signed in as
                </p>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">
                  {`${user.first_name} ${user.last_name}`.trim() || user.email}
                </h2>
                <p className="mt-3 text-sm text-slate-600">{user.email}</p>
                <p className="mt-2 text-sm text-slate-500">
                  {missingItems.length === 0
                    ? "Profile details look ready for booking."
                    : `Still missing: ${missingItems.map((item) => item.label.toLowerCase()).join(", ")}.`}
                </p>
              </section>
            ) : null}

            <AccountActionCluster
              description="Use this space to move between home, profile, and the booking placeholder while the full workflow is still in progress."
              logoutRedirectHref="/"
              showPrimaryLink={false}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
