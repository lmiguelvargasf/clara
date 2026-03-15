"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import {
  hasUnlockedCleanerProfile,
  type RestAssignedBooking,
  type RestAvailabilityDisplayDay,
  type RestCleanerProfileSummary,
  type RestConnectAccountStatus,
  type RestConnectPayoutStatus,
  restCreateConnectOnboardingLink,
  restGetAssignedBookings,
  restGetAvailabilityDisplay,
  restGetMe,
  restGetMyWeeklyAvailability,
  restRefreshConnectAccountStatus,
  type User,
} from "@/lib/restClient";

import { buildCurrentWeekRange } from "./dateUtils";

const CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";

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

function getFallbackPayoutStatus(
  cleanerProfile: RestCleanerProfileSummary | null | undefined,
): RestConnectPayoutStatus | null {
  if (!cleanerProfile) return null;
  if (getStripeReady(cleanerProfile)) return "ready";
  if (cleanerProfile.stripe_account_id) return "action_required";
  return "not_started";
}

type PayoutBannerCopy = {
  title: string;
  body: string;
  actionLabel: string | null;
  actionHref: string | null;
  showPrimaryAction: boolean;
  toneClasses: string;
  iconColor: string;
};

function getPayoutStatusCopy(
  payoutStatus: RestConnectPayoutStatus,
  { hasStripeReturnNotice }: { hasStripeReturnNotice: boolean },
): PayoutBannerCopy | null {
  switch (payoutStatus) {
    case "ready":
      return null;
    case "under_review":
      return {
        title: "Stripe is reviewing your payout details",
        body: hasStripeReturnNotice
          ? "Thanks, your details were submitted. Stripe is reviewing them now. No action is needed right now."
          : "Stripe is reviewing your payout details. No action is needed right now.",
        actionLabel: "View payout settings",
        actionHref: "/cleaner/settings",
        showPrimaryAction: false,
        toneClasses:
          "border-border border-l-teal bg-surface-alt/60 dark:border-l-teal-bright",
        iconColor: "text-teal dark:text-teal-bright",
      };
    case "restricted":
      return {
        title: "Stripe has paused this payout account",
        body: "Review the latest payout status in settings and contact support if Stripe continues to block payouts.",
        actionLabel: "Open payout settings",
        actionHref: "/cleaner/settings",
        showPrimaryAction: false,
        toneClasses:
          "border-rose-200 border-l-rose-500 bg-rose-50/80 dark:border-rose-500/20 dark:border-l-rose-400 dark:bg-rose-950/20",
        iconColor: "text-rose-500 dark:text-rose-400",
      };
    case "action_required":
      return {
        title: hasStripeReturnNotice
          ? "Stripe still needs a few more details"
          : "Your payouts need one more step",
        body: hasStripeReturnNotice
          ? "You're close. Stripe still needs a few more details before payouts can be enabled."
          : "Finish the missing Stripe requirements so Clara can release payouts for completed jobs.",
        actionLabel: "Continue Stripe setup",
        actionHref: null,
        showPrimaryAction: true,
        toneClasses:
          "border-amber-200 border-l-amber-500 bg-amber-50/80 dark:border-amber-500/20 dark:border-l-amber-400 dark:bg-amber-950/20",
        iconColor: "text-amber-500 dark:text-amber-400",
      };
    case "not_started":
      return {
        title: "Finish your Stripe payout setup",
        body: "Set up Stripe Connect so Clara can pay out your completed jobs.",
        actionLabel: "Complete Stripe setup",
        actionHref: null,
        showPrimaryAction: true,
        toneClasses:
          "border-teal/20 border-l-teal bg-teal/5 dark:border-teal-bright/20 dark:border-l-teal-bright dark:bg-teal-bright/5",
        iconColor: "text-teal dark:text-teal-bright",
      };
  }
}

