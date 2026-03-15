"use client";

import Image from "next/image";
import Link from "next/link";

import ThemeToggle from "@/features/onboarding/ThemeToggle";

type CustomerMobileHeaderProps = {
  onMenuOpen: () => void;
};

export default function CustomerMobileHeader({
  onMenuOpen,
}: CustomerMobileHeaderProps) {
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
        <span className="font-display text-base font-semibold text-foreground">
          Clara
        </span>
      </Link>

      <ThemeToggle />
    </header>
  );
}
