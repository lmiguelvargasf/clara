"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import type { User } from "@/lib/restClient";
import { restGetMe } from "@/lib/restClient";

type StatusCopy = {
  eyebrow: string;
  title: string;
  description: string;
  toneClasses: string;
};

const statusCopy: Record<"pending" | "verified" | "rejected", StatusCopy> = {
  pending: {
    eyebrow: "Application received",
    title: "Your cleaner profile is waiting for approval",
    description:
      "You are logged in as a cleaner applicant. The Clara team is reviewing your identity details and documents before enabling cleaner access.",
    toneClasses: "border-amber-200 bg-amber-50 text-amber-900",
  },
  verified: {
    eyebrow: "Approved",
    title: "Your cleaner account has been approved",
    description:
      "Your profile has passed review. Cleaner-facing product areas can now be enabled against this same account as they ship.",
    toneClasses: "border-emerald-200 bg-emerald-50 text-emerald-900",
  },
  rejected: {
    eyebrow: "Needs follow-up",
    title: "Your cleaner application was not approved",
    description:
      "The review team marked this application as rejected. Contact the Clara team before submitting a new cleaner profile.",
    toneClasses: "border-rose-200 bg-rose-50 text-rose-900",
  },
};

export default function CleanerApplicationStatus() {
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

  const cleanerStatus = useMemo(() => {
    if (user?.user_type !== "cleaner") {
      return null;
    }
    return user.cleaner_profile?.background_check_status ?? "pending";
  }, [user]);

  const selectedCopy =
    cleanerStatus === null ? null : statusCopy[cleanerStatus];

  return (
    <div className="min-h-screen bg-[linear-gradient(180deg,_#f4f7f6_0%,_#eef3f1_100%)] px-4 py-10 text-slate-900 sm:px-6">
      <main className="mx-auto w-full max-w-4xl rounded-[32px] border border-white/80 bg-white/90 shadow-[0_28px_90px_rgba(15,23,42,0.08)] backdrop-blur">
        <div className="border-b border-slate-200 px-6 py-6 sm:px-8">
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-teal-700">
            Cleaner application
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
            Application status
          </h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            This page reflects the current review state for your cleaner
            profile.
          </p>
        </div>

        <div className="px-6 py-8 sm:px-8">
          {loading ? (
            <p className="text-sm text-slate-600">
              Loading your application...
            </p>
          ) : null}

          {!loading && errorMessage ? (
            <div className="space-y-4">
              <ErrorMessage message={errorMessage} />
              <Link
                href="/login"
                className="inline-flex rounded-full border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Go to login
              </Link>
            </div>
          ) : null}

          {!loading && !errorMessage && user?.user_type !== "cleaner" ? (
            <div className="space-y-4 rounded-[28px] border border-slate-200 bg-slate-50 p-6">
              <p className="text-sm font-semibold text-slate-900">
                This area is reserved for cleaner applications.
              </p>
              <Link
                href="/"
                className="inline-flex rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800"
              >
                Back to home
              </Link>
            </div>
          ) : null}

          {!loading &&
          !errorMessage &&
          user?.user_type === "cleaner" &&
          selectedCopy ? (
            <div className="space-y-6">
              <section
                className={`rounded-[30px] border px-6 py-6 ${selectedCopy.toneClasses}`}
              >
                <p className="text-xs font-semibold uppercase tracking-[0.24em]">
                  {selectedCopy.eyebrow}
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight">
                  {selectedCopy.title}
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6">
                  {selectedCopy.description}
                </p>
              </section>

              <section className="grid gap-4 lg:grid-cols-[1.05fr_0.95fr]">
                <div className="space-y-4">
                  <div className="rounded-[28px] border border-slate-200 bg-slate-50 p-6">
                    <p className="text-sm font-semibold text-slate-900">
                      What Clara reviews
                    </p>
                    <ul className="mt-4 space-y-3 text-sm leading-6 text-slate-600">
                      <li>Your identity document number and uploaded image</li>
                      <li>
                        Your consent for background verification and screening
                      </li>
                      <li>
                        Your profile details before cleaner access is enabled
                      </li>
                    </ul>
                  </div>

                  <div className="rounded-[28px] border border-slate-200 bg-white p-6">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                      Cleaner profile
                    </p>
                    <p className="mt-3 text-lg font-semibold text-slate-900">
                      {user.email}
                    </p>
                    <p className="mt-2 text-sm text-slate-500">
                      Phone: {user.phone_number ?? "Add this in your profile"}
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      {user.bio?.trim() ||
                        "No bio added yet. You can update this from your profile."}
                    </p>
                  </div>
                </div>

                <div className="space-y-4">
                  <div className="rounded-[28px] border border-slate-200 bg-white p-6">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                      Signed in as
                    </p>
                    <p className="mt-3 text-lg font-semibold text-slate-900">
                      {user.email}
                    </p>
                    <p className="mt-2 text-sm text-slate-500">
                      Role: cleaner applicant
                    </p>
                  </div>

                  <AccountActionCluster
                    description="Move between application status, profile updates, and Clara home without losing track of the cleaner account."
                    logoutRedirectHref="/"
                    showPrimaryLink={false}
                  />
                </div>
              </section>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
