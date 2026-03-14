"use client";

import { motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import ThemeToggle from "@/features/onboarding/ThemeToggle";
import type { User } from "@/lib/restClient";
import {
  clearStoredAuth,
  getCleanerApprovalStatus,
  getPostAuthRedirect,
  restGetMe,
} from "@/lib/restClient";

type StatusCopy = {
  badge: string;
  title: string;
  description: string;
  dotClass: string;
  badgeClasses: string;
};

const statusCopy: Record<"pending" | "rejected", StatusCopy> = {
  pending: {
    badge: "Application received",
    title: "We\u2019re reviewing your profile",
    description:
      "Your identity details and documents are being reviewed. We\u2019ll enable your cleaner access once everything checks out.",
    dotClass: "bg-teal dark:bg-teal-bright",
    badgeClasses:
      "border-teal/20 bg-teal/10 text-teal dark:border-teal-bright/20 dark:bg-teal-bright/10 dark:text-teal-bright",
  },
  rejected: {
    badge: "Needs follow-up",
    title: "Your application needs attention",
    description:
      "The review team was unable to approve this application. Please contact the Clara team for next steps.",
    dotClass: "bg-rose-500 dark:bg-rose-400",
    badgeClasses:
      "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/20 dark:bg-rose-950/30 dark:text-rose-400",
  },
};

const CARD_CLASS =
  "rounded-2xl border border-border bg-surface/80 p-6 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur sm:p-8 dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";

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

    if (!user) {
      return;
    }

    router.replace(getPostAuthRedirect(user));
  }, [isApprovedCleaner, router, user]);

  const selectedCopy =
    cleanerStatus && cleanerStatus !== "verified"
      ? statusCopy[cleanerStatus]
      : null;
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
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-background text-foreground">
      <div aria-hidden="true" className="pointer-events-none fixed inset-0">
        <div className="absolute left-1/2 top-1/3 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-glow/20 blur-[120px]" />
        <div className="absolute right-[10%] top-[15%] h-32 w-32 rounded-full bg-teal/10 blur-[80px]" />
        <div className="absolute bottom-[15%] left-[8%] h-28 w-28 rounded-full bg-amber-500/5 blur-[60px] dark:bg-amber-500/10" />
      </div>

      <div className="relative z-10 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6">
        <Link
          href="/"
          className="flex items-center gap-2"
          aria-label="Back to home"
        >
          <div className="h-8 w-8 overflow-hidden rounded-xl ring-1 ring-border">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={32}
              height={32}
              className="h-full w-full"
            />
          </div>
          <span className="hidden text-sm font-semibold text-foreground sm:inline">
            Clara
          </span>
        </Link>
        <ThemeToggle />
      </div>

      <main className="relative z-10 mx-auto flex flex-1 max-w-xl flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
        <motion.div
          className="flex w-full items-center justify-between"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <h1 className="text-xs font-semibold uppercase tracking-[0.25em] text-teal dark:text-teal-bright">
            Application status
          </h1>
          {shouldShowLogout ? (
            <button
              type="button"
              onClick={handleLogout}
              className="rounded-full border border-border bg-surface/80 px-4 py-2 text-xs font-semibold text-muted transition hover:border-teal/40 hover:text-foreground"
            >
              Log out
            </button>
          ) : null}
        </motion.div>

        <div className="mt-10 w-full space-y-6 sm:mt-14">
          {loading ? (
            <motion.section
              className={CARD_CLASS}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <div className="flex items-center gap-3">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
                </span>
                <p className="text-sm text-muted">
                  Loading your application&hellip;
                </p>
              </div>
            </motion.section>
          ) : null}

          {!loading && errorMessage ? (
            <motion.section
              className={CARD_CLASS}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <ErrorMessage message={errorMessage} />
              <div className="mt-5">
                <Link
                  href="/login"
                  className="inline-flex rounded-full border border-border px-5 py-2.5 text-sm font-semibold transition hover:bg-surface-alt"
                >
                  Go to login
                </Link>
              </div>
            </motion.section>
          ) : null}

          {!loading && !errorMessage && isApprovedCleaner ? (
            <motion.section
              className={CARD_CLASS}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <div className="flex items-center gap-3">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
                </span>
                <p className="text-sm text-muted">
                  Opening your cleaner workspace&hellip;
                </p>
              </div>
            </motion.section>
          ) : null}

          {!loading && !errorMessage && user?.user_type !== "cleaner" ? (
            <motion.section
              className={CARD_CLASS}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5 }}
            >
              <p className="text-sm font-semibold">
                This area is reserved for cleaner applications.
              </p>
              <div className="mt-5">
                <Link
                  href="/"
                  className="inline-flex rounded-full bg-teal px-5 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 dark:bg-teal-bright dark:text-[#0a1a1f]"
                >
                  Back to home
                </Link>
              </div>
            </motion.section>
          ) : null}

          {!loading &&
          !errorMessage &&
          !isApprovedCleaner &&
          user?.user_type === "cleaner" &&
          selectedCopy ? (
            <motion.section
              className={CARD_CLASS}
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.1 }}
            >
              <div className="flex items-center gap-3">
                <span className="relative flex h-2.5 w-2.5">
                  {cleanerStatus === "pending" ? (
                    <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
                  ) : null}
                  <span
                    className={`relative inline-flex h-2.5 w-2.5 rounded-full ${selectedCopy.dotClass}`}
                  />
                </span>
                <span
                  className={`inline-flex rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] ${selectedCopy.badgeClasses}`}
                >
                  {selectedCopy.badge}
                </span>
              </div>

              <h2 className="mt-6 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                {selectedCopy.title}
              </h2>
              <p className="mt-3 text-sm leading-relaxed text-muted">
                {selectedCopy.description}
              </p>

              <div className="mt-8 rounded-xl border border-border bg-surface-alt/60 px-5 py-4 backdrop-blur">
                <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                  Signed in as
                </p>
                <p className="mt-1.5 text-sm font-semibold break-all sm:break-normal">
                  {user.email}
                </p>
              </div>
            </motion.section>
          ) : null}
        </div>
      </main>
    </div>
  );
}
