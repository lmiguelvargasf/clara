"use client";

import Link from "next/link";

import CustomerBookingsSection from "@/features/bookings/CustomerBookingsSection.client";

export default function BookingsHomePage() {
  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Bookings
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Your bookings
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
            Track upcoming cleanings, review completed work, and keep the next
            action for your account close at hand.
          </p>
        </div>
        <Link
          href="/bookings/new"
          className="inline-flex shrink-0 items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition hover:-translate-y-0.5 hover:brightness-105"
        >
          Book a cleaning
        </Link>
      </div>

      <CustomerBookingsSection />
    </div>
  );
}
