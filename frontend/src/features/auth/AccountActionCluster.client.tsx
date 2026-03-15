"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition } from "react";

import { clearStoredAuth, type RestUserType } from "@/lib/restClient";

import { getPrimarySessionLink } from "./sessionLinks";
import { useAuthSession } from "./useAuthSession";

type AccountActionClusterProps = {
  description?: string | null;
  isReadyOverride?: boolean;
  logoutRedirectHref?: string;
  showProfileLink?: boolean;
  showPrimaryLink?: boolean;
  title?: string;
  userTypeOverride?: RestUserType | null;
};

export default function AccountActionCluster({
  description,
  isReadyOverride,
  logoutRedirectHref = "/login",
  showProfileLink = true,
  showPrimaryLink = true,
  title = "Quick access",
  userTypeOverride,
}: AccountActionClusterProps) {
  const router = useRouter();
  const { isReady, userType } = useAuthSession();
  const resolvedIsReady = isReadyOverride ?? isReady;
  const resolvedUserType = userTypeOverride ?? userType;

  const handleLogout = () => {
    clearStoredAuth();
    startTransition(() => {
      router.push(logoutRedirectHref);
    });
  };

  const baseCardClasses =
    "rounded-[30px] border border-border bg-surface/80 p-6 shadow-[0_22px_60px_rgba(0,0,0,0.06)] backdrop-blur dark:shadow-[0_22px_60px_rgba(0,0,0,0.25)]";

  if (!resolvedIsReady) {
    return (
      <aside className={baseCardClasses}>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-muted">
          {title}
        </p>
        <p className="mt-3 text-sm text-muted">Loading your account...</p>
      </aside>
    );
  }

  if (!resolvedUserType) {
    return (
      <aside className={baseCardClasses}>
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-muted">
          {title}
        </p>
        <h2 className="mt-3 text-2xl font-semibold tracking-tight text-foreground">
          Sign in to continue
        </h2>
        <p className="mt-3 text-sm leading-6 text-muted">
          Access booking, profile updates, and cleaner application status from
          one place.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/login"
            className="inline-flex items-center rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background transition hover:opacity-90"
          >
            Login
          </Link>
          <Link
            href="/"
            className="inline-flex items-center rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt"
          >
            Home
          </Link>
        </div>
      </aside>
    );
  }

  const primaryLink = getPrimarySessionLink(resolvedUserType);
  const resolvedDescription =
    description === undefined
      ? resolvedUserType === "cleaner"
        ? "Keep your application status and profile easy to reach."
        : "Keep booking and profile updates within reach."
      : description;

  return (
    <aside className={baseCardClasses}>
      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal dark:text-teal-bright">
        {title}
      </p>
      {resolvedDescription ? (
        <p className="mt-4 text-sm leading-6 text-muted">
          {resolvedDescription}
        </p>
      ) : null}

      <div
        className={`${resolvedDescription ? "mt-6" : "mt-4"} flex flex-col gap-3 sm:flex-row sm:flex-wrap`}
      >
        {showPrimaryLink ? (
          <Link
            href={primaryLink.href}
            className="inline-flex w-full items-center justify-center rounded-full bg-linear-to-br from-teal-light to-teal-bright px-4 py-2 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.22)] transition hover:-translate-y-0.5 hover:brightness-105 sm:w-auto"
          >
            {primaryLink.label}
          </Link>
        ) : null}
        <Link
          href={
            resolvedUserType === "cleaner" ? "/cleaner/bookings" : "/bookings"
          }
          className="inline-flex w-full items-center justify-center rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt sm:w-auto"
        >
          Bookings
        </Link>
        {showProfileLink ? (
          <Link
            href={
              resolvedUserType === "cleaner" ? "/cleaner/settings" : "/profile"
            }
            className="inline-flex w-full items-center justify-center rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt sm:w-auto"
          >
            {resolvedUserType === "cleaner" ? "Settings" : "Profile"}
          </Link>
        ) : null}
        <button
          type="button"
          onClick={handleLogout}
          className="inline-flex w-full items-center justify-center rounded-full border border-border bg-surface px-4 py-2 text-sm font-semibold text-muted transition hover:bg-surface-alt hover:text-foreground sm:w-auto sm:border-transparent sm:bg-transparent sm:px-2"
        >
          Log out
        </button>
      </div>
    </aside>
  );
}
