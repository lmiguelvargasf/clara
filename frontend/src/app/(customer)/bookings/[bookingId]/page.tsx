"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import {
  formatBookingPaymentStatus,
  formatBookingPayoutStatus,
  formatDirtSeverityLabel,
  formatEstimateRoomLabel,
  formatHumanizedValues,
  getCustomerBookingStatusPresentation,
} from "@/features/bookings/customerBookingPresentation";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import {
  type CleaningEstimateAnalysis,
  type RestBookingSummary,
  restGetMyBooking,
  restGetMyBookingPhoto,
} from "@/lib/restClient";

const CARD_FRAME =
  "rounded-2xl border border-border bg-surface/80 shadow-sm backdrop-blur-xl";
const CARD = `${CARD_FRAME} p-5 sm:p-6`;
const INNER_CARD = "rounded-xl border border-border bg-surface-alt/80 p-4";
const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const EYEBROW =
  "text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright";
const FOCUS_RING =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal/50 focus-visible:ring-offset-2 focus-visible:ring-offset-background";

function formatAddress(booking: RestBookingSummary): string {
  const line2 = booking.address.address_line2?.trim();
  const cityState = [
    booking.address.city,
    [booking.address.state, booking.address.postal_code]
      .filter(Boolean)
      .join(" ")
      .trim(),
  ]
    .filter(Boolean)
    .join(", ");
  return [booking.address.address_line1, line2, cityState]
    .filter(Boolean)
    .join(", ");
}

function getStatusHeadline(booking: RestBookingSummary): string {
  switch (booking.status) {
    case "pending_payment":
      return "Payment is still pending.";
    case "confirmed":
      return "Booking confirmed.";
    case "completed":
      return "Booking completed.";
    case "cancelled":
      return "Booking cancelled.";
    case "refunded":
      return "Booking refunded.";
  }
}

function getStatusCopy(booking: RestBookingSummary): string {
  switch (booking.status) {
    case "pending_payment":
      return "Stripe Checkout finished in the browser, but Clara has not received the final payment confirmation yet.";
    case "confirmed":
      return "Your booking is secured, your cleaner is assigned, and the visit details are ready below.";
    case "completed":
      return "The visit has been marked complete and Clara has started post-visit payment processing.";
    case "cancelled":
      return "This booking was cancelled before payment completed, so the time slot is no longer reserved.";
    case "refunded":
      return "This booking has been refunded and is no longer holding time on the cleaner's schedule.";
  }
}

function getStatusIconTone(status: RestBookingSummary["status"]): string {
  switch (status) {
    case "confirmed":
      return "bg-teal/10 text-teal dark:bg-teal-bright/10 dark:text-teal-bright";
    case "pending_payment":
      return "bg-amber-500/10 text-amber-600 dark:bg-amber-400/10 dark:text-amber-400";
    case "completed":
      return "bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/10 dark:text-emerald-400";
    case "cancelled":
    case "refunded":
      return "bg-rose-500/10 text-rose-600 dark:bg-rose-400/10 dark:text-rose-400";
  }
}

