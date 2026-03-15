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
    label: "Bookings",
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
    primary: false,
  },
  {
    href: "/bookings/new",
    label: "Book a cleaning",
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="currentColor"
        className="h-5 w-5"
      >
        <path d="M5 2a2 2 0 00-2 2v14l3.5-2 3.5 2 3.5-2 3.5 2V4a2 2 0 00-2-2H5zm2.5 3a.5.5 0 01.5.5V7h1.5a.5.5 0 010 1H8v1.5a.5.5 0 01-1 0V8H5.5a.5.5 0 010-1H7V5.5a.5.5 0 01.5-.5z" />
      </svg>
    ),
    primary: true,
  },
  {
    href: "/profile",
    label: "Profile",
    icon: (
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="currentColor"
        className="h-5 w-5"
      >
        <path
          fillRule="evenodd"
          d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z"
          clipRule="evenodd"
        />
      </svg>
    ),
    primary: false,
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

        <nav className="mt-8 flex flex-1 flex-col gap-1">
          {navItems.map((item) => {
            const isActive =
              item.href === "/bookings"
                ? pathname === "/bookings"
                : pathname.startsWith(item.href);

            if (item.primary && !isActive) {
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="group relative mt-1 mb-1 flex items-center gap-3 rounded-xl bg-teal/10 px-3 py-2.5 text-sm font-semibold text-teal shadow-[0_0_20px_rgba(20,100,93,0.1)] transition-all duration-200 hover:bg-teal/15 hover:shadow-[0_0_28px_rgba(20,100,93,0.2)] dark:text-teal-bright dark:shadow-[0_0_20px_rgba(45,212,191,0.08)] dark:hover:bg-teal/20 dark:hover:shadow-[0_0_28px_rgba(45,212,191,0.15)]"
                >
                  <span className="text-teal dark:text-teal-bright">
                    {item.icon}
                  </span>
                  {item.label}
                </Link>
              );
            }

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
                    transition={{ type: "spring", stiffness: 400, damping: 30 }}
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
