"use client";

import Link from "next/link";
import type { ChangeEvent, FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import BookingAssistantRail from "@/features/bookings/BookingAssistantRail.client";
import type {
  BookingAssistantDraft,
  BookingAssistantPhotoState,
  BookingAssistantRecommendation,
  BookingAssistantSavedAddressOption,
  BookingRecommendationLabel,
} from "@/features/bookings/bookingAssistantTypes";
import { useBookingAssistantLive } from "@/features/bookings/useBookingAssistantLive";
import {
  formatSavedAddressLabel,
  formatSavedAddressLines,
  sortSavedAddresses,
} from "@/lib/addresses";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import {
  type RestAvailabilityDisplayDay,
  type RestBookableCleaner,
  type RestSavedAddress,
  restCreateCheckoutSession,
  restEstimateCleaning,
  restGetAvailabilityDisplay,
  restGetBookableCleaners,
  restGetMe,
  restGetMySavedAddresses,
  type User,
} from "@/lib/restClient";

type AddressMode = "saved" | "new";
type BookingFlowMode = "assistant" | "form";

type BookingFormState = {
  addressInstructions: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  notes: string;
  postalCode: string;
  state: string;
};

type AssistantDraftState = {
  preferredCleanerName: string;
  budgetCapCents: number | null;
  timeCapHours: number | null;
  contextSummary: string;
  identifiedObstacles: string[];
  specialEquipmentNeeded: string[];
  estimatedTimeMinutes: number | null;
  estimatedTimeConfirmed: boolean;
  selectedRecommendationLabel: BookingRecommendationLabel | null;
};

type PendingSlotSelection = {
  cleanerId: number | null;
  serviceDate: string;
  startHour: string;
  endHour: string;
};

const panelClasses =
  "rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8";
const inputClasses = [
  "mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3",
  "text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none",
  "transition focus:border-teal-600 focus:bg-white",
].join(" ");

const initialFormState: BookingFormState = {
  addressInstructions: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  notes: "",
  postalCode: "",
  state: "",
};

const initialAssistantDraftState: AssistantDraftState = {
  preferredCleanerName: "",
  budgetCapCents: null,
  timeCapHours: null,
  contextSummary: "",
  identifiedObstacles: [],
  specialEquipmentNeeded: [],
  estimatedTimeMinutes: null,
  estimatedTimeConfirmed: false,
  selectedRecommendationLabel: null,
};

function buildPhotoContextSummary(
  estimate: BookingAssistantPhotoState["estimate"],
): string | null {
  if (!estimate) {
    return null;
  }
  const cleaningAreas = estimate.analyses.map(
    (analysis) => `${analysis.room_size} ${analysis.room_type}`,
  );
  const identifiedObstacles = Array.from(
    new Set(
      estimate.analyses.flatMap((analysis) => analysis.identified_obstacles),
    ),
  );
  const summaryParts = [
    `${cleaningAreas.length} cleaning ${cleaningAreas.length === 1 ? "area" : "areas"}`,
    `visible spaces: ${cleaningAreas.join(", ")}`,
    `estimated booking time ${estimate.estimation.estimated_time_minutes} minutes`,
  ];
  if (identifiedObstacles.length > 0) {
    summaryParts.push(`visible obstacles: ${identifiedObstacles.join(", ")}`);
  }
  if (estimate.estimation.special_equipment_needed.length > 0) {
    summaryParts.push(
      `suggested equipment: ${estimate.estimation.special_equipment_needed.join(", ")}`,
    );
  }
  return summaryParts.join(", ");
}

function buildPhotoEstimateNotes(
  estimate: NonNullable<BookingAssistantPhotoState["estimate"]>,
): string {
  const cleaningAreas = estimate.analyses.map(
    (analysis) => `${analysis.room_size} ${analysis.room_type}`,
  );
  const identifiedObstacles = Array.from(
    new Set(
      estimate.analyses.flatMap((analysis) => analysis.identified_obstacles),
    ),
  );
  const noteParts = [
    `Photo analysis suggests ${cleaningAreas.length} cleaning ${cleaningAreas.length === 1 ? "area" : "areas"}: ${cleaningAreas.join(", ")}.`,
    `Estimated time: ${estimate.estimation.estimated_time_minutes} minutes.`,
  ];
  if (identifiedObstacles.length > 0) {
    noteParts.push(`Obstacles: ${identifiedObstacles.join(", ")}.`);
  }
  if (estimate.estimation.special_equipment_needed.length > 0) {
    noteParts.push(
      `Equipment: ${estimate.estimation.special_equipment_needed.join(", ")}.`,
    );
  }
  return noteParts.join(" ");
}

function buildRecommendationNotes(
  existingNotes: string,
  recommendation: BookingAssistantRecommendation,
  contextSummary: string,
): string {
  const trimmedExistingNotes = existingNotes.trim();
  if (trimmedExistingNotes) {
    return trimmedExistingNotes;
  }
  const trimmedContextSummary = contextSummary.trim();
  if (trimmedContextSummary) {
    return trimmedContextSummary;
  }
  return recommendation.rationale;
}

function getDisplayName(user: User | null): string {
  return `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();
}

function getMonogram(user: User | null): string {
  const displayName = getDisplayName(user);
  if (displayName) {
    return displayName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }

  return user?.email?.[0]?.toUpperCase() ?? "C";
}

function formatLocalDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildBookingDateRange(): { endDate: string; startDate: string } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(start.getDate() + 13);

  return {
    endDate: formatLocalDate(end),
    startDate: formatLocalDate(start),
  };
}

function getFirstDateWithSlots(days: RestAvailabilityDisplayDay[]): string {
  return days.find((day) => day.slots.length > 0)?.date ?? days[0]?.date ?? "";
}

function getContiguousEndHours(hours: number[], startHour: number): number[] {
  const hourSet = new Set(hours);
  if (!hourSet.has(startHour)) {
    return [];
  }

  const endHours: number[] = [];
  let currentHour = startHour;
  while (hourSet.has(currentHour)) {
    endHours.push(currentHour + 1);
    currentHour += 1;
  }

  return endHours;
}

function getSelectedDay(
  days: RestAvailabilityDisplayDay[],
  date: string,
): RestAvailabilityDisplayDay | null {
  return days.find((day) => day.date === date) ?? null;
}

function buildAssistantSavedAddressOptions(
  savedAddresses: RestSavedAddress[],
): BookingAssistantSavedAddressOption[] {
  return savedAddresses.map((address) => ({
    assignment_id: address.assignment_id,
    label: formatSavedAddressLabel(address.label),
    summary: formatSavedAddressLines(address),
    is_default: address.is_default,
    address_instructions: address.address_instructions,
  }));
}

export default function NewBookingPage() {
  const { isReady, userId, userType } = useAuthSession();
  const canUseSavedAddresses = userType === "customer";
  const [user, setUser] = useState<User | null>(null);
  const [cleaners, setCleaners] = useState<RestBookableCleaner[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<RestSavedAddress[]>([]);
  const [savedAddressesError, setSavedAddressesError] = useState<string | null>(
    null,
  );
  const [addressMode, setAddressMode] = useState<AddressMode>("new");
  const [bookingFlowMode, setBookingFlowMode] =
    useState<BookingFlowMode>("assistant");
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<
    number | null
  >(null);
  const [serviceAddressConfirmed, setServiceAddressConfirmed] = useState(false);
  const [selectedCleanerId, setSelectedCleanerId] = useState<number | null>(
    null,
  );
  const [availabilityDays, setAvailabilityDays] = useState<
    RestAvailabilityDisplayDay[]
  >([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [startHour, setStartHour] = useState("");
  const [endHour, setEndHour] = useState("");
  const [formState, setFormState] =
    useState<BookingFormState>(initialFormState);
  const [hasExplicitServiceDate, setHasExplicitServiceDate] = useState(false);
  const [hasExplicitAssistantTimeWindow, setHasExplicitAssistantTimeWindow] =
    useState(false);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [assistantDraftState, setAssistantDraftState] = useState(
    initialAssistantDraftState,
  );
  const [photoFiles, setPhotoFiles] = useState<File[]>([]);
  const [photoState, setPhotoState] = useState<BookingAssistantPhotoState>({
    estimate: null,
    errorMessage: null,
    isAnalyzing: false,
  });
  const photoRequestIdRef = useRef(0);
  const generatedPhotoNotesRef = useRef<string | null>(null);
  const pendingSlotSelectionRef = useRef<PendingSlotSelection | null>(null);

  const rememberPendingSlotSelection = useCallback(
    (nextSelection: PendingSlotSelection) => {
      if (
        !nextSelection.cleanerId ||
        !nextSelection.serviceDate ||
        !nextSelection.startHour
      ) {
        pendingSlotSelectionRef.current = null;
        return;
      }

      pendingSlotSelectionRef.current = nextSelection;
    },
    [],
  );

  useEffect(() => {
    if (!isReady) {
      return;
    }

    if (!userId) {
      setUser(null);
      setCleaners([]);
      setSavedAddresses([]);
      setSavedAddressesError(null);
      setAddressMode("new");
      setSelectedSavedAddressId(null);
      setServiceAddressConfirmed(false);
      setSelectedCleanerId(null);
      setAvailabilityDays([]);
      setHasExplicitServiceDate(false);
      setHasExplicitAssistantTimeWindow(false);
      setLoading(false);
      setPageError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setPageError(null);
    setSavedAddressesError(null);
    if (!canUseSavedAddresses) {
      setSavedAddresses([]);
      setAddressMode("new");
      setSelectedSavedAddressId(null);
    }

    Promise.all([
      restGetMe(),
      restGetBookableCleaners(),
      canUseSavedAddresses
        ? restGetMySavedAddresses()
            .then((addresses) => ({
              addresses,
              errorMessage: null as string | null,
            }))
            .catch((error: unknown) => ({
              addresses: [] as RestSavedAddress[],
              errorMessage:
                error instanceof Error
                  ? error.message
                  : "Unable to load saved addresses.",
            }))
        : Promise.resolve({
            addresses: [] as RestSavedAddress[],
            errorMessage: null as string | null,
          }),
    ])
      .then(([currentUser, bookableCleaners, savedAddressesResult]) => {
        if (!active) {
          return;
        }

        setUser(currentUser);
        setCleaners(bookableCleaners);
        const sortedSavedAddresses = sortSavedAddresses(
          savedAddressesResult.addresses,
        );
        setSavedAddresses(sortedSavedAddresses);
        setSavedAddressesError(savedAddressesResult.errorMessage);
        setAddressMode(sortedSavedAddresses.length > 0 ? "saved" : "new");
        setSelectedSavedAddressId(
          sortedSavedAddresses[0]?.assignment_id ?? null,
        );
        setSelectedCleanerId((currentSelectedCleanerId) => {
          if (
            currentSelectedCleanerId &&
            bookableCleaners.some(
              (cleaner) => cleaner.cleaner_id === currentSelectedCleanerId,
            )
          ) {
            return currentSelectedCleanerId;
          }
          return bookableCleaners[0]?.cleaner_id ?? null;
        });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load the booking flow.";
        setPageError(message);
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
  }, [canUseSavedAddresses, isReady, userId]);

  useEffect(() => {
    if (!selectedCleanerId) {
      setAvailabilityDays([]);
      setSelectedDate("");
      setHasExplicitServiceDate(false);
      setStartHour("");
      setEndHour("");
      setAvailabilityLoading(false);
      setAvailabilityError(null);
      return;
    }

    let active = true;
    setAvailabilityLoading(true);
    setAvailabilityError(null);

    restGetAvailabilityDisplay(selectedCleanerId, buildBookingDateRange())
      .then((response) => {
        if (!active) {
          return;
        }

        setAvailabilityDays(response.schedule);
        setSelectedDate((currentSelectedDate) => {
          if (
            currentSelectedDate &&
            response.schedule.some((day) => day.date === currentSelectedDate)
          ) {
            return currentSelectedDate;
          }
          return getFirstDateWithSlots(response.schedule);
        });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load cleaner availability.";
        setAvailabilityError(message);
      })
      .finally(() => {
        if (!active) {
          return;
        }
        setAvailabilityLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCleanerId]);

  useEffect(() => {
    const selectedDay = getSelectedDay(availabilityDays, selectedDate);
    if (!selectedDay || selectedDay.slots.length === 0) {
      const pendingSelection = pendingSlotSelectionRef.current;
      if (
        pendingSelection &&
        pendingSelection.cleanerId === selectedCleanerId &&
        pendingSelection.serviceDate === selectedDate
      ) {
        return;
      }
      setStartHour("");
      setEndHour("");
      return;
    }

    const slotHours = selectedDay.slots.map((slot) => slot.hour);
    setStartHour((currentStartHour) => {
      const pendingSelection = pendingSlotSelectionRef.current;
      if (
        pendingSelection &&
        pendingSelection.cleanerId === selectedCleanerId &&
        pendingSelection.serviceDate === selectedDate &&
        slotHours.includes(Number(pendingSelection.startHour))
      ) {
        return pendingSelection.startHour;
      }
      if (slotHours.includes(Number(currentStartHour))) {
        return currentStartHour;
      }
      return String(slotHours[0] ?? "");
    });
  }, [availabilityDays, selectedCleanerId, selectedDate]);

  useEffect(() => {
    const selectedDay = getSelectedDay(availabilityDays, selectedDate);
    if (!selectedDay || !startHour) {
      const pendingSelection = pendingSlotSelectionRef.current;
      if (
        pendingSelection &&
        pendingSelection.cleanerId === selectedCleanerId &&
        pendingSelection.serviceDate === selectedDate
      ) {
        return;
      }
      setEndHour("");
      return;
    }

    const endHourOptions = getContiguousEndHours(
      selectedDay.slots.map((slot) => slot.hour),
      Number(startHour),
    );
    setEndHour((currentEndHour) => {
      const pendingSelection = pendingSlotSelectionRef.current;
      if (
        pendingSelection &&
        pendingSelection.cleanerId === selectedCleanerId &&
        pendingSelection.serviceDate === selectedDate &&
        pendingSelection.endHour &&
        endHourOptions.includes(Number(pendingSelection.endHour))
      ) {
        return pendingSelection.endHour;
      }
      if (endHourOptions.includes(Number(currentEndHour))) {
        return currentEndHour;
      }
      return String(endHourOptions[0] ?? "");
    });
    const pendingSelection = pendingSlotSelectionRef.current;
    if (
      pendingSelection &&
      pendingSelection.cleanerId === selectedCleanerId &&
      pendingSelection.serviceDate === selectedDate
    ) {
      pendingSlotSelectionRef.current = null;
    }
  }, [availabilityDays, selectedCleanerId, selectedDate, startHour]);

  const selectedSavedAddress =
    addressMode === "saved"
      ? (savedAddresses.find(
          (address) => address.assignment_id === selectedSavedAddressId,
        ) ?? null)
      : null;
  const assistantSavedAddressOptions =
    buildAssistantSavedAddressOptions(savedAddresses);
  const manualAddressReady =
    Boolean(formState.addressLine1.trim()) &&
    Boolean(formState.city.trim()) &&
    Boolean(formState.state.trim()) &&
    Boolean(formState.postalCode.trim());
  const savedAddressReady =
    Boolean(selectedSavedAddress?.address_line1.trim()) &&
    Boolean(selectedSavedAddress?.city.trim()) &&
    Boolean(selectedSavedAddress?.state?.trim()) &&
    Boolean(selectedSavedAddress?.postal_code?.trim());
  const isUsingManualAddress =
    !canUseSavedAddresses ||
    addressMode === "new" ||
    savedAddresses.length === 0;

  const mergeAssistantDraftState = useCallback(
    (patch: BookingAssistantDraft) => {
      setAssistantDraftState((current) => ({
        preferredCleanerName:
          patch.preferred_cleaner_name !== undefined
            ? (patch.preferred_cleaner_name ?? "")
            : current.preferredCleanerName,
        budgetCapCents:
          patch.budget_cap_cents !== undefined
            ? patch.budget_cap_cents
            : current.budgetCapCents,
        timeCapHours:
          patch.time_cap_hours !== undefined
            ? patch.time_cap_hours
            : current.timeCapHours,
        contextSummary:
          patch.context_summary !== undefined
            ? (patch.context_summary ?? "")
            : current.contextSummary,
        identifiedObstacles:
          patch.identified_obstacles !== undefined
            ? patch.identified_obstacles
            : current.identifiedObstacles,
        specialEquipmentNeeded:
          patch.special_equipment_needed !== undefined
            ? patch.special_equipment_needed
            : current.specialEquipmentNeeded,
        estimatedTimeMinutes:
          patch.estimated_time_minutes !== undefined
            ? patch.estimated_time_minutes
            : current.estimatedTimeMinutes,
        estimatedTimeConfirmed:
          patch.estimated_time_confirmed !== undefined
            ? patch.estimated_time_confirmed
            : current.estimatedTimeConfirmed,
        selectedRecommendationLabel:
          patch.selected_recommendation_label !== undefined
            ? (patch.selected_recommendation_label ?? null)
            : current.selectedRecommendationLabel,
      }));
    },
    [],
  );

  const applyAssistantDraftPatch = useCallback(
    (patch: BookingAssistantDraft) => {
      rememberPendingSlotSelection({
        cleanerId:
          patch.selected_cleaner_id !== undefined
            ? (patch.selected_cleaner_id ?? null)
            : selectedCleanerId,
        serviceDate:
          patch.service_date !== undefined
            ? (patch.service_date ?? "")
            : selectedDate,
        startHour:
          patch.start_hour !== undefined
            ? patch.start_hour === null
              ? ""
              : String(patch.start_hour)
            : startHour,
        endHour:
          patch.end_hour !== undefined
            ? patch.end_hour === null
              ? ""
              : String(patch.end_hour)
            : endHour,
      });
      if (patch.selected_cleaner_id !== undefined) {
        setSelectedCleanerId(patch.selected_cleaner_id ?? null);
      }
      if (patch.service_date !== undefined) {
        setHasExplicitServiceDate(patch.service_date !== null);
        setSelectedDate(patch.service_date ?? "");
      }
      if (patch.start_hour !== undefined) {
        setHasExplicitAssistantTimeWindow(patch.start_hour !== null);
        setStartHour(patch.start_hour === null ? "" : String(patch.start_hour));
      }
      if (patch.end_hour !== undefined) {
        setHasExplicitAssistantTimeWindow(patch.end_hour !== null);
        setEndHour(patch.end_hour === null ? "" : String(patch.end_hour));
      }
      if (patch.selected_saved_address_id !== undefined) {
        const nextSavedAddressId = patch.selected_saved_address_id;
        if (nextSavedAddressId === null) {
          setSelectedSavedAddressId(null);
          setServiceAddressConfirmed(false);
        } else if (
          savedAddresses.some(
            (address) => address.assignment_id === nextSavedAddressId,
          )
        ) {
          setAddressMode("saved");
          setSelectedSavedAddressId(nextSavedAddressId);
          setServiceAddressConfirmed(false);
        }
      }
      if (patch.service_address_confirmed !== undefined) {
        setServiceAddressConfirmed(patch.service_address_confirmed);
      }
      if (patch.notes !== undefined) {
        generatedPhotoNotesRef.current = null;
        setFormState((current) => ({
          ...current,
          notes: patch.notes ?? "",
        }));
      }
      mergeAssistantDraftState(patch);
      setSubmitError(null);
    },
    [
      endHour,
      mergeAssistantDraftState,
      rememberPendingSlotSelection,
      savedAddresses,
      selectedCleanerId,
      selectedDate,
      startHour,
    ],
  );

  const getAddressPayload = useCallback(() => {
    if (addressMode === "saved" && selectedSavedAddressId !== null) {
      const savedAddress = savedAddresses.find(
        (address) => address.assignment_id === selectedSavedAddressId,
      );
      if (savedAddress) {
        return {
          addressLine1: savedAddress.address_line1,
          ...(savedAddress.address_line2
            ? { addressLine2: savedAddress.address_line2 }
            : {}),
          city: savedAddress.city,
          state: savedAddress.state ?? "",
          postalCode: savedAddress.postal_code ?? "",
          countryCode: savedAddress.country_code,
          ...(savedAddress.formatted
            ? { formatted: savedAddress.formatted }
            : {}),
          ...(savedAddress.address_instructions
            ? {
                addressInstructions: savedAddress.address_instructions,
              }
            : {}),
        };
      }
    }

    return {
      addressLine1: formState.addressLine1.trim(),
      ...(formState.addressLine2.trim()
        ? { addressLine2: formState.addressLine2.trim() }
        : {}),
      city: formState.city.trim(),
      state: formState.state.trim(),
      postalCode: formState.postalCode.trim(),
      countryCode: "US",
      ...(formState.addressInstructions.trim()
        ? {
            addressInstructions: formState.addressInstructions.trim(),
          }
        : {}),
    };
  }, [addressMode, formState, savedAddresses, selectedSavedAddressId]);

  const startCheckout = useCallback(
    async (draftOverride?: BookingAssistantDraft) => {
      const cleanerId =
        draftOverride?.selected_cleaner_id ?? selectedCleanerId ?? null;
      const serviceDate =
        draftOverride?.service_date ??
        (draftOverride
          ? hasExplicitServiceDate
            ? selectedDate
            : null
          : selectedDate);
      const resolvedStartHour =
        draftOverride?.start_hour ??
        (draftOverride
          ? hasExplicitAssistantTimeWindow && startHour
            ? Number(startHour)
            : null
          : startHour
            ? Number(startHour)
            : null);
      const resolvedEndHour =
        draftOverride?.end_hour ??
        (draftOverride
          ? hasExplicitAssistantTimeWindow && endHour
            ? Number(endHour)
            : null
          : endHour
            ? Number(endHour)
            : null);
      const resolvedNotes =
        draftOverride?.notes !== undefined
          ? (draftOverride.notes ?? "").trim()
          : formState.notes.trim();

      if (
        !cleanerId ||
        !serviceDate ||
        !resolvedStartHour ||
        !resolvedEndHour
      ) {
        setSubmitError("Choose a cleaner, a date, and a time window first.");
        throw new Error("Choose a cleaner, a date, and a time window first.");
      }

      if (addressMode === "saved" && !savedAddressReady) {
        setSubmitError(
          "Choose a complete saved address or switch to a new address.",
        );
        throw new Error(
          "Choose a complete saved address or switch to a new address.",
        );
      }

      if (isUsingManualAddress && !manualAddressReady) {
        setSubmitError("Add a complete service address before checkout.");
        throw new Error("Add a complete service address before checkout.");
      }

      setSubmitting(true);
      setSubmitError(null);

      try {
        const result = await restCreateCheckoutSession({
          cleanerId,
          serviceDate,
          startHour: resolvedStartHour,
          endHour: resolvedEndHour,
          ...getAddressPayload(),
          ...(resolvedNotes ? { notes: resolvedNotes } : {}),
          photos: photoFiles,
        });

        if (!result.checkout_url) {
          throw new Error("Stripe Checkout URL was missing.");
        }

        redirectToUrl(result.checkout_url);
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Unable to start checkout.";
        setSubmitError(message);
        throw error;
      } finally {
        setSubmitting(false);
      }
    },
    [
      addressMode,
      endHour,
      formState.notes,
      getAddressPayload,
      isUsingManualAddress,
      manualAddressReady,
      photoFiles,
      savedAddressReady,
      selectedCleanerId,
      selectedDate,
      startHour,
      hasExplicitAssistantTimeWindow,
      hasExplicitServiceDate,
    ],
  );

  const {
    messages: assistantMessages,
    status: assistantStatus,
    errorMessage: assistantErrorMessage,
    isConnected: isAssistantConnected,
    isVoiceActive: isAssistantVoiceActive,
    isAssistantSpeaking,
    microphoneSupported,
    recommendations,
    sendText: sendAssistantText,
    sendSilentText,
    sendDraftPatch,
    toggleVoice: toggleAssistantVoice,
    clearError: clearAssistantError,
  } = useBookingAssistantLive({
    onDraftPatch: applyAssistantDraftPatch,
    onCheckoutRequested: startCheckout,
  });

  const handleAssistantSavedAddressSelected = useCallback(
    (assignmentId: number) => {
      const nextSavedAddress = savedAddresses.find(
        (address) => address.assignment_id === assignmentId,
      );
      if (!nextSavedAddress) {
        return;
      }
      setAddressMode("saved");
      setSelectedSavedAddressId(assignmentId);
      setServiceAddressConfirmed(false);
      setSubmitError(null);
      sendSilentText(
        `The customer selected the ${formatSavedAddressLabel(
          nextSavedAddress.label,
        )} saved address. Confirm that this is the correct service address before checkout.`,
      );
    },
    [savedAddresses, sendSilentText],
  );

  const handlePhotoSelected = useCallback(
    async (files: File[]) => {
      photoRequestIdRef.current += 1;
      const currentRequestId = photoRequestIdRef.current;
      const previousGeneratedPhotoNotes = generatedPhotoNotesRef.current;
      const shouldReplacePhotoGeneratedNotes =
        !formState.notes.trim() ||
        formState.notes === previousGeneratedPhotoNotes;
      setPhotoFiles(files);

      if (files.length === 0) {
        setPhotoState({
          estimate: null,
          errorMessage: null,
          isAnalyzing: false,
        });
        if (shouldReplacePhotoGeneratedNotes) {
          setFormState((current) => ({
            ...current,
            notes: "",
          }));
        }
        generatedPhotoNotesRef.current = null;
        mergeAssistantDraftState({
          estimated_time_minutes: null,
          estimated_time_confirmed: false,
          identified_obstacles: [],
          special_equipment_needed: [],
        });
        sendDraftPatch({
          estimated_time_minutes: null,
          estimated_time_confirmed: false,
          identified_obstacles: [],
          special_equipment_needed: [],
          context_summary: assistantDraftState.contextSummary.trim() || null,
          ...(shouldReplacePhotoGeneratedNotes ? { notes: null } : {}),
        });
        return;
      }

      setPhotoState({
        estimate: null,
        errorMessage: null,
        isAnalyzing: true,
      });

      try {
        const result = await restEstimateCleaning({ images: files });
        if (photoRequestIdRef.current !== currentRequestId) {
          return;
        }
        const identifiedObstacles = Array.from(
          new Set(
            result.estimate.analyses.flatMap(
              (analysis) => analysis.identified_obstacles,
            ),
          ),
        );
        const generatedPhotoNotes = buildPhotoEstimateNotes(result.estimate);
        const photoContextSummary = buildPhotoContextSummary(result.estimate);
        const combinedContextSummary = [
          assistantDraftState.contextSummary.trim(),
          photoContextSummary,
        ]
          .filter(Boolean)
          .join(". ");
        setPhotoState({
          estimate: result.estimate,
          errorMessage: null,
          isAnalyzing: false,
        });
        mergeAssistantDraftState({
          estimated_time_minutes:
            result.estimate.estimation.estimated_time_minutes,
          estimated_time_confirmed: false,
          identified_obstacles: identifiedObstacles,
          special_equipment_needed:
            result.estimate.estimation.special_equipment_needed,
        });
        if (shouldReplacePhotoGeneratedNotes) {
          setFormState((current) => ({
            ...current,
            notes: generatedPhotoNotes,
          }));
          generatedPhotoNotesRef.current = generatedPhotoNotes;
        }
        sendDraftPatch({
          estimated_time_minutes:
            result.estimate.estimation.estimated_time_minutes,
          estimated_time_confirmed: false,
          identified_obstacles: identifiedObstacles,
          special_equipment_needed:
            result.estimate.estimation.special_equipment_needed,
          context_summary: combinedContextSummary || null,
          ...(shouldReplacePhotoGeneratedNotes
            ? { notes: generatedPhotoNotes }
            : {}),
        });
        sendSilentText(
          `${files.length === 1 ? "A private room photo was analyzed." : `${files.length} private room photos were analyzed.`} Tell the customer what service this seems to be and ask whether they accept the estimated time of ${result.estimate.estimation.estimated_time_minutes} minutes or want to modify it. Do not assume a one-hour cleaning. If they accept, set estimated_time_confirmed to true. If they want a different duration, update estimated_time_minutes, set estimated_time_confirmed to true, update the booking notes with concise service notes from the photo findings, and then recommend up to three matches if the draft is ready.`,
        );
      } catch (error: unknown) {
        if (photoRequestIdRef.current !== currentRequestId) {
          return;
        }
        setPhotoState({
          estimate: null,
          errorMessage:
            error instanceof Error
              ? error.message
              : "Unable to analyze the room photo.",
          isAnalyzing: false,
        });
        if (shouldReplacePhotoGeneratedNotes) {
          setFormState((current) => ({
            ...current,
            notes: "",
          }));
        }
        generatedPhotoNotesRef.current = null;
        mergeAssistantDraftState({
          estimated_time_minutes: null,
          estimated_time_confirmed: false,
          identified_obstacles: [],
          special_equipment_needed: [],
        });
        sendDraftPatch({
          estimated_time_minutes: null,
          estimated_time_confirmed: false,
          identified_obstacles: [],
          special_equipment_needed: [],
          context_summary: assistantDraftState.contextSummary.trim() || null,
          ...(shouldReplacePhotoGeneratedNotes ? { notes: null } : {}),
        });
      }
    },
    [
      assistantDraftState.contextSummary,
      formState.notes,
      mergeAssistantDraftState,
      sendDraftPatch,
      sendSilentText,
    ],
  );

  const handleRecommendationSelected = useCallback(
    (recommendation: BookingAssistantRecommendation) => {
      rememberPendingSlotSelection({
        cleanerId: recommendation.cleaner_id,
        serviceDate: recommendation.service_date,
        startHour: String(recommendation.start_hour),
        endHour: String(recommendation.end_hour),
      });
      setSelectedCleanerId(recommendation.cleaner_id);
      setHasExplicitServiceDate(true);
      setSelectedDate(recommendation.service_date);
      setStartHour(String(recommendation.start_hour));
      setEndHour(String(recommendation.end_hour));
      setHasExplicitAssistantTimeWindow(true);
      setFormState((current) => ({
        ...current,
        notes: buildRecommendationNotes(
          current.notes,
          recommendation,
          assistantDraftState.contextSummary,
        ),
      }));
      setAssistantDraftState((current) => ({
        ...current,
        selectedRecommendationLabel: recommendation.label,
      }));
      setSubmitError(null);
    },
    [assistantDraftState.contextSummary, rememberPendingSlotSelection],
  );

  const assistantDraftServiceDate = hasExplicitServiceDate
    ? selectedDate || null
    : null;
  const assistantDraftStartHour =
    hasExplicitAssistantTimeWindow && startHour ? Number(startHour) : null;
  const assistantDraftEndHour =
    hasExplicitAssistantTimeWindow && endHour ? Number(endHour) : null;

  useEffect(() => {
    const photoContextSummary = buildPhotoContextSummary(photoState.estimate);
    const combinedContextSummary = [
      assistantDraftState.contextSummary.trim(),
      photoContextSummary,
    ]
      .filter(Boolean)
      .join(". ");

    sendDraftPatch({
      selected_cleaner_id: selectedCleanerId,
      service_date: assistantDraftServiceDate,
      start_hour: assistantDraftStartHour,
      end_hour: assistantDraftEndHour,
      estimated_time_minutes: assistantDraftState.estimatedTimeMinutes,
      estimated_time_confirmed: assistantDraftState.estimatedTimeConfirmed,
      identified_obstacles: assistantDraftState.identifiedObstacles,
      special_equipment_needed: assistantDraftState.specialEquipmentNeeded,
      preferred_cleaner_name:
        assistantDraftState.preferredCleanerName.trim() || null,
      budget_cap_cents: assistantDraftState.budgetCapCents,
      time_cap_hours: assistantDraftState.timeCapHours,
      has_service_address:
        (addressMode === "saved" && savedAddressReady) ||
        (isUsingManualAddress && manualAddressReady),
      saved_address_options: assistantSavedAddressOptions,
      selected_saved_address_id:
        addressMode === "saved" ? selectedSavedAddressId : null,
      service_address_confirmed: serviceAddressConfirmed,
      notes: formState.notes.trim() || null,
      context_summary: combinedContextSummary || null,
      selected_recommendation_label:
        assistantDraftState.selectedRecommendationLabel,
    });
  }, [
    addressMode,
    assistantDraftState.budgetCapCents,
    assistantDraftState.contextSummary,
    assistantDraftState.estimatedTimeMinutes,
    assistantDraftState.estimatedTimeConfirmed,
    assistantDraftState.identifiedObstacles,
    assistantDraftState.preferredCleanerName,
    assistantDraftState.selectedRecommendationLabel,
    assistantSavedAddressOptions,
    assistantDraftState.specialEquipmentNeeded,
    assistantDraftState.timeCapHours,
    assistantDraftEndHour,
    assistantDraftServiceDate,
    assistantDraftStartHour,
    formState.notes,
    isUsingManualAddress,
    manualAddressReady,
    photoState.estimate,
    savedAddressReady,
    selectedSavedAddressId,
    selectedCleanerId,
    sendDraftPatch,
    serviceAddressConfirmed,
  ]);

  const handleInputChange =
    (field: keyof BookingFormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFormState((current) => ({
        ...current,
        [field]: event.target.value,
      }));
      if (field === "notes") {
        generatedPhotoNotesRef.current = null;
      } else {
        setServiceAddressConfirmed(false);
      }
      setSubmitError(null);
    };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await startCheckout();
    } catch {}
  };

  const selectedCleaner =
    cleaners.find((cleaner) => cleaner.cleaner_id === selectedCleanerId) ??
    null;
  const selectedDay = getSelectedDay(availabilityDays, selectedDate);
  const startHourOptions = selectedDay?.slots.map((slot) => slot.hour) ?? [];
  const endHourOptions =
    selectedDay && startHour
      ? getContiguousEndHours(
          selectedDay.slots.map((slot) => slot.hour),
          Number(startHour),
        )
      : [];
  const durationHours =
    startHour && endHour ? Number(endHour) - Number(startHour) : 0;
  const grossAmountCents =
    selectedCleaner && durationHours > 0
      ? selectedCleaner.hourly_rate_cents * durationHours
      : 0;
  const selectedAddressSummary =
    addressMode === "saved" && selectedSavedAddress
      ? formatSavedAddressLines(selectedSavedAddress)
      : [
          formState.addressLine1.trim(),
          formState.addressLine2.trim(),
          [
            formState.city.trim(),
            [formState.state.trim(), formState.postalCode.trim()]
              .filter(Boolean)
              .join(" ")
              .trim(),
          ]
            .filter(Boolean)
            .join(", "),
        ]
          .filter(Boolean)
          .join("\n");
  const isCheckoutDisabled =
    submitting ||
    !selectedCleaner ||
    !selectedDay ||
    !startHour ||
    !endHour ||
    !(
      (addressMode === "saved" && savedAddressReady) ||
      (isUsingManualAddress && manualAddressReady)
    );
  const isAssistantFlowActive = bookingFlowMode === "assistant";

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-7xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Booking
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            Book a cleaner and pay by card.
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Choose a verified cleaner, lock in an open time window, add your
            service address, and continue to Stripe Checkout to confirm the
            booking.
          </p>
        </section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            {!isReady || loading ? (
              <section className={panelClasses}>
                <p className="text-sm text-slate-600">
                  Loading available cleaners and your booking profile...
                </p>
              </section>
            ) : null}

            {pageError ? (
              <section className={panelClasses}>
                <ErrorMessage message={pageError} />
              </section>
            ) : null}

            {isReady && !userId ? (
              <section className={panelClasses}>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Sign in to start booking
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Clara ties every booking to a customer account so payment,
                  scheduling, and support all stay attached to one profile.
                </p>
              </section>
            ) : null}

            {isReady && userType === "cleaner" ? (
              <section className={panelClasses}>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Booking is only available to customers
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Cleaner accounts manage rates, Stripe onboarding,
                  availability, and assigned jobs from the profile area instead.
                </p>
                <Link
                  href="/profile"
                  className="mt-6 inline-flex items-center rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                >
                  Open profile
                </Link>
              </section>
            ) : null}

            {user && user.user_type === "customer" && cleaners.length === 0 ? (
              <section className={panelClasses}>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  No cleaners are ready for booking yet
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Clara only shows verified cleaners with connected Stripe
                  payouts and an hourly rate set. Check back once cleaner
                  onboarding is complete.
                </p>
              </section>
            ) : null}

            {user && user.user_type === "customer" && cleaners.length > 0 ? (
              <div className="space-y-6">
                <section className={panelClasses}>
                  <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
                    <div className="max-w-2xl">
                      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                        Booking mode
                      </p>
                      <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                        Choose how you want to book.
                      </h2>
                      <p className="mt-3 text-sm leading-6 text-slate-600">
                        Use Clara&apos;s assistant to talk through the booking,
                        or switch to the manual form when you want direct
                        control over each step.
                      </p>
                    </div>
                    <div
                      className="inline-flex w-full rounded-full border border-stone-200 bg-stone-100/90 p-1 sm:w-auto"
                      role="tablist"
                      aria-label="Booking flow modes"
                    >
                      <button
                        id="booking-flow-tab-assistant"
                        type="button"
                        role="tab"
                        aria-selected={isAssistantFlowActive}
                        aria-controls="booking-flow-panel-assistant"
                        onClick={() => setBookingFlowMode("assistant")}
                        className={`flex-1 rounded-full px-5 py-3 text-sm font-semibold transition sm:flex-none ${
                          isAssistantFlowActive
                            ? "bg-white text-slate-950 shadow-[0_12px_30px_rgba(15,34,39,0.08)]"
                            : "text-slate-600 hover:text-slate-950"
                        }`}
                      >
                        Assistant
                      </button>
                      <button
                        id="booking-flow-tab-form"
                        type="button"
                        role="tab"
                        aria-selected={!isAssistantFlowActive}
                        aria-controls="booking-flow-panel-form"
                        onClick={() => setBookingFlowMode("form")}
                        className={`flex-1 rounded-full px-5 py-3 text-sm font-semibold transition sm:flex-none ${
                          !isAssistantFlowActive
                            ? "bg-white text-slate-950 shadow-[0_12px_30px_rgba(15,34,39,0.08)]"
                            : "text-slate-600 hover:text-slate-950"
                        }`}
                      >
                        Manual form
                      </button>
                    </div>
                  </div>

                  <div className="mt-8 grid gap-4 md:grid-cols-2">
                    <div className="rounded-[24px] border border-stone-200 bg-[linear-gradient(180deg,_rgba(240,253,250,0.9)_0%,_#ffffff_100%)] p-5">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal-800">
                        Assistant-led
                      </p>
                      <p className="mt-3 text-sm leading-6 text-slate-600">
                        Best when you want Clara to rank options, react to a
                        room photo, and move toward checkout from chat or voice.
                      </p>
                    </div>
                    <div className="rounded-[24px] border border-stone-200 bg-white p-5">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                        Manual form
                      </p>
                      <p className="mt-3 text-sm leading-6 text-slate-600">
                        Best when you already know the cleaner, time window, and
                        address details you want to enter by hand.
                      </p>
                    </div>
                  </div>
                </section>

                {isAssistantFlowActive ? (
                  <div
                    id="booking-flow-panel-assistant"
                    role="tabpanel"
                    aria-labelledby="booking-flow-tab-assistant"
                    className="space-y-6"
                  >
                    <section className={panelClasses}>
                      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                        <div className="max-w-2xl">
                          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                            Main flow
                          </p>
                          <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                            Start with the booking assistant.
                          </h2>
                          <p className="mt-3 text-sm leading-6 text-slate-600">
                            Clara can gather context, keep your private photo
                            customer-only, and suggest the best-fit, budget, or
                            fastest match without moving you away from the live
                            booking draft.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => setBookingFlowMode("form")}
                          className="inline-flex items-center justify-center rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                        >
                          Open manual form
                        </button>
                      </div>

                      {submitError ? (
                        <div className="mt-6">
                          <ErrorMessage message={submitError} />
                        </div>
                      ) : null}

                      {submitting ? (
                        <p className="mt-4 text-sm text-slate-500">
                          Opening secure checkout...
                        </p>
                      ) : null}
                    </section>

                    <BookingAssistantRail
                      messages={assistantMessages}
                      status={assistantStatus}
                      errorMessage={assistantErrorMessage}
                      isConnected={isAssistantConnected}
                      isVoiceActive={isAssistantVoiceActive}
                      isAssistantSpeaking={isAssistantSpeaking}
                      microphoneSupported={microphoneSupported}
                      savedAddresses={assistantSavedAddressOptions}
                      selectedSavedAddressId={
                        addressMode === "saved" ? selectedSavedAddressId : null
                      }
                      hasServiceAddress={
                        (addressMode === "saved" && savedAddressReady) ||
                        (isUsingManualAddress && manualAddressReady)
                      }
                      serviceAddressConfirmed={serviceAddressConfirmed}
                      usingManualAddress={isUsingManualAddress}
                      photoFiles={photoFiles}
                      photoState={photoState}
                      estimatedTimeMinutes={
                        assistantDraftState.estimatedTimeMinutes
                      }
                      estimatedTimeConfirmed={
                        assistantDraftState.estimatedTimeConfirmed
                      }
                      recommendations={recommendations}
                      selectedRecommendationLabel={
                        assistantDraftState.selectedRecommendationLabel
                      }
                      onSendText={sendAssistantText}
                      onToggleVoice={toggleAssistantVoice}
                      onSelectSavedAddress={handleAssistantSavedAddressSelected}
                      onPhotoSelected={handlePhotoSelected}
                      onRecommendationSelected={handleRecommendationSelected}
                      onClearError={clearAssistantError}
                    />
                  </div>
                ) : (
                  <div
                    id="booking-flow-panel-form"
                    role="tabpanel"
                    aria-labelledby="booking-flow-tab-form"
                  >
                    <form onSubmit={handleSubmit} className="space-y-6">
                      <section className={panelClasses}>
                        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                          Step 1
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          Choose your cleaner
                        </h2>
                        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                          Clara only lists verified cleaners whose booking
                          payouts are ready to go.
                        </p>

                        <div className="mt-8 grid gap-4 lg:grid-cols-2">
                          {cleaners.map((cleaner) => {
                            const isSelected =
                              cleaner.cleaner_id === selectedCleanerId;
                            return (
                              <button
                                key={cleaner.cleaner_id}
                                type="button"
                                onClick={() => {
                                  setSelectedCleanerId(cleaner.cleaner_id);
                                  setHasExplicitServiceDate(false);
                                  setHasExplicitAssistantTimeWindow(false);
                                  setSubmitError(null);
                                }}
                                className={`rounded-[28px] border p-5 text-left transition ${
                                  isSelected
                                    ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_20px_45px_rgba(15,118,110,0.12)]"
                                    : "border-stone-200 bg-stone-50/70 hover:border-teal-300 hover:bg-white"
                                }`}
                              >
                                <div className="flex items-start gap-4">
                                  <div className="flex h-14 w-14 items-center justify-center rounded-[22px] bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-base font-semibold text-white shadow-[0_16px_35px_rgba(15,118,110,0.18)]">
                                    {`${cleaner.first_name[0] ?? ""}${cleaner.last_name[0] ?? ""}`}
                                  </div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center justify-between gap-3">
                                      <h3 className="text-xl font-semibold text-slate-950">
                                        {cleaner.first_name} {cleaner.last_name}
                                      </h3>
                                      <span className="rounded-full border border-stone-200 bg-white px-3 py-1 text-sm font-semibold text-slate-700">
                                        {formatCurrency(
                                          cleaner.hourly_rate_cents,
                                          cleaner.currency,
                                        )}
                                        /hr
                                      </span>
                                    </div>
                                    <p className="mt-3 text-sm leading-6 text-slate-600">
                                      {cleaner.bio?.trim() ||
                                        "Verified cleaner ready for direct booking."}
                                    </p>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </section>

                      <section className={panelClasses}>
                        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                          Step 2
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          Pick a date and time
                        </h2>
                        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                          Select a day with open slots, then choose the start
                          and end time for the visit.
                        </p>

                        {availabilityLoading ? (
                          <div className="mt-8 rounded-[28px] border border-dashed border-stone-200 bg-stone-50 p-5 text-sm text-slate-500">
                            Loading open booking slots...
                          </div>
                        ) : null}

                        {availabilityError ? (
                          <div className="mt-6">
                            <ErrorMessage message={availabilityError} />
                          </div>
                        ) : null}

                        {!availabilityLoading &&
                        !availabilityError &&
                        availabilityDays.length > 0 ? (
                          <>
                            <div className="mt-8 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                              {availabilityDays.map((day) => {
                                const isSelected = day.date === selectedDate;
                                return (
                                  <button
                                    key={day.date}
                                    type="button"
                                    onClick={() => {
                                      setSelectedDate(day.date);
                                      setHasExplicitServiceDate(true);
                                      setHasExplicitAssistantTimeWindow(false);
                                      setSubmitError(null);
                                    }}
                                    disabled={day.slots.length === 0}
                                    className={`rounded-[24px] border px-5 py-4 text-left transition ${
                                      day.slots.length === 0
                                        ? "cursor-not-allowed border-stone-200 bg-stone-100 text-slate-400"
                                        : isSelected
                                          ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_18px_40px_rgba(15,118,110,0.1)]"
                                          : "border-stone-200 bg-white hover:border-teal-300 hover:bg-stone-50"
                                    }`}
                                  >
                                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                                      {day.source === "override"
                                        ? "Special hours"
                                        : "Weekly schedule"}
                                    </p>
                                    <p className="mt-2 text-base font-semibold text-slate-950">
                                      {formatDateLabel(day.date)}
                                    </p>
                                    <p className="mt-2 text-sm text-slate-600">
                                      {day.slots.length > 0
                                        ? `${day.slots.length} open hour${day.slots.length === 1 ? "" : "s"}`
                                        : "No open slots"}
                                    </p>
                                  </button>
                                );
                              })}
                            </div>

                            {selectedDay && selectedDay.slots.length > 0 ? (
                              <div className="mt-8 grid gap-5 md:grid-cols-2">
                                <label className="block">
                                  <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                    Start time
                                  </span>
                                  <select
                                    value={startHour}
                                    onChange={(event) => {
                                      setStartHour(event.target.value);
                                      setHasExplicitAssistantTimeWindow(true);
                                      setSubmitError(null);
                                    }}
                                    className={inputClasses}
                                  >
                                    {startHourOptions.map((hour) => (
                                      <option key={hour} value={hour}>
                                        {formatHour(hour)}
                                      </option>
                                    ))}
                                  </select>
                                </label>

                                <label className="block">
                                  <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                    End time
                                  </span>
                                  <select
                                    value={endHour}
                                    onChange={(event) => {
                                      setEndHour(event.target.value);
                                      setHasExplicitAssistantTimeWindow(true);
                                      setSubmitError(null);
                                    }}
                                    className={inputClasses}
                                  >
                                    {endHourOptions.map((hour) => (
                                      <option key={hour} value={hour}>
                                        {formatHour(hour)}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </div>
                            ) : (
                              <div className="mt-8 rounded-[28px] border border-stone-200 bg-stone-50/70 p-5 text-sm text-slate-600">
                                The selected day does not have any open slots.
                                Choose another date to continue.
                              </div>
                            )}
                          </>
                        ) : null}
                      </section>

                      <section
                        id="booking-address-section"
                        className={panelClasses}
                      >
                        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                          Step 3
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          Choose the service address
                        </h2>
                        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                          Reuse a saved address from your profile or add a new
                          one for this booking. Clara stores the final address
                          with the job so the cleaner gets the exact visit
                          details after payment clears.
                        </p>

                        {savedAddressesError ? (
                          <div className="mt-6">
                            <ErrorMessage message={savedAddressesError} />
                          </div>
                        ) : null}

                        {canUseSavedAddresses ? (
                          savedAddresses.length > 0 ? (
                            <div className="mt-8 space-y-3">
                              {savedAddresses.map((address) => {
                                const checked =
                                  addressMode === "saved" &&
                                  address.assignment_id ===
                                    selectedSavedAddressId;
                                return (
                                  <label
                                    key={address.assignment_id}
                                    className={`flex cursor-pointer gap-4 rounded-[24px] border px-5 py-5 transition ${
                                      checked
                                        ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_18px_40px_rgba(15,118,110,0.1)]"
                                        : "border-stone-200 bg-stone-50/70 hover:border-teal-300 hover:bg-white"
                                    }`}
                                  >
                                    <input
                                      type="radio"
                                      name="service-address"
                                      checked={checked}
                                      onChange={() => {
                                        setAddressMode("saved");
                                        setSelectedSavedAddressId(
                                          address.assignment_id,
                                        );
                                        setServiceAddressConfirmed(false);
                                        setSubmitError(null);
                                      }}
                                      className="mt-1 h-4 w-4 border-stone-300 text-teal-700 focus:ring-teal-600"
                                    />
                                    <div className="min-w-0 flex-1">
                                      <div className="flex flex-wrap items-center gap-3">
                                        <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">
                                          {formatSavedAddressLabel(
                                            address.label,
                                          )}
                                        </span>
                                        {address.is_default ? (
                                          <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-amber-800">
                                            Default
                                          </span>
                                        ) : null}
                                      </div>
                                      <p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-700">
                                        {formatSavedAddressLines(address)}
                                      </p>
                                      {address.address_instructions ? (
                                        <p className="mt-3 text-sm leading-6 text-slate-500">
                                          {address.address_instructions}
                                        </p>
                                      ) : null}
                                    </div>
                                  </label>
                                );
                              })}

                              <label
                                className={`flex cursor-pointer gap-4 rounded-[24px] border px-5 py-5 transition ${
                                  addressMode === "new"
                                    ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_18px_40px_rgba(15,118,110,0.1)]"
                                    : "border-stone-200 bg-stone-50/70 hover:border-teal-300 hover:bg-white"
                                }`}
                              >
                                <input
                                  type="radio"
                                  name="service-address"
                                  checked={addressMode === "new"}
                                  onChange={() => {
                                    setAddressMode("new");
                                    setSelectedSavedAddressId(null);
                                    setServiceAddressConfirmed(false);
                                    setSubmitError(null);
                                  }}
                                  className="mt-1 h-4 w-4 border-stone-300 text-teal-700 focus:ring-teal-600"
                                />
                                <div>
                                  <p className="text-sm font-semibold text-slate-950">
                                    Add a new address
                                  </p>
                                  <p className="mt-2 text-sm leading-6 text-slate-600">
                                    Use a one-off service address without
                                    changing your saved addresses first.
                                  </p>
                                </div>
                              </label>
                            </div>
                          ) : (
                            <div className="mt-8 rounded-[24px] border border-dashed border-stone-200 bg-stone-50 px-4 py-5 text-sm text-slate-500">
                              No saved addresses yet. Add one below for this
                              booking.
                            </div>
                          )
                        ) : null}

                        {isUsingManualAddress ? (
                          <div className="mt-8 border-t border-stone-200 pt-8">
                            <div className="space-y-3">
                              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                New address
                              </p>
                              <p className="text-sm leading-6 text-slate-600">
                                Enter the service address for this booking.
                              </p>
                            </div>

                            <div className="mt-6 grid gap-5 sm:grid-cols-2">
                              <label className="block sm:col-span-2">
                                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                  Address line 1
                                </span>
                                <input
                                  type="text"
                                  value={formState.addressLine1}
                                  onChange={handleInputChange("addressLine1")}
                                  className={inputClasses}
                                />
                              </label>

                              <label className="block sm:col-span-2">
                                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                  Address line 2
                                </span>
                                <input
                                  type="text"
                                  value={formState.addressLine2}
                                  onChange={handleInputChange("addressLine2")}
                                  className={inputClasses}
                                />
                              </label>

                              <label className="block">
                                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                  City
                                </span>
                                <input
                                  type="text"
                                  value={formState.city}
                                  onChange={handleInputChange("city")}
                                  className={inputClasses}
                                />
                              </label>

                              <label className="block">
                                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                  State
                                </span>
                                <input
                                  type="text"
                                  value={formState.state}
                                  onChange={handleInputChange("state")}
                                  className={inputClasses}
                                />
                              </label>

                              <label className="block">
                                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                  Postal code
                                </span>
                                <input
                                  type="text"
                                  value={formState.postalCode}
                                  onChange={handleInputChange("postalCode")}
                                  className={inputClasses}
                                />
                              </label>

                              <label className="block">
                                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                  Country
                                </span>
                                <input
                                  type="text"
                                  value="United States"
                                  readOnly={true}
                                  className={`${inputClasses} cursor-not-allowed text-slate-500`}
                                />
                              </label>

                              <label className="block sm:col-span-2">
                                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                                  Entry or parking notes
                                </span>
                                <textarea
                                  value={formState.addressInstructions}
                                  onChange={handleInputChange(
                                    "addressInstructions",
                                  )}
                                  rows={3}
                                  className={inputClasses}
                                />
                              </label>
                            </div>
                          </div>
                        ) : canUseSavedAddresses ? (
                          <div className="mt-8 rounded-[24px] border border-teal-100 bg-teal-50/60 px-5 py-5 text-sm leading-6 text-slate-700">
                            Using the selected saved address for this booking.
                            Switch to{" "}
                            <span className="font-semibold">
                              Add a new address
                            </span>{" "}
                            if you need a one-off location.
                          </div>
                        ) : null}

                        <div className="mt-8 grid gap-5 border-t border-stone-200 pt-8">
                          <label className="block">
                            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                              Booking notes
                            </span>
                            <textarea
                              value={formState.notes}
                              onChange={handleInputChange("notes")}
                              rows={4}
                              className={inputClasses}
                            />
                          </label>
                        </div>
                      </section>

                      <section className={panelClasses}>
                        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                          Step 4
                        </p>
                        <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                          Continue to secure checkout
                        </h2>
                        <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                          Card payments are handled by hosted Stripe Checkout.
                          Clara confirms the booking from the payment webhook,
                          not from the browser redirect.
                        </p>

                        {submitError ? (
                          <div className="mt-6">
                            <ErrorMessage message={submitError} />
                          </div>
                        ) : null}

                        <div className="mt-8 flex flex-wrap items-center gap-3">
                          <button
                            type="submit"
                            disabled={isCheckoutDisabled}
                            className="inline-flex min-w-[16rem] justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                          >
                            {submitting
                              ? "Opening secure checkout..."
                              : "Continue to secure checkout"}
                          </button>
                          <p className="text-sm text-slate-500">
                            Full payment is collected now. Cleaner payout only
                            starts after the job is marked completed.
                          </p>
                        </div>
                      </section>
                    </form>
                  </div>
                )}
              </div>
            ) : null}
          </div>

          <aside className="space-y-6">
            {user ? (
              <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <div className="flex items-start gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-[24px] bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-lg font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)]">
                    {getMonogram(user)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                      Booking account
                    </p>
                    <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {getDisplayName(user) || user.email}
                    </h2>
                    <p className="mt-2 truncate text-sm text-slate-600">
                      {user.email}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-3">
                      <Link
                        href="/profile"
                        className="inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                      >
                        Open profile
                      </Link>
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                Booking summary
              </p>
              <div className="mt-6 space-y-3">
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Cleaner
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    {selectedCleaner
                      ? `${selectedCleaner.first_name} ${selectedCleaner.last_name}`
                      : "Choose a cleaner"}
                  </p>
                </div>
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Visit window
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    {selectedDay && startHour && endHour
                      ? `${formatDateLabel(selectedDay.date)} · ${formatHour(Number(startHour))} to ${formatHour(Number(endHour))}`
                      : "Choose a date and time"}
                  </p>
                </div>
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Service address
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">
                    {selectedAddressSummary ||
                      "Choose a saved address or add a new one"}
                  </p>
                </div>
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Total
                  </p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                    {selectedCleaner && durationHours > 0
                      ? formatCurrency(
                          grossAmountCents,
                          selectedCleaner.currency,
                        )
                      : formatCurrency(0)}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    {selectedCleaner
                      ? `${formatCurrency(selectedCleaner.hourly_rate_cents, selectedCleaner.currency)} per hour`
                      : "Cleaner rate appears here"}
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-[30px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">
                Before checkout
              </p>
              <p className="mt-3 text-lg font-semibold tracking-tight text-slate-950">
                Review the visit window and address carefully.
              </p>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                Clara reserves the selected hours when checkout starts. If the
                session expires, you will need to begin the booking again.
              </p>
            </section>

            <AccountActionCluster
              description={null}
              isReadyOverride={Boolean(user) || isReady}
              logoutRedirectHref="/"
              showProfileLink={false}
              title="Actions"
              userTypeOverride={user?.user_type ?? null}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