function StatusIcon({ status }: { status: RestBookingSummary["status"] }) {
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.25, ease: "easeOut" }}
      className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl ${getStatusIconTone(status)}`}
      aria-hidden="true"
    >
      {status === "pending_payment" ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5"
        >
          <path
            fillRule="evenodd"
            d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z"
            clipRule="evenodd"
          />
        </svg>
      ) : status === "cancelled" || status === "refunded" ? (
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5"
        >
          <path
            fillRule="evenodd"
            d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z"
            clipRule="evenodd"
          />
        </svg>
      ) : (
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5"
        >
          <path
            fillRule="evenodd"
            d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
            clipRule="evenodd"
          />
        </svg>
      )}
    </motion.div>
  );
}

function getCheckoutBanner(checkoutState: string | null): {
  body: string;
  title: string;
  toneClasses: string;
} | null {
  if (checkoutState === "success") {
    return {
      body: "Stripe Checkout returned successfully. Clara is still waiting for the payment webhook to finalize this booking.",
      title: "Checkout returned",
      toneClasses:
        "border-teal/20 bg-teal/5 text-foreground dark:border-teal-bright/15 dark:bg-teal-bright/5",
    };
  }
  if (checkoutState === "cancel") {
    return {
      body: "Checkout was cancelled in the browser. If payment does not complete, this reserved slot will expire.",
      title: "Checkout cancelled",
      toneClasses:
        "border-amber-200/80 bg-amber-50/70 text-foreground dark:border-amber-500/20 dark:bg-amber-500/10",
    };
  }
  return null;
}

function getEstimateAnalyses(
  booking: RestBookingSummary,
): CleaningEstimateAnalysis[] {
  if (!booking.cleaning_estimate) return [];
  return booking.cleaning_estimate.analyses.length > 0
    ? booking.cleaning_estimate.analyses
    : [booking.cleaning_estimate.analysis];
}

function formatEstimateLead(booking: RestBookingSummary): string | null {
  if (!booking.cleaning_estimate) return null;

  const analyses = getEstimateAnalyses(booking);
  const areaLabel =
    analyses.length === 1
      ? formatEstimateRoomLabel(analyses[0])
      : `${analyses.length} cleaning areas`;

  return [
    areaLabel,
    `${booking.cleaning_estimate.estimation.estimated_time_minutes} minute estimate`,
  ].join(" · ");
}

function buildEstimateFallbackCopy(booking: RestBookingSummary): string | null {
  const estimateLead = formatEstimateLead(booking);
  if (!estimateLead) return null;
  return `Clara estimated ${estimateLead.toLowerCase()} for this visit.`;
}

function getEstimateObstacles(booking: RestBookingSummary): string[] {
  return formatHumanizedValues(
    getEstimateAnalyses(booking).flatMap(
      (analysis) => analysis.identified_obstacles,
    ),
  );
}

function getEstimateEquipment(booking: RestBookingSummary): string[] {
  if (!booking.cleaning_estimate) return [];
  return formatHumanizedValues(
    booking.cleaning_estimate.estimation.special_equipment_needed,
  );
}

function TagList({
  emptyLabel,
  items,
}: {
  emptyLabel: string;
  items: string[];
}) {
  if (items.length === 0) {
    return <p className="text-sm leading-6 text-muted">{emptyLabel}</p>;
  }

  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => (
        <span
          key={item}
          className="inline-flex rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-foreground"
        >
          {item}
        </span>
      ))}
    </div>
  );
}

function SummaryItem({
  label,
  supporting,
  value,
}: {
  label: string;
  supporting?: string;
  value: ReactNode;
}) {
  return (
    <div className={INNER_CARD}>
      <p className={LABEL}>{label}</p>
      <div className="mt-2 text-sm font-medium text-foreground">{value}</div>
      {supporting ? (
        <p className="mt-1 text-sm text-muted">{supporting}</p>
      ) : null}
    </div>
  );
}

function DisclosureSection({
  children,
  description,
  summary,
}: {
  children: ReactNode;
  description: string;
  summary: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <details
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
      className="rounded-xl border border-border bg-surface-alt/50"
    >
      <summary
        className={`list-none cursor-pointer rounded-xl px-4 py-4 transition hover:bg-surface-alt ${FOCUS_RING}`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-foreground">{summary}</p>
            <p className="mt-1 text-sm leading-6 text-muted">{description}</p>
          </div>
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="mt-0.5 h-4 w-4 shrink-0 text-muted"
          >
            <path
              fillRule="evenodd"
              d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
              clipRule="evenodd"
            />
          </svg>
        </div>
      </summary>
      {open ? (
        <div className="border-t border-border px-4 py-4">{children}</div>
      ) : null}
    </details>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="skeleton h-4 w-28" />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <div className={`${CARD} space-y-4`}>
            <div className="flex items-start gap-4">
              <div className="skeleton h-12 w-12 rounded-2xl" />
              <div className="min-w-0 flex-1 space-y-2">
                <div className="skeleton h-3 w-24" />
                <div className="skeleton h-8 w-56" />
                <div className="skeleton h-4 w-full max-w-xl" />
              </div>
            </div>
          </div>
          <div className={`${CARD} space-y-4`}>
            <div className="skeleton h-3 w-24" />
            <div className="skeleton h-7 w-40" />
            <div className="skeleton h-4 w-full max-w-lg" />
            <div className="skeleton h-24 rounded-xl" />
          </div>
        </div>
        <div className={`${CARD} space-y-3`}>
          <div className="skeleton h-3 w-20" />
          <div className="skeleton h-14 rounded-xl" />
          <div className="skeleton h-20 rounded-xl" />
          <div className="skeleton h-20 rounded-xl" />
          <div className="skeleton h-11 rounded-xl" />
          <div className="skeleton h-11 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

export default function BookingDetailPage() {
  const params = useParams<{ bookingId: string }>();
  const searchParams = useSearchParams();
  const { isReady, userId } = useAuthSession();
  const [booking, setBooking] = useState<RestBookingSummary | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [photoUrl, setPhotoUrl] = useState<string | null>(null);
  const [photoErrorMessage, setPhotoErrorMessage] = useState<string | null>(
    null,
  );
  const [photoStatus, setPhotoStatus] = useState<
    "error" | "idle" | "loaded" | "loading"
  >("idle");

  const bookingId = Number(params.bookingId);
  const checkoutBanner = getCheckoutBanner(searchParams.get("checkout"));

  useEffect(() => {
    if (!isReady || !userId) {
      setBooking(null);
      setLoading(false);
      setErrorMessage(null);
      return;
    }
    if (!Number.isInteger(bookingId) || bookingId <= 0) {
      setBooking(null);
      setLoading(false);
      setErrorMessage("Booking id is invalid.");
      return;
    }
    let active = true;
    setLoading(true);
    setErrorMessage(null);
    restGetMyBooking(bookingId)
      .then((response) => {
        if (active) setBooking(response);
      })
      .catch((error: unknown) => {
        if (active)
          setErrorMessage(
            error instanceof Error
              ? error.message
              : "Unable to load this booking.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bookingId, isReady, userId]);

  useEffect(() => {
    if (!booking?.has_private_photo) {
      setPhotoUrl(null);
      setPhotoErrorMessage(null);
      setPhotoStatus("idle");
      return;
    }

    let active = true;
    let objectUrl = "";
    setPhotoStatus("loading");
    setPhotoErrorMessage(null);
    restGetMyBookingPhoto(booking.id)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPhotoUrl(objectUrl);
        setPhotoStatus("loaded");
      })
      .catch(() => {
        if (!active) return;
        setPhotoUrl(null);
        setPhotoErrorMessage("Unable to load the private booking photo.");
        setPhotoStatus("error");
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [booking]);

  if (!isReady || loading) return <DetailSkeleton />;

  if (errorMessage) {
    return (
      <section className={CARD}>
        <ErrorMessage message={errorMessage} />
      </section>
    );
  }

  if (!booking) return null;

  const status = getCustomerBookingStatusPresentation(booking.status);
  const cleanerName = `${booking.cleaner.first_name} ${booking.cleaner.last_name}`;
  const cleanerMonogram = `${booking.cleaner.first_name[0] ?? ""}${booking.cleaner.last_name[0] ?? ""}`;
  const estimateLead = formatEstimateLead(booking);
  const estimateAnalyses = getEstimateAnalyses(booking);
  const estimateEquipment = getEstimateEquipment(booking);
  const estimateObstacles = getEstimateObstacles(booking);

  return (
    <motion.div
      className="space-y-6"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      <motion.div variants={fadeUp} transition={{ duration: 0.3 }}>
        <Link
          href="/bookings"
          className={`inline-flex items-center gap-2 rounded-full px-1 text-sm font-medium text-muted transition hover:text-foreground ${FOCUS_RING}`}
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="h-4 w-4"
          >
            <path
              fillRule="evenodd"
              d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z"
              clipRule="evenodd"
            />
          </svg>
          Back to bookings
        </Link>
      </motion.div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <motion.section
          variants={fadeUp}
          transition={{ duration: 0.35 }}
          className={`${CARD_FRAME} relative overflow-hidden p-5 sm:p-6 lg:col-start-1 lg:row-start-1`}
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-12 -top-12 h-36 w-36 rounded-full bg-teal/8 blur-3xl dark:bg-teal-bright/8"
          />
          <div className="relative flex items-start gap-4">
            <StatusIcon status={booking.status} />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className={EYEBROW}>Booking #{booking.id}</p>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] ${status.badgeClassName}`}
                >
                  {status.showPulseDot && status.dotClassName ? (
                    <span className="relative flex h-1.5 w-1.5">
                      <span
                        className={`absolute inset-0 animate-ping rounded-full opacity-50 ${status.dotClassName}`}
                      />
                      <span
                        className={`relative inline-flex h-1.5 w-1.5 rounded-full ${status.dotClassName}`}
                      />
                    </span>
                  ) : null}
                  {status.label}
                </span>
              </div>
              <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
                {getStatusHeadline(booking)}
              </h1>
              <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">
                {getStatusCopy(booking)}
              </p>

              {checkoutBanner ? (
                <div
                  className={`mt-5 rounded-xl border px-4 py-3 ${checkoutBanner.toneClasses}`}
                >
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] opacity-80">
                    {checkoutBanner.title}
                  </p>
                  <p className="mt-1.5 text-sm leading-6">
                    {checkoutBanner.body}
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </motion.section>

        <motion.aside
          variants={fadeUp}
          transition={{ duration: 0.35 }}
          className="lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:sticky lg:top-8"
          aria-labelledby="booking-summary-title"
        >
          <section className={`${CARD} space-y-4`}>
            <div>
              <p className={EYEBROW}>At a glance</p>
              <h2
                id="booking-summary-title"
                className="mt-2 text-xl font-semibold tracking-tight text-foreground"
              >
                Your booking
              </h2>
            </div>

            <div className="flex items-center gap-4 rounded-xl border border-border bg-surface-alt/70 p-4">
              <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-linear-to-br from-teal-light to-teal-bright text-sm font-semibold text-white">
                {cleanerMonogram}
              </div>
              <div className="min-w-0">
                <p className={LABEL}>Assigned cleaner</p>
                <p className="mt-1 text-sm font-semibold text-foreground">
                  {cleanerName}
                </p>
              </div>
            </div>

            <SummaryItem
              label="Service date"
              value={
                <p className="text-base font-semibold tracking-tight text-foreground">
                  {formatDateLabel(booking.service_date)}
                </p>
              }
              supporting={`${formatHour(booking.start_hour)} to ${formatHour(booking.end_hour)}`}
            />
            <SummaryItem
              label="Hourly rate"
              value={formatCurrency(
                booking.quoted_hourly_rate_cents,
                booking.currency,
              )}
            />
            <SummaryItem
              label="Duration"
              value={
                <>
                  {booking.duration_hours} hour
                  {booking.duration_hours === 1 ? "" : "s"}
                </>
              }
            />

            <div className="rounded-xl border border-teal/15 bg-linear-to-br from-teal/8 to-teal-bright/6 p-4 dark:border-teal-bright/15">
              <p className={LABEL}>Total charged</p>
              <p className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
                {formatCurrency(booking.gross_amount_cents, booking.currency)}
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <Link
                href="/bookings/new"
                className={`inline-flex w-full items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white shadow-md transition hover:brightness-105 ${FOCUS_RING}`}
              >
                Book another cleaning
              </Link>
              <Link
                href="/bookings"
                className={`inline-flex w-full items-center justify-center rounded-xl border border-border bg-surface px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-surface-alt ${FOCUS_RING}`}
              >
                All bookings
              </Link>
            </div>
          </section>
        </motion.aside>

        <div className="space-y-6 lg:col-start-1 lg:row-start-2">
          <motion.section
            variants={fadeUp}
            transition={{ duration: 0.35 }}
            className={CARD}
          >
            <p className={EYEBROW}>Service location</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
              Where your cleaner will arrive
            </h2>
            <p className="mt-4 text-base leading-7 text-foreground">
              {formatAddress(booking)}
            </p>

            {booking.address.address_instructions ? (
              <div className="mt-5 rounded-xl border border-border bg-surface-alt/80 p-4">
                <p className={LABEL}>Entry instructions</p>
                <p className="mt-2 text-sm leading-6 text-foreground">
                  {booking.address.address_instructions}
                </p>
              </div>
            ) : null}

            {booking.notes ? (
              <div className="mt-4 rounded-xl border border-border bg-surface-alt/80 p-4">
                <p className={LABEL}>Booking notes</p>
                <p className="mt-2 text-sm leading-6 text-foreground">
                  {booking.notes}
                </p>
              </div>
            ) : null}
          </motion.section>

          {booking.mission_brief || booking.cleaning_estimate ? (
            <motion.section
              variants={fadeUp}
              transition={{ duration: 0.35 }}
              className={CARD}
            >
              <p className={EYEBROW}>Cleaning brief</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
                Mission brief
              </h2>
              <p className="mt-4 text-sm leading-7 text-foreground">
                {booking.mission_brief ?? buildEstimateFallbackCopy(booking)}
              </p>

              {estimateLead ? (
                <div className="mt-5 rounded-xl border border-border bg-surface-alt/70 p-4">
                  <p className={LABEL}>Visit estimate</p>
                  <p className="mt-2 text-sm leading-6 text-foreground">
                    {estimateLead}
                  </p>
                </div>
              ) : null}

              {booking.cleaning_estimate ? (
                <div className="mt-5">
                  <DisclosureSection
                    summary="Estimate details"
                    description="Expanded visit analysis, expected duration, and prep notes from Clara's estimate."
                  >
                    <div className="grid gap-3 sm:grid-cols-2">
                      <div className={INNER_CARD}>
                        <p className={LABEL}>Cleaning areas</p>
                        <p className="mt-2 text-sm font-medium text-foreground">
                          {estimateAnalyses.length === 1
                            ? formatEstimateRoomLabel(estimateAnalyses[0])
                            : `${estimateAnalyses.length} areas`}
                        </p>
                      </div>
                      <div className={INNER_CARD}>
                        <p className={LABEL}>Dirt severity</p>
                        <p className="mt-2 text-sm font-medium text-foreground">
                          {formatDirtSeverityLabel(
                            booking.cleaning_estimate.analysis.dirt_severity,
                          )}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className={INNER_CARD}>
                        <p className={LABEL}>Estimated time</p>
                        <p className="mt-2 text-sm font-medium text-foreground">
                          {
                            booking.cleaning_estimate.estimation
                              .estimated_time_minutes
                          }{" "}
                          minutes
                        </p>
                      </div>
                      <div className={INNER_CARD}>
                        <p className={LABEL}>Room breakdown</p>
                        <p className="mt-2 text-sm leading-6 text-foreground">
                          {estimateAnalyses
                            .map(formatEstimateRoomLabel)
                            .join(", ")}
                        </p>
                      </div>
                    </div>
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      <div className={INNER_CARD}>
                        <p className={LABEL}>Equipment</p>
                        <div className="mt-3">
                          <TagList
                            items={estimateEquipment}
                            emptyLabel="No special equipment suggested."
                          />
                        </div>
                      </div>
                      <div className={INNER_CARD}>
                        <p className={LABEL}>Obstacles</p>
                        <div className="mt-3">
                          <TagList
                            items={estimateObstacles}
                            emptyLabel="No obstacles noted."
                          />
                        </div>
                      </div>
                    </div>
                  </DisclosureSection>
                </div>
              ) : null}
            </motion.section>
          ) : null}

          {booking.has_private_photo ? (
            <motion.section
              variants={fadeUp}
              transition={{ duration: 0.35 }}
              className={CARD}
            >
              <p className={EYEBROW}>Private photo</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
                Uploaded room reference
              </h2>
              <p className="mt-2 text-sm leading-6 text-muted">
                This reference stays private to your account and is not shown to
                the cleaner.
              </p>
              <div className="mt-5 overflow-hidden rounded-2xl border border-border bg-surface-alt/80">
                {photoUrl ? (
                  <div className="aspect-[4/3] md:aspect-[16/10]">
                    {/* biome-ignore lint/performance/noImgElement: object URL previews require a standard img tag */}
                    <img
                      src={photoUrl}
                      alt="Private room reference"
                      className="h-full w-full object-cover"
                    />
                  </div>
                ) : photoStatus === "error" ? (
                  <div className="p-5">
                    <ErrorMessage
                      message={
                        photoErrorMessage ??
                        "Unable to load the private booking photo."
                      }
                    />
                  </div>
                ) : (
                  <div className="aspect-[4/3] md:aspect-[16/10]">
                    <span className="skeleton inline-block h-full w-full" />
                  </div>
                )}
              </div>
            </motion.section>
          ) : null}

          <motion.section
            variants={fadeUp}
            transition={{ duration: 0.35 }}
            className={CARD}
          >
            <DisclosureSection
              summary="Operational details"
              description="Payment and payout tracking shown for transparency. These values can update asynchronously."
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className={INNER_CARD}>
                  <p className={LABEL}>Payment status</p>
                  <p className="mt-2 text-sm font-medium text-foreground">
                    {formatBookingPaymentStatus(booking.payment_status)}
                  </p>
                </div>
                <div className={INNER_CARD}>
                  <p className={LABEL}>Payout status</p>
                  <p className="mt-2 text-sm font-medium text-foreground">
                    {formatBookingPayoutStatus(booking.payout_status)}
                  </p>
                </div>
              </div>
            </DisclosureSection>
          </motion.section>
        </div>
      </div>
    </motion.div>
  );
}
