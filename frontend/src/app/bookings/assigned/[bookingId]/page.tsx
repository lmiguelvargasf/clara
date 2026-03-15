"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import {
  type RestAssignedBooking,
  restGetAssignedBooking,
} from "@/lib/restClient";

function formatAddress(booking: RestAssignedBooking): string {
  const line2 = booking.address.address_line2?.trim();
  return [
    booking.address.address_line1,
    line2,
    `${booking.address.city}, ${booking.address.state} ${booking.address.postal_code}`,
  ]
    .filter(Boolean)
    .join(", ");
}

function getStatusHeadline(booking: RestAssignedBooking): string {
  switch (booking.status) {
    case "confirmed":
      return "Visit confirmed.";
    case "completed":
      return "Visit completed.";
    case "pending_payment":
      return "Payment is still pending.";
    case "cancelled":
      return "Visit cancelled.";
    case "refunded":
      return "Visit refunded.";
  }
}

function getStatusCopy(booking: RestAssignedBooking): string {
  switch (booking.status) {
    case "confirmed":
      return "Customer payment succeeded and this visit is assigned to you. Review the arrival details before you head out.";
    case "completed":
      return "This visit was marked complete. Clara has already started or finished the payout flow for this job.";
    case "pending_payment":
      return "This visit is still waiting on payment confirmation, so the assignment may still change.";
    case "cancelled":
      return "This visit was cancelled and should no longer be treated as active work.";
    case "refunded":
      return "This visit was refunded after payment and no longer counts toward active assigned work.";
  }
}

export default function AssignedBookingDetailPage() {
  const params = useParams<{ bookingId: string }>();
  const { isReady, userId, userType } = useAuthSession();
  const [booking, setBooking] = useState<RestAssignedBooking | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const bookingId = Number(params.bookingId);

  useEffect(() => {
    if (!isReady) {
      return;
    }

    if (!userId || userType === "customer") {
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

    restGetAssignedBooking(bookingId)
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
        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Unable to load this booking.",
        );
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
  }, [bookingId, isReady, userId, userType]);

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-6xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Assigned booking
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            Visit briefing
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Review the arrival details, customer notes, and payout summary tied
            to this assigned visit.
          </p>
        </section>

        {!isReady || loading ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <p className="text-sm text-slate-600">Loading visit details...</p>
          </section>
        ) : null}

        {isReady && !userId ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
              Sign in to view this assigned booking
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              Clara only shows cleaner visit details to the signed-in cleaner
              account attached to the job.
            </p>
          </section>
        ) : null}

        {isReady && userType === "customer" ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
              This page is for cleaner booking work
            </h2>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
              Customer accounts keep booking tracking on the customer booking
              pages instead.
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
                      Customer
                    </p>
                    <p className="mt-2 text-lg font-semibold text-slate-950">
                      {booking.customer.first_name} {booking.customer.last_name}
                    </p>
                    <p className="mt-2 text-sm text-slate-600">
                      {booking.customer.email}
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
              </section>

              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Cleaning brief
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                  Booking notes
                </h2>
                {booking.mission_brief ? (
                  <div className="mt-4 rounded-[24px] border border-stone-200 bg-stone-50/70 p-5">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Mission brief
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {booking.mission_brief}
                    </p>
                  </div>
                ) : null}
                <p className="mt-4 text-sm leading-6 text-slate-700">
                  {booking.notes ??
                    "No extra cleaning notes were attached to this booking."}
                </p>
              </section>
            </div>

            <aside className="space-y-6">
              <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                  Payout
                </p>
                <div className="mt-6 space-y-3">
                  <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      You receive
                    </p>
                    <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {formatCurrency(
                        booking.cleaner_payout_cents,
                        booking.currency,
                      )}
                    </p>
                  </div>
                  <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Payment state
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
                      {booking.payment_status ?? "pending"}
                    </p>
                    <p className="mt-1 text-sm leading-6 text-slate-700">
                      Payout: {booking.payout_status ?? "not started"}
                    </p>
                  </div>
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
                      Customer charge
                    </p>
                    <p className="mt-2 text-sm leading-6 text-slate-700">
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
                  Keep the booking workspace close
                </p>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  Return to the bookings list whenever you need to mark the job
                  complete or switch to another assigned visit.
                </p>
                <Link
                  href="/bookings"
                  className="mt-6 inline-flex items-center rounded-full border border-amber-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-amber-50"
                >
                  Back to bookings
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
