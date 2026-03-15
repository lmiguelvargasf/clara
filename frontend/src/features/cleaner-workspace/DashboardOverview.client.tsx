"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import {
  hasUnlockedCleanerProfile,
  type RestAssignedBooking,
  type RestAvailabilityDisplayDay,
  type RestCleanerProfileSummary,
  restGetAssignedBookings,
  restGetAvailabilityDisplay,
  restGetMe,
  restGetMyWeeklyAvailability,
  type User,
} from "@/lib/restClient";

const CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildCurrentWeekRange(): { endDate: string; startDate: string } {
  const today = new Date();
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  start.setDate(today.getDate() + mondayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { endDate: formatLocalDate(end), startDate: formatLocalDate(start) };
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

function getStripeReady(profile: RestCleanerProfileSummary): boolean {
  return Boolean(
    profile.stripe_charges_enabled && profile.stripe_payouts_enabled,
  );
}

function getTodayDateString(): string {
  return new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  }).format(new Date());
}

export default function DashboardOverview() {
  const { isReady, userId } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [bookings, setBookings] = useState<RestAssignedBooking[]>([]);
  const [weeklyHours, setWeeklyHours] = useState<number>(0);
  const [displayDays, setDisplayDays] = useState<RestAvailabilityDisplayDay[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || !userId) return;

    let active = true;
    setLoading(true);
    setError(null);

    (async () => {
      try {
        const me = await restGetMe();
        if (!active) return;
        setUser(me);

        const cleanerProfile = me.cleaner_profile;
        if (!cleanerProfile || !hasUnlockedCleanerProfile(me)) return;

        const weekRange = buildCurrentWeekRange();
        const [assigned, weekly, display] = await Promise.all([
          cleanerProfile.background_check_status === "verified"
            ? restGetAssignedBookings()
            : Promise.resolve([]),
          restGetMyWeeklyAvailability(),
          restGetAvailabilityDisplay(cleanerProfile.id, weekRange),
        ]);

        if (!active) return;
        setBookings(assigned);
        setDisplayDays(display.schedule);

        const totalHours = weekly.reduce((sum, day) => {
          if (
            !day.is_active ||
            day.start_hour === null ||
            day.end_hour === null
          )
            return sum;
          return sum + (day.end_hour - day.start_hour);
        }, 0);
        setWeeklyHours(totalHours);
      } catch (err: unknown) {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Unable to load dashboard.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [isReady, userId]);

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
        </span>
        <p className="text-sm text-muted">Loading your dashboard&hellip;</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className={CARD}>
        <ErrorMessage message={error} />
      </div>
    );
  }

  if (!user) return null;

  const firstName = user.first_name || "there";
  const cleanerProfile = user.cleaner_profile;
  const upcomingBookings = bookings
    .filter((b) => b.status === "confirmed")
    .slice(0, 3);
  const totalPayout = bookings
    .filter((b) => b.status === "confirmed")
    .reduce((sum, b) => sum + b.cleaner_payout_cents, 0);
  const stripeReady = cleanerProfile ? getStripeReady(cleanerProfile) : false;
  const missingItems: string[] = [];
  if (!user.profile_picture_url) missingItems.push("profile photo");
  if (!user.bio) missingItems.push("bio");
  if (!cleanerProfile?.hourly_rate_cents) missingItems.push("hourly rate");
  if (!stripeReady) missingItems.push("Stripe payouts");

  return (
    <div className="space-y-6">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
          {getTodayDateString()}
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          {getGreeting()}, {firstName}
        </h1>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
            Upcoming bookings
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight">
            {upcomingBookings.length}
          </p>
        </div>
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
            Pending payout
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight">
            {totalPayout > 0 ? formatCurrency(totalPayout) : "$0.00"}
          </p>
        </div>
        <div className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-muted">
            Weekly hours
          </p>
          <p className="mt-2 text-3xl font-semibold tracking-tight">
            {weeklyHours}h
          </p>
        </div>
      </div>

      {missingItems.length > 0 ? (
        <div className="rounded-2xl border border-teal/20 bg-teal/5 p-5 dark:border-teal-bright/20 dark:bg-teal-bright/5">
          <p className="text-sm font-semibold">Complete your profile</p>
          <p className="mt-1 text-sm text-muted">
            Add your {missingItems.join(", ")} to get listed for new bookings.
          </p>
          <Link
            href="/cleaner/settings"
            className="mt-3 inline-flex rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110"
          >
            Go to settings
          </Link>
        </div>
      ) : null}

      <section>
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold">Upcoming bookings</h2>
          <Link
            href="/cleaner/bookings"
            className="text-sm font-medium text-teal transition hover:text-teal-bright dark:text-teal-bright dark:hover:text-teal"
          >
            View all
          </Link>
        </div>

        {upcomingBookings.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-border bg-surface-alt/60 p-6 text-center">
            <p className="text-sm text-muted">
              No upcoming bookings right now.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {upcomingBookings.map((booking) => (
              <Link
                key={booking.id}
                href={`/bookings/assigned/${booking.id}`}
                className={`${CARD} block transition hover:border-teal/40`}
              >
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold">
                      {booking.customer.first_name} {booking.customer.last_name}
                    </p>
                    <p className="mt-1 text-sm text-muted">
                      {formatDateLabel(booking.service_date)} &middot;{" "}
                      {formatHour(booking.start_hour)}&ndash;
                      {formatHour(booking.end_hour)}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-semibold text-teal dark:text-teal-bright">
                    {formatCurrency(
                      booking.cleaner_payout_cents,
                      booking.currency,
                    )}
                  </span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {displayDays.length > 0 ? (
        <section>
          <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">This week</h2>
            <Link
              href="/cleaner/availability"
              className="text-sm font-medium text-teal transition hover:text-teal-bright dark:text-teal-bright dark:hover:text-teal"
            >
              Edit schedule
            </Link>
          </div>

          <div className="mt-4 grid grid-cols-7 gap-2">
            {displayDays.map((day) => {
              const hasSlots = day.slots.length > 0;
              return (
                <div
                  key={day.date}
                  className={`rounded-xl border p-3 text-center ${
                    hasSlots
                      ? "border-teal/20 bg-teal/5 dark:border-teal-bright/20 dark:bg-teal-bright/5"
                      : "border-border bg-surface-alt/60"
                  }`}
                >
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-muted">
                    {day.day_name.slice(0, 3)}
                  </p>
                  <p className="mt-1 text-sm font-semibold">
                    {new Date(`${day.date}T00:00:00`).getDate()}
                  </p>
                  {hasSlots ? (
                    <p className="mt-1 text-[10px] text-teal dark:text-teal-bright">
                      {day.slots.length}h
                    </p>
                  ) : (
                    <p className="mt-1 text-[10px] text-muted-foreground">
                      Off
                    </p>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}
