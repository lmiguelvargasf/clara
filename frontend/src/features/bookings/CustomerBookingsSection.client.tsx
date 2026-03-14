"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { type RestBookingSummary, restGetMyBookings } from "@/lib/restClient";

type CustomerBookingsSectionProps = {
  limit?: number;
  showViewAllLink?: boolean;
};

const panelClasses =
  "rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8";

function formatAddress(booking: RestBookingSummary): string {
  const line2 = booking.address.address_line2?.trim();
  const cityStatePostal = [
    booking.address.city,
    [booking.address.state, booking.address.postal_code]
      .filter(Boolean)
      .join(" ")
      .trim(),
  ]
    .filter(Boolean)
    .join(", ");

  return [booking.address.address_line1, line2, cityStatePostal]
    .filter(Boolean)
    .join(", ");
}

function getBookingStatusLabel(status: RestBookingSummary["status"]): string {
  if (status === "pending_payment") {
    return "Payment pending";
  }
  if (status === "confirmed") {
    return "Confirmed";
  }
  if (status === "completed") {
    return "Completed";
  }
  if (status === "cancelled") {
    return "Cancelled";
  }
  return "Refunded";
}

function getBookingStatusClasses(status: RestBookingSummary["status"]): string {
  if (status === "pending_payment") {
    return "border-amber-200 bg-amber-50 text-amber-800";
  }
  if (status === "confirmed") {
    return "border-teal-200 bg-teal-50 text-teal-800";
  }
  if (status === "completed") {
    return "border-slate-200 bg-slate-100 text-slate-700";
  }
  return "border-stone-200 bg-stone-100 text-slate-600";
}

export default function CustomerBookingsSection({
  limit,
  showViewAllLink = false,
}: Readonly<CustomerBookingsSectionProps>) {
  const [bookings, setBookings] = useState<RestBookingSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    restGetMyBookings()
      .then((response) => {
        if (!active) {
          return;
        }
        setBookings(response);
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load your bookings.",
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
  }, []);

  const visibleBookings = limit ? bookings.slice(0, limit) : bookings;

  return (
    <section className={panelClasses} data-testid="customer-bookings-section">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
            Customer bookings
          </p>
          <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
            Track your booked cleanings
          </h2>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
            Review payment state, assigned cleaner details, and the service
            windows you already reserved.
          </p>
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Link
            href="/bookings/new"
            className="inline-flex w-full items-center justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 sm:w-auto"
          >
            Book a cleaning
          </Link>
          {showViewAllLink ? (
            <Link
              href="/bookings"
              className="inline-flex w-full items-center justify-center rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-50 sm:w-auto"
            >
              View all bookings
            </Link>
          ) : null}
        </div>
      </div>

      {loading ? (
        <div className="mt-8 rounded-[28px] border border-dashed border-stone-200 bg-stone-50 p-5 text-sm text-slate-500">
          Loading your bookings...
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-6">
          <ErrorMessage message={loadError} />
        </div>
      ) : null}

      {!loading && !loadError && bookings.length === 0 ? (
        <div className="mt-8 rounded-[28px] border border-stone-200 bg-stone-50/70 p-5 text-sm leading-6 text-slate-600">
          You do not have any bookings yet. Start a new cleaning request when
          you are ready.
        </div>
      ) : null}

      {!loading && !loadError && visibleBookings.length > 0 ? (
        <div className="mt-8 space-y-4">
          {visibleBookings.map((booking) => (
            <article
              key={booking.id}
              className="rounded-[28px] border border-stone-200 bg-stone-50/70 p-5"
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-3">
                    <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Booking #{booking.id}
                    </p>
                    <span
                      className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] ${getBookingStatusClasses(
                        booking.status,
                      )}`}
                    >
                      {getBookingStatusLabel(booking.status)}
                    </span>
                  </div>
                  <h3 className="mt-3 text-xl font-semibold text-slate-950">
                    {booking.cleaner.first_name} {booking.cleaner.last_name}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {formatDateLabel(booking.service_date)} ·{" "}
                    {formatHour(booking.start_hour)} to{" "}
                    {formatHour(booking.end_hour)}
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {formatAddress(booking)}
                  </p>
                  {booking.notes ? (
                    <p className="mt-2 text-sm leading-6 text-slate-500">
                      {booking.notes}
                    </p>
                  ) : null}
                </div>

                <div className="w-full rounded-[24px] border border-stone-200 bg-white p-4 lg:min-w-[18rem] lg:max-w-[18rem]">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Payment
                  </p>
                  <p className="mt-2 text-2xl font-semibold text-slate-950">
                    {formatCurrency(
                      booking.gross_amount_cents,
                      booking.currency,
                    )}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    Status: {booking.payment_status ?? "pending"}
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Duration: {booking.duration_hours} hour
                    {booking.duration_hours === 1 ? "" : "s"}
                  </p>
                  <Link
                    href={`/bookings/${booking.id}`}
                    className="mt-4 inline-flex w-full items-center justify-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-100"
                  >
                    View details
                  </Link>
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : null}
    </section>
  );
}
