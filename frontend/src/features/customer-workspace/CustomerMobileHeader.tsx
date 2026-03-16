"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition } from "react";

import ThemeToggle from "@/features/onboarding/ThemeToggle";
import { clearStoredAuth } from "@/lib/restClient";

type CustomerMobileHeaderProps = {
  onMenuOpen: () => void;
};

export default function CustomerMobileHeader({
  onMenuOpen,
}: CustomerMobileHeaderProps) {
  const router = useRouter();

  return (
    <header className="flex items-center justify-between border-b border-border bg-surface/80 px-4 py-3 backdrop-blur-xl lg:hidden">
      <button
        type="button"
        onClick={onMenuOpen}
        aria-label="Open menu"
        className="flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface/80 text-muted transition hover:text-foreground"
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5"
        >
          <path
            fillRule="evenodd"
            d="M3 5a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM3 10a1 1 0 011-1h12a1 1 0 110 2H4a1 1 0 01-1-1zM3 15a1 1 0 011-1h6a1 1 0 110 2H4a1 1 0 01-1-1z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      <Link href="/bookings" className="flex items-center gap-2">
        <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg ring-1 ring-border">
          <Image
            src="/favicon.svg"
            alt=""
            aria-hidden="true"
            width={32}
            height={32}
            unoptimized
            className="h-full w-full object-contain"
          />
        </div>
        <span className="text-base font-semibold text-foreground">Clara</span>
      </Link>

      <div className="flex items-center gap-1.5">
        <ThemeToggle />
        <button
          type="button"
          onClick={() => {
            clearStoredAuth();
            startTransition(() => {
              router.push("/");
            });
          }}
          aria-label="Log out"
          className="relative flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface/80 text-muted transition hover:border-rose-300 hover:text-rose-500 dark:hover:border-rose-500/40 dark:hover:text-rose-400"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            className="h-4 w-4"
          >
            <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
            <polyline points="16 17 21 12 16 7" />
            <line x1="21" y1="12" x2="9" y2="12" />
          </svg>
        </button>
      </div>
    </header>
  );
}
