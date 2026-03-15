"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition } from "react";

import { clearStoredAuth } from "@/lib/restClient";

import { getPrimarySessionLink } from "./sessionLinks";
import { useAuthSession } from "./useAuthSession";

export default function HeaderAuthActions() {
  const router = useRouter();
  const { isReady, userType } = useAuthSession();

  const handleLogout = () => {
    clearStoredAuth();
    startTransition(() => {
      router.push("/");
    });
  };

  if (isReady && userType) {
    const primaryLink = getPrimarySessionLink(userType);

    return (
      <div className="flex items-center gap-2">
        <Link
          href={primaryLink.href}
          className="inline-flex items-center rounded-full bg-gradient-to-r from-teal-light to-teal-bright px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:brightness-110"
        >
          {primaryLink.label}
        </Link>
        <Link
          href="/bookings"
          className="rounded-full border border-stone-300 bg-white/85 px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-stone-400 hover:bg-white"
        >
          Bookings
        </Link>
        <Link
          href="/profile"
          className="rounded-full border border-border bg-surface/80 px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface"
        >
          Profile
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-full px-2 py-2 text-sm font-medium text-muted transition hover:text-foreground"
        >
          Log out
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2">
      <Link
        href="/cleaners/apply"
        className="inline-flex items-center rounded-full border border-teal/30 bg-teal/10 px-4 py-2 text-sm font-semibold text-teal transition hover:bg-teal/15 dark:text-teal-bright"
      >
        Apply as Cleaner
      </Link>
      <Link
        href="/login"
        className="inline-flex items-center rounded-full border border-border bg-surface/80 px-4 py-2 text-sm font-medium text-foreground transition hover:bg-surface"
      >
        Login
      </Link>
    </div>
  );
}
