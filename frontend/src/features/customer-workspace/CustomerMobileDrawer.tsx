"use client";

import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

import { navItems } from "./CustomerSidebar";

type CustomerMobileDrawerProps = {
  open: boolean;
  onClose: () => void;
};

export default function CustomerMobileDrawer({
  open,
  onClose,
}: CustomerMobileDrawerProps) {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname) onClose();
  }, [pathname, onClose]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open ? (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-40 bg-foreground/20 backdrop-blur-sm lg:hidden"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.aside
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 300 }}
            className="fixed inset-y-0 left-0 z-50 flex w-72 flex-col border-r border-border bg-surface lg:hidden"
          >
            <div className="flex h-full flex-col px-5 py-5">
              <div className="flex items-center justify-between px-2">
                <Link
                  href="/bookings"
                  className="flex items-center gap-2.5"
                  onClick={onClose}
                >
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

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close menu"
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
                      d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                      clipRule="evenodd"
                    />
                  </svg>
                </button>
              </div>

              <div className="mt-6 px-2">
                <Link
                  href="/bookings/new"
                  className="flex w-full items-center justify-center gap-2 rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-4 py-2.5 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:brightness-105"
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
                      ? pathname === "/bookings" ||
                        pathname.startsWith("/bookings/")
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
                        <span className="absolute left-0 top-1/2 h-5 w-[3px] -translate-y-1/2 rounded-r-full bg-teal dark:bg-teal-bright" />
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
            </div>
          </motion.aside>
        </>
      ) : null}
    </AnimatePresence>
  );
}
