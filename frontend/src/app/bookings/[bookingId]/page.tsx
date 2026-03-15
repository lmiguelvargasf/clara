"use client";

import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import {
  type RestBookingSummary,
  restGetMyBooking,
  restGetMyBookingPhoto,
} from "@/lib/restClient";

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
        "border-teal-200 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ecfeff_100%)] text-teal-900",
    };
  }

  if (checkoutState === "cancel") {
    return {
      body: "Checkout was cancelled in the browser. If payment does not complete, the reserved slot will expire and you can start a new booking.",
      title: "Checkout cancelled",
      toneClasses:
        "border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] text-slate-800",
    };
  }

  return null;
}

function formatEstimateLabel(booking: RestBookingSummary): string | null {
  if (!booking.cleaning_estimate) {
    return null;
  }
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
  if (!booking.cleaning_estimate) {
    return "None noted.";
  }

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
  const { isReady, userId, userType } = useAuthSession();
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
    if (!isReady) {
      return;
    }

    if (!userId) {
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
        if (!active) {
          return;
        }
        setBooking(response);
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        const message =
          error instanceof Error
            ? error.message
            : "Unable to load this booking.";
        setErrorMessage(message);
      })
      .finally(() => {
        if (!active) {
          return;
        }
        setLoading(false);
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
        if (!active) {
          return;
        }
        objectUrl = URL.createObjectURL(blob);
        setPhotoUrl(objectUrl);
        setPhotoStatus("loaded");
      })
      .catch(() => {
        if (!active) {
          return;
        }
        setPhotoUrl(null);
        setPhotoErrorMessage("Unable to load the private booking photo.");
        setPhotoStatus("error");
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [booking]);

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-6xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Booking
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            Booking status
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Review the payment state, assigned cleaner, service address, and
            payout progress for this booking.
          </p>
        </section>

        {checkoutBanner ? (
          <section
            className={`rounded-[30px] border p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)] ${checkoutBanner.toneClasses}`}
          >
            <p className="text-xs font-semibold uppercase tracking-[0.22em]">
              {checkoutBanner.title}
            </p>
            <p className="mt-3 text-sm leading-6">{checkoutBanner.body}</p>
          </section>
        ) : null}

        {!isReady || loading ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <p className="text-sm text-slate-600">Loading booking details...</p>
          </section>
        ) : null}

        {isReady && !userId ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
              Sign in to view this booking
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              Clara only shows booking details to the customer account attached
              to the job.
            </p>
          </section>
        ) : null}

        {isReady && userType === "cleaner" ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
              This page is for customer booking tracking
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              Cleaner accounts track assigned work and payouts from the profile
              page instead.
            </p>
          </section>
        ) : null}

        {errorMessage ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <ErrorMessage message={errorMessage} />
          </section>
        ) : null}

        {booking ? (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
            <div className="space-y-6">
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Booking #{booking.id}
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                  {getStatusHeadline(booking)}
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  {getStatusCopy(booking)}
                </p>

                <div className="mt-8 grid gap-4 md:grid-cols-2">
                  <div className="rounded-[24px] border border-stone-200 bg-stone-50/70 p-5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Service date
                    </p>
                    <p className="mt-2 text-lg font-semibold text-slate-950">
                      {formatDateLabel(booking.service_date)}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      {formatHour(booking.start_hour)} to{" "}
                      {formatHour(booking.end_hour)}
                    </p>
                  </div>
                  <div className="rounded-[24px] border border-stone-200 bg-stone-50/70 p-5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Assigned cleaner
                    </p>
                    <p className="mt-2 text-lg font-semibold text-slate-950">
                      {booking.cleaner.first_name} {booking.cleaner.last_name}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      Payment: {booking.payment_status ?? "pending"}
                    </p>
                    <p className="mt-1 text-sm text-slate-600">
                      Payout: {booking.payout_status ?? "not started"}
                    </p>
                  </div>
                </div>
              </section>

              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Address
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                  Service location
                </h2>
                <p className="mt-4 text-sm leading-6 text-slate-700">
                  {formatAddress(booking)}
                </p>
                {booking.address.address_instructions ? (
                  <div className="mt-6 rounded-[24px] border border-stone-200 bg-stone-50/70 p-5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Entry instructions
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {booking.address.address_instructions}
                    </p>
                  </div>
                ) : null}
                {booking.notes ? (
                  <div className="mt-4 rounded-[24px] border border-stone-200 bg-stone-50/70 p-5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Booking notes
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {booking.notes}
                    </p>
                  </div>
                ) : null}
              </section>

              {booking.mission_brief || booking.cleaning_estimate ? (
                <section className="rounded-[32px] border border-border bg-surface p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8 dark:shadow-[0_20px_55px_rgba(0,0,0,0.28)]">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal dark:text-teal-bright">
                    Cleaning brief
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground">
                    Mission brief
                  </h2>
                  {booking.mission_brief ? (
                    <p className="mt-4 text-sm leading-6 text-foreground">
                      {booking.mission_brief}
                    </p>
                  ) : null}
                  {booking.cleaning_estimate ? (
                    <div className="mt-6 grid gap-4 md:grid-cols-2">
                      <div className="rounded-[24px] border border-border bg-surface-alt/80 p-5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                          Estimate
                        </p>
                        <p className="mt-2 text-sm leading-6 text-foreground">
                          {formatEstimateLabel(booking)}
                        </p>
                        <p className="mt-2 text-sm leading-6 text-muted">
                          Dirt severity:{" "}
                          {booking.cleaning_estimate.analysis.dirt_severity}
                        </p>
                        <p className="mt-2 text-sm leading-6 text-muted">
                          Areas analyzed:{" "}
                          {booking.cleaning_estimate.analyses.length}
                        </p>
                      </div>
                      <div className="rounded-[24px] border border-border bg-surface-alt/80 p-5">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                          Equipment
                        </p>
                        <p className="mt-2 text-sm leading-6 text-foreground">
                          {booking.cleaning_estimate.estimation
                            .special_equipment_needed.length > 0
                            ? booking.cleaning_estimate.estimation.special_equipment_needed.join(
                                ", ",
                              )
                            : "No special equipment suggested."}
                        </p>
                        <p className="mt-2 text-sm leading-6 text-muted">
                          Obstacles: {getEstimateObstacles(booking)}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </section>
              ) : null}

              {booking.has_private_photo ? (
                <section className="rounded-[32px] border border-border bg-surface p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8 dark:shadow-[0_20px_55px_rgba(0,0,0,0.28)]">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal dark:text-teal-bright">
                    Private photo
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-foreground">
                    Uploaded room reference
                  </h2>
                  <p className="mt-4 text-sm leading-6 text-muted">
                    This photo stays customer-private and is not shown to the
                    cleaner.
                  </p>
                  <div className="mt-6 overflow-hidden rounded-[24px] border border-border bg-surface-alt/80">
                    {photoUrl ? (
                      // biome-ignore lint/performance/noImgElement: object URL previews require a standard img tag
                      <img
                        src={photoUrl}
                        alt="Private room reference"
                        className="h-80 w-full object-cover"
                      />
                    ) : photoStatus === "error" ? (
                      <div className="px-6 py-6">
                        <ErrorMessage
                          message={
                            photoErrorMessage ??
                            "Unable to load the private booking photo."
                          }
                        />
                      </div>
                    ) : (
                      <div className="flex h-48 items-center justify-center px-6 text-center text-sm text-muted">
                        Loading the private booking photo...
                      </div>
                    )}
                  </div>
                </section>
              ) : null}
            </div>

            <aside className="space-y-6">
              <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                  Charges
                </p>
                <div className="mt-6 space-y-3">
                  <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Hourly rate
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {formatCurrency(
                        booking.quoted_hourly_rate_cents,
                        booking.currency,
                      )}
                    </p>
                  </div>
                  <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Duration
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {booking.duration_hours} hour
                      {booking.duration_hours === 1 ? "" : "s"}
                    </p>
                  </div>
                  <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Total charged
                    </p>
                    <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {formatCurrency(
                        booking.gross_amount_cents,
                        booking.currency,
                      )}
                    </p>
                  </div>
                </div>
              </section>

              <section className="rounded-[30px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">
                  Next step
                </p>
                <p className="mt-3 text-lg font-semibold tracking-tight text-slate-950">
                  Need another booking?
                </p>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Start a new booking whenever you are ready. Clara will use a
                  fresh Stripe Checkout session for each new job.
                </p>
                <Link
                  href="/bookings/new"
                  className="mt-6 inline-flex items-center rounded-full border border-amber-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-amber-50"
                >
                  Book another cleaning
                </Link>
              </section>

              <AccountActionCluster
                description={null}
                isReadyOverride={Boolean(userId) || isReady}
                logoutRedirectHref="/"
                showProfileLink={true}
                title="Actions"
                userTypeOverride={userType}
              />
            </aside>
          </div>
        ) : null}
      </main>
    </div>
  );
}
