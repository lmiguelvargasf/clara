"use client";

import { motion } from "motion/react";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import {
  type RestBookingSummary,
  restGetMyBooking,
  restGetMyBookingPhoto,
} from "@/lib/restClient";

const CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur sm:p-6 dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";
const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const INNER_CARD =
  "rounded-xl border border-border bg-surface-alt/80 px-4 py-4";

function formatAddress(booking: RestBookingSummary): string {
  const line2 = booking.address.address_line2?.trim();
  return [
    booking.address.address_line1,
    line2,
    `${booking.address.city}, ${booking.address.state} ${booking.address.postal_code}`,
  ]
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
      return "Stripe Checkout started, but Clara has not received a successful payment webhook yet.";
    case "confirmed":
      return "Payment succeeded and the cleaner is assigned to this booking.";
    case "completed":
      return "The cleaner marked this booking complete and payout processing has started.";
    case "cancelled":
      return "This booking was cancelled before payment completed.";
    case "refunded":
      return "This booking was refunded and no longer blocks the cleaner schedule.";
  }
}

function getStatusAccent(status: RestBookingSummary["status"]): string {
  switch (status) {
    case "confirmed":
      return "border-l-[3px] border-l-teal dark:border-l-teal-bright";
    case "pending_payment":
      return "border-l-[3px] border-l-amber-500 dark:border-l-amber-400";
    case "completed":
      return "border-l-[3px] border-l-emerald-500 dark:border-l-emerald-400";
    case "cancelled":
    case "refunded":
      return "border-l-[3px] border-l-rose-500 dark:border-l-rose-400";
  }
}

function StatusIcon({ status }: { status: RestBookingSummary["status"] }) {
  const size = "h-10 w-10 sm:h-12 sm:w-12";
  if (status === "confirmed") {
    return (
      <motion.div
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 20 }}
        className={`flex ${size} items-center justify-center rounded-full bg-teal/10 dark:bg-teal-bright/10`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5 text-teal sm:h-6 sm:w-6 dark:text-teal-bright"
        >
          <path
            fillRule="evenodd"
            d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
            clipRule="evenodd"
          />
        </svg>
      </motion.div>
    );
  }
  if (status === "pending_payment") {
    return (
      <motion.div
        animate={{ scale: [1, 1.06, 1] }}
        transition={{
          duration: 2,
          repeat: Number.POSITIVE_INFINITY,
          ease: "easeInOut",
        }}
        className={`flex ${size} items-center justify-center rounded-full bg-amber-500/10 dark:bg-amber-400/10`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5 text-amber-600 sm:h-6 sm:w-6 dark:text-amber-400"
        >
          <path
            fillRule="evenodd"
            d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z"
            clipRule="evenodd"
          />
        </svg>
      </motion.div>
    );
  }
  if (status === "completed") {
    return (
      <motion.div
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ type: "spring", stiffness: 300, damping: 20 }}
        className={`flex ${size} items-center justify-center rounded-full bg-emerald-500/10 dark:bg-emerald-400/10`}
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 20 20"
          fill="currentColor"
          className="h-5 w-5 text-emerald-600 sm:h-6 sm:w-6 dark:text-emerald-400"
        >
          <path
            fillRule="evenodd"
            d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z"
            clipRule="evenodd"
          />
        </svg>
      </motion.div>
    );
  }
  return (
    <div
      className={`flex ${size} items-center justify-center rounded-full bg-rose-500/10 dark:bg-rose-400/10`}
    >
      <svg
        aria-hidden="true"
        viewBox="0 0 20 20"
        fill="currentColor"
        className="h-5 w-5 text-rose-500 sm:h-6 sm:w-6 dark:text-rose-400"
      >
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z"
          clipRule="evenodd"
        />
      </svg>
    </div>
  );
}

function getCheckoutBanner(checkoutState: string | null): {
  body: string;
  title: string;
  toneClasses: string;
} | null {
  if (checkoutState === "success") {
    return {
      body: "Stripe Checkout returned successfully. Clara still waits for the payment webhook before treating the booking as confirmed.",
      title: "Checkout returned",
      toneClasses:
        "border-teal/30 bg-teal/5 text-foreground dark:border-teal/20 dark:bg-teal/5",
    };
  }
  if (checkoutState === "cancel") {
    return {
      body: "Checkout was cancelled in the browser. If payment does not complete, the reserved slot will expire and you can start a new booking.",
      title: "Checkout cancelled",
      toneClasses:
        "border-amber-200 bg-amber-50/60 text-foreground dark:border-amber-500/20 dark:bg-amber-500/5",
    };
  }
  return null;
}

