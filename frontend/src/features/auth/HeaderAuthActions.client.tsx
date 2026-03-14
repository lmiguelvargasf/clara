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
      <div className="ml-auto flex items-center gap-3 lg:ml-0">
        <Link
          href={primaryLink.href}
          className="inline-flex items-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-4 py-2 text-sm font-semibold text-white shadow-[0_14px_28px_rgba(15,118,110,0.2)] transition hover:-translate-y-0.5 hover:brightness-105"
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
          className="rounded-full border border-stone-300 bg-white/85 px-4 py-2 text-sm font-medium text-slate-700 transition hover:border-stone-400 hover:bg-white"
        >
          Profile
        </Link>
        <button
          type="button"
          onClick={handleLogout}
          className="rounded-full border border-transparent px-2 py-2 text-sm font-medium text-slate-600 transition hover:text-slate-950"
        >
          Log out
        </button>
      </div>
    );
  }

  return (
    <div className="ml-auto flex items-center gap-3 lg:ml-0">
      <Link
        href="/cleaners/apply"
        className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 transition hover:border-teal-300 hover:bg-teal-100"
      >
        Apply as Cleaner
      </Link>
      <Link
        href="/login"
        className="rounded-full border border-transparent px-2 py-2 text-sm font-medium text-slate-600 transition hover:text-slate-950"
      >
        Login
      </Link>
    </div>
  );
}
