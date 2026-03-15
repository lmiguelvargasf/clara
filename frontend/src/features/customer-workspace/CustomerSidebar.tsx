"use client";

import { motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { startTransition } from "react";

import ThemeToggle from "@/features/onboarding/ThemeToggle";
import { clearStoredAuth } from "@/lib/restClient";

const navItems = [
  {
    href: "/bookings",
    label: "Home",
    activeMatch: "bookings",
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="currentColor"
        className="h-5 w-5"
      >
        <path d="M10.707 2.293a1 1 0 00-1.414 0l-7 7a1 1 0 001.414 1.414L4 10.414V17a1 1 0 001 1h2a1 1 0 001-1v-2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 001 1h2a1 1 0 001-1v-6.586l.293.293a1 1 0 001.414-1.414l-7-7z" />
      </svg>
    ),
  },
  {
    href: "/profile",
    label: "Settings",
    activeMatch: "profile",
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="currentColor"
        className="h-5 w-5"
      >
        <path
          fillRule="evenodd"
          d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z"
          clipRule="evenodd"
        />
      </svg>
    ),
  },
] as const;

type CustomerSidebarProps = {
  displayName: string | null;
  avatarUrl: string | null;
};

export default function CustomerSidebar({
  displayName,
  avatarUrl,
}: CustomerSidebarProps) {
  const pathname = usePathname();
  const router = useRouter();

  const handleLogout = () => {
    clearStoredAuth();
    startTransition(() => {
      router.push("/");
    });
  };

  return (
    <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-72 lg:flex-col lg:border-r lg:border-border lg:bg-surface">
      <div className="flex h-full flex-col px-5 py-5">
        <Link href="/bookings" className="flex items-center gap-2.5 px-2">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl ring-1 ring-border">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              unoptimized
              className="h-full w-full object-contain"
            />
          </div>
          <p className="font-display text-lg font-semibold leading-none tracking-tight text-foreground">
            Clara
          </p>
        </Link>

        <div className="mt-6 px-2">
          <Link
            href="/bookings/new"
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-4 py-2.5 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_30px_rgba(15,118,110,0.3)] hover:brightness-105"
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
              <path d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09L15.75 12l-2.846.813a4.5 4.5 0 0 0-3.09 3.09Z" />
            </svg>
            Book a cleaning
          </Link>
        </div>

        <div className="mt-4 border-t border-border-subtle" />

        <nav className="mt-4 flex flex-1 flex-col gap-1">
          {navItems.map((item) => {
            const isActive =
              item.activeMatch === "bookings"
                ? pathname === "/bookings" || pathname.startsWith("/bookings/")
                : pathname === "/profile";

            return (
              <Link
                key={item.href}
                href={item.href}
                className={`group relative flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "bg-teal/10 text-teal dark:text-teal-bright"
                    : "text-muted hover:bg-surface-alt hover:text-foreground"
                }`}
              >
                {isActive ? (
                  <motion.span
                    layoutId="customer-nav-indicator"
                    className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-teal dark:bg-teal-bright"
                    transition={{
                      type: "spring",
                      stiffness: 400,
                      damping: 30,
                    }}
                  />
                ) : null}
                <span
                  className={
                    isActive
                      ? "text-teal dark:text-teal-bright"
                      : "text-muted-foreground group-hover:text-foreground"
                  }
                >
                  {item.icon}
                </span>
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="border-t border-border pt-4">
          <div className="flex items-center gap-3 px-2">
            {avatarUrl ? (
              <Image
                src={avatarUrl}
                alt=""
                width={36}
                height={36}
                unoptimized
                className="h-9 w-9 rounded-xl object-cover ring-1 ring-border transition-shadow hover:ring-2 hover:ring-teal/30"
              />
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-linear-to-br from-teal-light to-teal-bright text-xs font-semibold text-white transition-shadow hover:ring-2 hover:ring-teal/30">
                {displayName ? displayName.charAt(0).toUpperCase() : "?"}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-foreground">
                {displayName || "Account"}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <ThemeToggle />
              <button
                type="button"
                onClick={handleLogout}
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
          </div>
        </div>
      </div>
    </aside>
  );
}

export { navItems };