function formatEstimateLabel(booking: RestBookingSummary): string | null {
  if (!booking.cleaning_estimate) return null;
  const estimate = booking.cleaning_estimate;
  const areaLabel =
    estimate.analyses.length > 1
      ? `${estimate.analyses.length} cleaning areas`
      : `${estimate.analysis.room_size} ${estimate.analysis.room_type}`;
  return [
    areaLabel,
    `${estimate.estimation.estimated_time_minutes} minute estimate`,
  ].join(" · ");
}

function getEstimateObstacles(booking: RestBookingSummary): string {
  if (!booking.cleaning_estimate) return "None noted.";
  const obstacles = Array.from(
    new Set(
      booking.cleaning_estimate.analyses.flatMap((a) => a.identified_obstacles),
    ),
  );
  return obstacles.length > 0 ? obstacles.join(", ") : "None noted.";
}

function DetailSkeleton() {
  return (
    <div className="space-y-6">
      <div className="skeleton h-4 w-28" />
      <div className={`${CARD} space-y-4`}>
        <div className="flex items-center gap-4">
          <div className="skeleton h-12 w-12 rounded-full" />
          <div className="space-y-2">
            <div className="skeleton h-6 w-48" />
            <div className="skeleton h-4 w-64" />
          </div>
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <div className={`${INNER_CARD} space-y-2`}>
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-5 w-36" />
          </div>
          <div className={`${INNER_CARD} space-y-2`}>
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-5 w-36" />
          </div>
        </div>
      </div>
      <div className={`${CARD} space-y-3`}>
        <div className="skeleton h-3 w-16" />
        <div className="skeleton h-5 w-48" />
        <div className="skeleton h-4 w-72" />
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        {[1, 2, 3].map((i) => (
          <div key={i} className={`${INNER_CARD} space-y-2`}>
            <div className="skeleton h-3 w-20" />
            <div className="skeleton h-6 w-24" />
          </div>
        ))}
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
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted transition hover:text-foreground"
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

      {checkoutBanner ? (
        <motion.section
          variants={fadeUp}
          transition={{ duration: 0.3 }}
          className={`rounded-2xl border p-5 ${checkoutBanner.toneClasses}`}
        >
          <p className={LABEL}>{checkoutBanner.title}</p>
          <p className="mt-2 text-sm leading-6">{checkoutBanner.body}</p>
        </motion.section>
      ) : null}

      <motion.section
        variants={fadeUp}
        transition={{ duration: 0.35 }}
        className={`${CARD} ${getStatusAccent(booking.status)}`}
      >
        <div className="flex items-start gap-4">
          <StatusIcon status={booking.status} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
              Booking #{booking.id}
            </p>
            <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {getStatusHeadline(booking)}
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
              {getStatusCopy(booking)}
            </p>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className={INNER_CARD}>
            <p className={LABEL}>Service date</p>
            <p className="mt-2 text-base font-semibold text-foreground">
              {formatDateLabel(booking.service_date)}
            </p>
            <p className="mt-1 text-sm text-muted">
              {formatHour(booking.start_hour)} to {formatHour(booking.end_hour)}
            </p>
          </div>
          <div className={INNER_CARD}>
            <p className={LABEL}>Assigned cleaner</p>
            <p className="mt-2 text-base font-semibold text-foreground">
              {booking.cleaner.first_name} {booking.cleaner.last_name}
            </p>
            <p className="mt-1 text-sm text-muted">
              Payment: {booking.payment_status ?? "pending"}
            </p>
            <p className="text-sm text-muted">
              Payout: {booking.payout_status ?? "not started"}
            </p>
          </div>
        </div>
      </motion.section>

      <motion.section
        variants={fadeUp}
        transition={{ duration: 0.35 }}
        className={CARD}
      >
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
          Address
        </p>
        <h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
          Service location
        </h2>
        <p className="mt-3 text-sm leading-6 text-foreground">
          {formatAddress(booking)}
        </p>
        {booking.address.address_instructions ? (
          <div className={`mt-4 ${INNER_CARD}`}>
            <p className={LABEL}>Entry instructions</p>
            <p className="mt-2 text-sm leading-6 text-foreground">
              {booking.address.address_instructions}
            </p>
          </div>
        ) : null}
        {booking.notes ? (
          <div className={`mt-3 ${INNER_CARD}`}>
            <p className={LABEL}>Booking notes</p>
            <p className="mt-2 text-sm leading-6 text-foreground">
              {booking.notes}
            </p>
          </div>
        ) : null}
      </motion.section>

      <motion.div
        variants={fadeUp}
        transition={{ duration: 0.35 }}
        className="grid gap-4 md:grid-cols-3"
      >
        <div className={INNER_CARD}>
          <p className={LABEL}>Hourly rate</p>
          <p className="mt-2 text-sm text-foreground">
            {formatCurrency(booking.quoted_hourly_rate_cents, booking.currency)}
          </p>
        </div>
        <div className={INNER_CARD}>
          <p className={LABEL}>Duration</p>
          <p className="mt-2 text-sm text-foreground">
            {booking.duration_hours} hour
            {booking.duration_hours === 1 ? "" : "s"}
          </p>
        </div>
        <div className="rounded-xl border border-teal/20 bg-linear-to-br from-teal-light/10 to-teal-bright/5 px-4 py-4 dark:border-teal-bright/15">
          <p className={LABEL}>Total charged</p>
          <p className="mt-2 text-xl font-semibold tracking-tight text-foreground">
            {formatCurrency(booking.gross_amount_cents, booking.currency)}
          </p>
        </div>
      </motion.div>

      {booking.mission_brief || booking.cleaning_estimate ? (
        <motion.section
          variants={fadeUp}
          transition={{ duration: 0.35 }}
          className={CARD}
        >
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Cleaning brief
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
            Mission brief
          </h2>
          {booking.mission_brief ? (
            <p className="mt-3 text-sm leading-6 text-foreground">
              {booking.mission_brief}
            </p>
          ) : null}
          {booking.cleaning_estimate ? (
            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <div className={INNER_CARD}>
                <p className={LABEL}>Estimate</p>
                <p className="mt-2 text-sm leading-6 text-foreground">
                  {formatEstimateLabel(booking)}
                </p>
                <p className="mt-1 text-sm text-muted">
                  Dirt severity:{" "}
                  {booking.cleaning_estimate.analysis.dirt_severity}
                </p>
              </div>
              <div className={INNER_CARD}>
                <p className={LABEL}>Equipment</p>
                <p className="mt-2 text-sm leading-6 text-foreground">
                  {booking.cleaning_estimate.estimation.special_equipment_needed
                    .length > 0
                    ? booking.cleaning_estimate.estimation.special_equipment_needed.join(
                        ", ",
                      )
                    : "No special equipment suggested."}
                </p>
                <p className="mt-1 text-sm text-muted">
                  Obstacles: {getEstimateObstacles(booking)}
                </p>
              </div>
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
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Private photo
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
            Uploaded room reference
          </h2>
          <p className="mt-2 text-sm text-muted">
            This photo stays customer-private and is not shown to the cleaner.
          </p>
          <div className="group mt-4 overflow-hidden rounded-xl border border-border bg-surface-alt/80">
            {photoUrl ? (
              // biome-ignore lint/performance/noImgElement: object URL previews require a standard img tag
              <img
                src={photoUrl}
                alt="Private room reference"
                className="h-80 w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
              />
            ) : photoStatus === "error" ? (
              <div className="px-5 py-5">
                <ErrorMessage
                  message={
                    photoErrorMessage ??
                    "Unable to load the private booking photo."
                  }
                />
              </div>
            ) : (
              <div className="flex h-48 items-center justify-center text-sm text-muted">
                <span className="skeleton inline-block h-full w-full" />
              </div>
            )}
          </div>
        </motion.section>
      ) : null}

      <motion.div
        variants={fadeUp}
        transition={{ duration: 0.3 }}
        className="flex items-center gap-3 pt-2"
      >
        <Link
          href="/bookings/new"
          className="inline-flex items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_0_30px_rgba(15,118,110,0.3)] hover:brightness-105"
        >
          Book another cleaning
        </Link>
        <Link
          href="/bookings"
          className="inline-flex items-center justify-center rounded-xl border border-border bg-surface px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-surface-alt"
        >
          All bookings
        </Link>
      </motion.div>
    </motion.div>
  );
}
