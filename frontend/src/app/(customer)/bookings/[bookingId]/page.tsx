"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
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
      booking.cleaning_estimate.analyses.flatMap(
        (analysis) => analysis.identified_obstacles,
      ),
    ),
  );
  return obstacles.length > 0 ? obstacles.join(", ") : "None noted.";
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
        if (!active) return;
        setBooking(response);
      })
      .catch((error: unknown) => {
        if (!active) return;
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

  if (!isReady || loading) {
    return (
      <div className="flex items-center gap-3 py-12">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
        </span>
        <p className="text-sm text-muted">Loading booking details&hellip;</p>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <section className={CARD}>
        <ErrorMessage message={errorMessage} />
      </section>
    );
  }

  if (!booking) return null;

  return (
    <div className="space-y-6">
      <div>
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
      </div>

      {checkoutBanner ? (
        <section
          className={`rounded-2xl border p-5 ${checkoutBanner.toneClasses}`}
        >
          <p className={LABEL}>{checkoutBanner.title}</p>
          <p className="mt-2 text-sm leading-6">{checkoutBanner.body}</p>
        </section>
      ) : null}

      <section className={CARD}>
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
          Booking #{booking.id}
        </p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
          {getStatusHeadline(booking)}
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          {getStatusCopy(booking)}
        </p>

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
      </section>

      <section className={CARD}>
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
      </section>

      <div className="grid gap-4 md:grid-cols-3">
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
        <div className={INNER_CARD}>
          <p className={LABEL}>Total charged</p>
          <p className="mt-2 text-xl font-semibold tracking-tight text-foreground">
            {formatCurrency(booking.gross_amount_cents, booking.currency)}
          </p>
        </div>
      </div>

      {booking.mission_brief || booking.cleaning_estimate ? (
        <section className={CARD}>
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
        </section>
      ) : null}

      {booking.has_private_photo ? (
        <section className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Private photo
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
            Uploaded room reference
          </h2>
          <p className="mt-2 text-sm text-muted">
            This photo stays customer-private and is not shown to the cleaner.
          </p>
          <div className="mt-4 overflow-hidden rounded-xl border border-border bg-surface-alt/80">
            {photoUrl ? (
              // biome-ignore lint/performance/noImgElement: object URL previews require a standard img tag
              <img
                src={photoUrl}
                alt="Private room reference"
                className="h-80 w-full object-cover"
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
                Loading the private booking photo...
              </div>
            )}
          </div>
        </section>
      ) : null}

      <div className="flex items-center gap-3 pt-2">
        <Link
          href="/bookings/new"
          className="inline-flex items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition hover:-translate-y-0.5 hover:brightness-105"
        >
          Book another cleaning
        </Link>
        <Link
          href="/bookings"
          className="inline-flex items-center justify-center rounded-xl border border-border bg-surface px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-surface-alt"
        >
          All bookings
        </Link>
      </div>
    </div>
  );
}
