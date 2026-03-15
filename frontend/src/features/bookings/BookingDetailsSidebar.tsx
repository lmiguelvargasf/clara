"use client";

import { AnimatePresence, motion } from "motion/react";

import { ErrorMessage } from "@/components/ui";
import type {
  BookingAssistantRecommendation,
  BookingAssistantSavedAddressOption,
  BookingRecommendationLabel,
} from "@/features/bookings/bookingAssistantTypes";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";

type BookingDetailsSidebarProps = {
  selectedCleaner: {
    first_name: string;
    last_name: string;
    hourly_rate_cents: number;
    currency: string;
  } | null;
  selectedDateLabel: string | null;
  startHour: string;
  endHour: string;
  durationHours: number;
  grossAmountCents: number;
  savedAddresses: BookingAssistantSavedAddressOption[];
  selectedSavedAddressId: number | null;
  serviceAddressConfirmed: boolean;
  hasServiceAddress: boolean;
  selectedAddressSummary: string;
  recommendations: BookingAssistantRecommendation[];
  selectedRecommendationLabel: BookingRecommendationLabel | null;
  isCheckoutDisabled: boolean;
  submitting: boolean;
  submitError: string | null;
  onSelectSavedAddress: (assignmentId: number) => void;
  onRecommendationSelected: (rec: BookingAssistantRecommendation) => void;
  onCheckout: () => void;
};

function buildRecommendationTitle(label: BookingRecommendationLabel): string {
  switch (label) {
    case "best_fit":
      return "Best fit";
    case "budget":
      return "Budget";
    case "fastest":
      return "Fastest";
    default: {
      const _exhaustive: never = label;
      return String(_exhaustive);
    }
  }
}

function formatRating(value: number | null): string {
  if (value === null) {
    return "New cleaner";
  }
  return `${value.toFixed(1)} rating`;
}

