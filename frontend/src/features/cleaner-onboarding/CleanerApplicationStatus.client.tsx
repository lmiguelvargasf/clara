"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import type { User } from "@/lib/restClient";
import {
  clearStoredAuth,
  getCleanerApprovalStatus,
  restGetMe,
} from "@/lib/restClient";

type StatusCopy = {
  badge: string;
  title: string;
  description: string;
  panelClasses: string;
  badgeClasses: string;
};

const statusCopy: Record<"pending" | "rejected", StatusCopy> = {
  pending: {
    badge: "Application received",
    title: "Your cleaner profile is waiting for approval",
    description:
      "You are logged in as a cleaner applicant. The Clara team is reviewing your identity details and documents before enabling cleaner access. You can still finish your hourly rate and payout setup from your profile while you wait.",
    panelClasses:
      "border-amber-200/80 bg-[linear-gradient(180deg,_#fff8ec_0%,_#fffdf8_100%)]",
    badgeClasses: "border-amber-200 bg-white/80 text-amber-800",
  },
  rejected: {
    badge: "Needs follow-up",
    title: "Your cleaner application was not approved",
    description:
      "The review team marked this application as rejected. Contact the Clara team before submitting a new cleaner profile.",
    panelClasses:
      "border-rose-200/80 bg-[linear-gradient(180deg,_#fff5f4_0%,_#fffdfb_100%)]",
    badgeClasses: "border-rose-200 bg-white/80 text-rose-700",
  },
};

export default function CleanerApplicationStatus() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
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
            : "Unable to load your application status.";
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
  }, []);

  const cleanerStatus = user ? getCleanerApprovalStatus(user) : null;
  const isApprovedCleaner = cleanerStatus === "verified";

  useEffect(() => {
    if (!isApprovedCleaner) {
      return;
    }

    router.replace("/profile");
  }, [isApprovedCleaner, router]);

  const selectedCopy =
    cleanerStatus && cleanerStatus !== "verified"
      ? statusCopy[cleanerStatus]
      : null;
  const baseCardClasses =
    "rounded-[32px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]";
  const shouldShowLogout =
    !loading &&
    !errorMessage &&
    !isApprovedCleaner &&
    user?.user_type === "cleaner";

  const handleLogout = () => {
    clearStoredAuth();
    startTransition(() => {
      router.push("/");
    });
  };

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-5xl space-y-5">
        <section className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="max-w-3xl">
            <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
              Cleaner application
            </p>
            <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
              Application status
            </h1>
            <p className="mt-4 text-base leading-7 text-slate-600">
              This page reflects the current review state for your cleaner
              profile.
            </p>
          </div>

          {shouldShowLogout ? (
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center self-start rounded-full px-2 py-2 text-sm font-medium text-slate-500 transition hover:text-slate-900"
            >
              Log out
            </button>
          ) : null}
        </section>

        <div className="space-y-5">
          {loading ? (
            <section className={baseCardClasses}>
              <p className="text-sm text-slate-600">
                Loading your application...
              </p>
            </section>
          ) : null}

          {!loading && errorMessage ? (
            <section className={baseCardClasses}>
              <ErrorMessage message={errorMessage} />
              <div className="mt-4">
                <Link
                  href="/login"
                  className="inline-flex rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                >
                  Go to login
                </Link>
              </div>
            </section>
          ) : null}

          {!loading && !errorMessage && isApprovedCleaner ? (
            <section className={baseCardClasses}>
              <p className="text-sm text-slate-600">
                Opening your cleaner workspace...
              </p>
            </section>
          ) : null}

          {!loading && !errorMessage && user?.user_type !== "cleaner" ? (
            <section className={baseCardClasses}>
              <p className="text-sm font-semibold text-slate-900">
                This area is reserved for cleaner applications.
              </p>
              <div className="mt-4">
                <Link
                  href="/"
                  className="inline-flex rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Back to home
                </Link>
              </div>
            </section>
          ) : null}

          {!loading &&
          !errorMessage &&
          !isApprovedCleaner &&
          user?.user_type === "cleaner" &&
          selectedCopy ? (
            <section
              className={`overflow-hidden rounded-[34px] border p-6 shadow-[0_24px_70px_rgba(15,34,39,0.08)] sm:p-8 ${selectedCopy.panelClasses}`}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span
                  className={`inline-flex items-center rounded-full border px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] ${selectedCopy.badgeClasses}`}
                >
                  {selectedCopy.badge}
                </span>
              </div>

              <h2 className="mt-6 font-display text-4xl font-semibold leading-[1.02] tracking-tight text-slate-950 sm:text-5xl">
                {selectedCopy.title}
              </h2>
              <p className="mt-4 max-w-3xl text-base leading-7 text-slate-700">
                {selectedCopy.description}
              </p>

              <div className="mt-6 rounded-[24px] border border-white/80 bg-white/72 px-5 py-4 backdrop-blur">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
                  Signed in
                </p>
                <p className="mt-2 text-lg font-semibold text-slate-950 break-all sm:break-normal">
                  {user.email}
                </p>
              </div>

              {cleanerStatus === "pending" ? (
                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <Link
                    href="/profile"
                    className="inline-flex rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
                  >
                    Continue profile setup
                  </Link>
                  <p className="text-sm leading-6 text-slate-700">
                    Set your hourly rate and connect Stripe payouts while your
                    approval is still in progress.
                  </p>
                </div>
              ) : null}
            </section>
          ) : null}
        </div>
      </main>
    </div>
  );
}