function PayoutStatusIcon({
  status,
}: {
  status: Exclude<RestConnectPayoutStatus, "ready">;
}) {
  const cls = "h-5 w-5";
  switch (status) {
    case "not_started":
      return (
        <svg
          aria-hidden="true"
          className={cls}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 8v8M8 12h8" />
        </svg>
      );
    case "action_required":
      return (
        <svg
          aria-hidden="true"
          className={cls}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
          <path d="M12 9v4M12 17h.01" />
        </svg>
      );
    case "under_review":
      return (
        <svg
          aria-hidden="true"
          className={cls}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      );
    case "restricted":
      return (
        <svg
          aria-hidden="true"
          className={cls}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
          <path d="M12 8v4M12 16h.01" />
        </svg>
      );
  }
}

export default function DashboardOverview() {
  const { isReady, userId } = useAuthSession();
  const searchParams = useSearchParams();
  const [user, setUser] = useState<User | null>(null);
  const [bookings, setBookings] = useState<RestAssignedBooking[]>([]);
  const [weeklyHours, setWeeklyHours] = useState<number>(0);
  const [displayDays, setDisplayDays] = useState<RestAvailabilityDisplayDay[]>(
    [],
  );
  const [connectAccountStatus, setConnectAccountStatus] =
    useState<RestConnectAccountStatus | null>(null);
  const [payoutStatusError, setPayoutStatusError] = useState<string | null>(
    null,
  );
  const [payoutActionLoading, setPayoutActionLoading] = useState(false);
  const [payoutActionError, setPayoutActionError] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || !userId) return;

    let active = true;
    setLoading(true);
    setError(null);
    setPayoutStatusError(null);

    (async () => {
      try {
        const me = await restGetMe();
        if (!active) return;

        const cleanerProfile = me.cleaner_profile;
        if (!cleanerProfile || !hasUnlockedCleanerProfile(me)) {
          setUser(me);
          return;
        }

        const weekRange = buildCurrentWeekRange();
        const connectStatusPromise =
          cleanerProfile.stripe_account_id && !getStripeReady(cleanerProfile)
            ? restRefreshConnectAccountStatus()
                .then((status) => ({ status, errorMessage: null }))
                .catch(() => ({
                  status: null,
                  errorMessage: "Unable to refresh your payout status.",
                }))
            : Promise.resolve({
                status: null,
                errorMessage: null,
              });
        const [assigned, weekly, display, payoutStatusResult] =
          await Promise.all([
            cleanerProfile.background_check_status === "verified"
              ? restGetAssignedBookings()
              : Promise.resolve([]),
            restGetMyWeeklyAvailability(),
            restGetAvailabilityDisplay(cleanerProfile.id, weekRange),
            connectStatusPromise,
          ]);

        if (!active) return;
        if (payoutStatusResult.status) {
          setConnectAccountStatus(payoutStatusResult.status);
          setUser({
            ...me,
            cleaner_profile: {
              ...cleanerProfile,
              stripe_account_id: payoutStatusResult.status.stripe_account_id,
              stripe_charges_enabled: payoutStatusResult.status.charges_enabled,
              stripe_payouts_enabled: payoutStatusResult.status.payouts_enabled,
            },
          });
        } else {
          setConnectAccountStatus(null);
          setUser(me);
        }
        setPayoutStatusError(payoutStatusResult.errorMessage);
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

  const handlePayoutAction = async () => {
    if (!user?.cleaner_profile) return;

    const payoutStatus =
      connectAccountStatus?.payout_status ??
      getFallbackPayoutStatus(user.cleaner_profile);
    if (payoutStatus === "not_started") {
      redirectToUrl("/cleaner/onboarding");
      return;
    }
    if (payoutStatus !== "action_required") {
      return;
    }

    setPayoutActionLoading(true);
    setPayoutActionError(null);
    try {
      const result = await restCreateConnectOnboardingLink({
        returnPath: "/cleaner/dashboard",
      });
      redirectToUrl(result.url);
    } catch (err: unknown) {
      setPayoutActionError(
        err instanceof Error
          ? err.message
          : "Unable to open Stripe payout setup.",
      );
    } finally {
      setPayoutActionLoading(false);
    }
  };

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
  const confirmedBookings = bookings.filter((b) => b.status === "confirmed");
  const totalPayout = confirmedBookings.reduce(
    (sum, b) => sum + b.cleaner_payout_cents,
    0,
  );
  const payoutCurrency =
    confirmedBookings[0]?.currency ?? cleanerProfile?.currency ?? "USD";
  const stripeReady = cleanerProfile ? getStripeReady(cleanerProfile) : false;
  const stripeStatusParam = searchParams.get("stripe");
  const hasStripeReturnNotice =
    stripeStatusParam === "return" || stripeStatusParam === "refresh";
  const payoutStatus =
    connectAccountStatus?.payout_status ??
    getFallbackPayoutStatus(cleanerProfile);
  const payoutBannerCopy =
    payoutStatus == null
      ? null
      : getPayoutStatusCopy(payoutStatus, { hasStripeReturnNotice });
  const shouldShowPayoutBanner = payoutBannerCopy != null;
  const missingItems: string[] = [];
  if (!user.profile_picture_url) missingItems.push("profile photo");
  if (!user.bio) missingItems.push("bio");
  if (!cleanerProfile?.hourly_rate_cents) missingItems.push("hourly rate");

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
            {stripeReady ? "Pending payout" : "Payout status"}
          </p>
          {stripeReady ? (
            <p className="mt-2 text-3xl font-semibold tracking-tight">
              {totalPayout > 0
                ? formatCurrency(totalPayout, payoutCurrency)
                : formatCurrency(0, payoutCurrency)}
            </p>
          ) : (
            <p className="mt-2 text-lg font-semibold tracking-tight">
              {payoutStatus === "under_review"
                ? "Under review"
                : payoutStatus === "restricted"
                  ? "Paused"
                  : payoutStatus === "action_required"
                    ? "Needs action"
                    : "Not started"}
            </p>
          )}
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

      {shouldShowPayoutBanner && payoutBannerCopy ? (
        <section
          aria-live="polite"
          className={`rounded-xl border border-l-[3px] p-4 ${payoutBannerCopy.toneClasses}`}
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-4">
            <div className="flex min-w-0 flex-1 items-start gap-3">
              <div className={`mt-0.5 shrink-0 ${payoutBannerCopy.iconColor}`}>
                <PayoutStatusIcon
                  status={
                    payoutStatus as Exclude<RestConnectPayoutStatus, "ready">
                  }
                />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">
                  {payoutBannerCopy.title}
                </h2>
                <p className="mt-0.5 text-sm leading-relaxed text-muted">
                  {payoutBannerCopy.body}
                </p>
              </div>
            </div>
            <div className="shrink-0 pl-8 sm:pl-0">
              {payoutBannerCopy.showPrimaryAction && !payoutStatusError ? (
                <button
                  type="button"
                  onClick={handlePayoutAction}
                  disabled={payoutActionLoading}
                  className="inline-flex justify-center whitespace-nowrap rounded-lg bg-linear-to-r from-teal-light to-teal-bright px-3.5 py-2 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {payoutActionLoading
                    ? "Opening Stripe..."
                    : payoutBannerCopy.actionLabel}
                </button>
              ) : payoutStatusError || payoutBannerCopy.actionHref ? (
                <Link
                  href={
                    payoutStatusError
                      ? "/cleaner/settings"
                      : (payoutBannerCopy.actionHref ?? "/cleaner/settings")
                  }
                  className="inline-flex justify-center whitespace-nowrap rounded-lg border border-border bg-surface px-3.5 py-2 text-sm font-medium text-foreground transition hover:border-teal/40 hover:text-teal dark:bg-surface-alt/70 dark:hover:text-teal-bright"
                >
                  {payoutStatusError
                    ? "View payout settings"
                    : payoutBannerCopy.actionLabel}
                </Link>
              ) : null}
            </div>
          </div>

          {payoutStatusError ? (
            <div className="mt-3">
              <ErrorMessage message={payoutStatusError} />
            </div>
          ) : null}
          {payoutActionError ? (
            <div className="mt-3">
              <ErrorMessage message={payoutActionError} />
            </div>
          ) : null}
        </section>
      ) : null}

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
                href={`/cleaner/bookings/assigned/${booking.id}`}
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