export default function BookingDetailsSidebar({
  selectedCleaner,
  selectedDateLabel,
  startHour,
  endHour,
  durationHours,
  grossAmountCents,
  savedAddresses,
  selectedSavedAddressId,
  serviceAddressConfirmed,
  hasServiceAddress,
  selectedAddressSummary,
  recommendations,
  selectedRecommendationLabel,
  isCheckoutDisabled,
  submitting,
  submitError,
  onSelectSavedAddress,
  onRecommendationSelected,
  onCheckout,
}: BookingDetailsSidebarProps) {
  const hasCleaner = selectedCleaner !== null;
  const hasTimeWindow = Boolean(selectedDateLabel && startHour && endHour);
  const filledCount =
    (hasCleaner ? 1 : 0) +
    (hasTimeWindow ? 1 : 0) +
    (hasServiceAddress ? 1 : 0);

  return (
    <aside className="flex min-h-0 flex-col bg-surface">
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {hasCleaner ? (
              <motion.div
                key="cleaner"
                initial={{ opacity: 0, y: 16, height: 0 }}
                animate={{ opacity: 1, y: 0, height: "auto" }}
                transition={{ duration: 0.4, ease: "easeOut" }}
                layout
              >
                <div className="rounded-xl border border-border bg-surface-alt/80 px-4 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Cleaner
                  </p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {selectedCleaner.first_name} {selectedCleaner.last_name}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {formatCurrency(
                      selectedCleaner.hourly_rate_cents,
                      selectedCleaner.currency,
                    )}
                    /hr
                  </p>
                </div>
              </motion.div>
            ) : null}

            {hasTimeWindow ? (
              <motion.div
                key="time-window"
                initial={{ opacity: 0, y: 16, height: 0 }}
                animate={{ opacity: 1, y: 0, height: "auto" }}
                transition={{ duration: 0.4, ease: "easeOut" }}
                layout
              >
                <div className="rounded-xl border border-border bg-surface-alt/80 px-4 py-3">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    Visit window
                  </p>
                  <p className="mt-1 text-sm font-medium text-foreground">
                    {selectedDateLabel} &middot; {formatHour(Number(startHour))}{" "}
                    to {formatHour(Number(endHour))}
                  </p>
                </div>
              </motion.div>
            ) : null}

            {savedAddresses.length > 0 || hasServiceAddress ? (
              <motion.div
                key="address"
                initial={{ opacity: 0, y: 16, height: 0 }}
                animate={{ opacity: 1, y: 0, height: "auto" }}
                transition={{ duration: 0.4, ease: "easeOut" }}
                layout
              >
                <div className="rounded-xl border border-border bg-surface-alt/80 px-4 py-3">
                  <div className="flex items-center justify-between">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                      Service address
                    </p>
                    {serviceAddressConfirmed ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-teal dark:text-teal-bright">
                        <svg
                          aria-hidden="true"
                          viewBox="0 0 16 16"
                          fill="currentColor"
                          className="h-3 w-3"
                        >
                          <path
                            fillRule="evenodd"
                            d="M12.416 3.376a.75.75 0 0 1 .208 1.04l-5 7.5a.75.75 0 0 1-1.154.114l-3-3a.75.75 0 0 1 1.06-1.06l2.353 2.353 4.493-6.74a.75.75 0 0 1 1.04-.207Z"
                            clipRule="evenodd"
                          />
                        </svg>
                        Confirmed
                      </span>
                    ) : null}
                  </div>
                  {selectedAddressSummary ? (
                    <p className="mt-1 whitespace-pre-line text-sm font-medium text-foreground">
                      {selectedAddressSummary}
                    </p>
                  ) : null}
                  {!serviceAddressConfirmed ? (
                    <p className="mt-1 text-xs text-muted">
                      Clara will confirm before checkout.
                    </p>
                  ) : null}
                  {savedAddresses.length > 0 ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {savedAddresses.map((addr) => (
                        <button
                          key={addr.assignment_id}
                          type="button"
                          onClick={() =>
                            onSelectSavedAddress(addr.assignment_id)
                          }
                          className={`rounded-full border px-3.5 py-1.5 text-xs font-medium transition active:scale-95 ${
                            addr.assignment_id === selectedSavedAddressId
                              ? "border-teal/50 bg-teal/10 text-teal dark:text-teal-bright"
                              : "border-border bg-surface text-muted hover:text-foreground"
                          }`}
                        >
                          {addr.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </div>

        {recommendations.length > 0 ? (
          <div className="mt-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal dark:text-teal-bright">
              Recommended matches
            </p>
            <div className="mt-3 space-y-2">
              {recommendations.map((rec) => {
                const isSelected = rec.label === selectedRecommendationLabel;
                return (
                  <button
                    key={rec.label}
                    type="button"
                    onClick={() => onRecommendationSelected(rec)}
                    className={`w-full rounded-xl border p-3 text-left transition active:scale-[0.98] ${
                      isSelected
                        ? "border-teal/50 bg-teal/5 shadow-sm"
                        : "border-border bg-surface hover:border-teal/30"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-teal dark:text-teal-bright">
                          {buildRecommendationTitle(rec.label)}
                        </p>
                        <p className="mt-1 text-sm font-medium text-foreground">
                          {rec.cleaner_first_name} {rec.cleaner_last_name}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold text-foreground">
                          {formatCurrency(rec.total_amount_cents, rec.currency)}
                        </p>
                        <p className="text-[10px] text-muted">
                          {formatRating(rec.average_rating)}
                        </p>
                      </div>
                    </div>
                    <p className="mt-1.5 text-xs text-muted">
                      {formatDateLabel(rec.service_date)} &middot;{" "}
                      {formatHour(rec.start_hour)} to {formatHour(rec.end_hour)}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}

        {hasCleaner && durationHours > 0 ? (
          <motion.div
            className="mt-5 rounded-xl bg-teal/5 px-4 py-3"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.3 }}
          >
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Total
            </p>
            <p className="mt-1 text-2xl font-semibold tracking-tight text-foreground">
              {formatCurrency(grossAmountCents, selectedCleaner.currency)}
            </p>
            <p className="mt-0.5 text-xs text-muted">
              {formatCurrency(
                selectedCleaner.hourly_rate_cents,
                selectedCleaner.currency,
              )}{" "}
              per hour
            </p>
          </motion.div>
        ) : null}
      </div>

      <div className="shrink-0 border-t border-border p-4 sm:p-5">
        {submitError ? (
          <div className="mb-3">
            <ErrorMessage message={submitError} />
          </div>
        ) : null}
        <button
          type="button"
          onClick={onCheckout}
          disabled={isCheckoutDisabled}
          className="w-full rounded-full bg-linear-to-r from-teal-light to-teal-bright px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
        >
          {submitting
            ? "Opening secure checkout..."
            : isCheckoutDisabled
              ? `Continue to checkout (${filledCount}/3)`
              : "Continue to checkout"}
        </button>
      </div>
    </aside>
  );
}
