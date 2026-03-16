import type {
  CleaningEstimateAnalysis,
  RestBookingStatus,
  RestPaymentStatus,
  RestPayoutStatus,
} from "@/lib/restClient";

type CustomerBookingStatusPresentation = {
  badgeClassName: string;
  dotClassName: string | null;
  label: string;
  showPulseDot: boolean;
};

const CUSTOMER_BOOKING_STATUS_PRESENTATION: Record<
  RestBookingStatus,
  CustomerBookingStatusPresentation
> = {
  pending_payment: {
    badgeClassName:
      "border-amber-200/60 bg-amber-50/70 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400",
    dotClassName: "bg-amber-500 dark:bg-amber-400",
    label: "Payment pending",
    showPulseDot: true,
  },
  confirmed: {
    badgeClassName:
      "border-teal/20 bg-teal/10 text-teal dark:border-teal-bright/20 dark:bg-teal-bright/10 dark:text-teal-bright",
    dotClassName: "bg-teal dark:bg-teal-bright",
    label: "Confirmed",
    showPulseDot: true,
  },
  completed: {
    badgeClassName:
      "border-emerald-200/80 bg-emerald-50/80 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-400",
    dotClassName: null,
    label: "Completed",
    showPulseDot: false,
  },
  cancelled: {
    badgeClassName:
      "border-rose-200/80 bg-rose-50/80 text-rose-700 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-400",
    dotClassName: null,
    label: "Cancelled",
    showPulseDot: false,
  },
  refunded: {
    badgeClassName:
      "border-border bg-surface-alt text-muted dark:border-border dark:bg-surface-alt dark:text-muted",
    dotClassName: null,
    label: "Refunded",
    showPulseDot: false,
  },
};

export function getCustomerBookingStatusPresentation(
  status: RestBookingStatus,
): CustomerBookingStatusPresentation {
  return CUSTOMER_BOOKING_STATUS_PRESENTATION[status];
}

export function formatBookingPaymentStatus(
  status: RestPaymentStatus | null,
): string {
  if (status === null) return "Pending";
  return humanizeBookingMachineLabel(status);
}

export function formatBookingPayoutStatus(
  status: RestPayoutStatus | null,
): string {
  if (status === null) return "Not started";
  return humanizeBookingMachineLabel(status);
}

export function humanizeBookingMachineLabel(value: string): string {
  const normalized = value.replace(/[_-]+/g, " ").trim().toLowerCase();
  if (!normalized) return "";
  return normalized[0].toUpperCase() + normalized.slice(1);
}

export function formatHumanizedValues(values: readonly string[]): string[] {
  return Array.from(
    new Set(
      values
        .map((value) => humanizeBookingMachineLabel(value))
        .filter((value) => value.length > 0),
    ),
  );
}

export function formatDirtSeverityLabel(
  severity: CleaningEstimateAnalysis["dirt_severity"],
): string {
  if (severity === 1) return "Light";
  if (severity === 2) return "Moderate";
  return "Heavy";
}

export function formatEstimateRoomLabel(
  analysis: CleaningEstimateAnalysis,
): string {
  const size = humanizeBookingMachineLabel(analysis.room_size);
  const roomType = humanizeBookingMachineLabel(
    analysis.room_type,
  ).toLowerCase();
  return [size, roomType].filter(Boolean).join(" ");
}
