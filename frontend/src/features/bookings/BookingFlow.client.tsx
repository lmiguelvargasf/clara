"use client";

import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ChangeEvent, FormEvent } from "react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import BookingDetailsSidebar from "@/features/bookings/BookingDetailsSidebar";
import type {
  BookingAssistantChatMessage,
  BookingAssistantDraft,
  BookingAssistantPhotoState,
  BookingAssistantRecommendation,
  BookingAssistantSavedAddressOption,
  BookingRecommendationLabel,
} from "@/features/bookings/bookingAssistantTypes";
import { useBookingAssistantLive } from "@/features/bookings/useBookingAssistantLive";
import ThemeToggle from "@/features/onboarding/ThemeToggle";
import VoiceOrb from "@/features/onboarding/VoiceOrb";
import {
  formatSavedAddressLabel,
  formatSavedAddressLines,
  sortSavedAddresses,
} from "@/lib/addresses";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, scaleIn, staggerContainer } from "@/lib/motionVariants";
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

const inputClasses =
  "mt-2 block w-full rounded-xl border border-border bg-surface-alt/80 px-4 py-3 text-base text-foreground outline-none transition focus:border-teal/60 focus:ring-2 focus:ring-teal/50 sm:text-sm";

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

const imageAcceptAttribute =
  ".jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif";

function buildPhotoContextSummary(
  estimate: BookingAssistantPhotoState["estimate"],
): string | null {
  if (!estimate) return null;
  const cleaningAreas = estimate.analyses.map(
    (a) => `${a.room_size} ${a.room_type}`,
  );
  const obstacles = Array.from(
    new Set(estimate.analyses.flatMap((a) => a.identified_obstacles)),
  );
  const parts = [
    `${cleaningAreas.length} cleaning ${cleaningAreas.length === 1 ? "area" : "areas"}`,
    `visible spaces: ${cleaningAreas.join(", ")}`,
    `estimated booking time ${estimate.estimation.estimated_time_minutes} minutes`,
  ];
  if (obstacles.length > 0)
    parts.push(`visible obstacles: ${obstacles.join(", ")}`);
  if (estimate.estimation.special_equipment_needed.length > 0)
    parts.push(
      `suggested equipment: ${estimate.estimation.special_equipment_needed.join(", ")}`,
    );
  return parts.join(", ");
}

function buildPhotoEstimateNotes(
  estimate: NonNullable<BookingAssistantPhotoState["estimate"]>,
): string {
  const areas = estimate.analyses.map((a) => `${a.room_size} ${a.room_type}`);
  const obstacles = Array.from(
    new Set(estimate.analyses.flatMap((a) => a.identified_obstacles)),
  );
  const parts = [
    `Photo analysis suggests ${areas.length} cleaning ${areas.length === 1 ? "area" : "areas"}: ${areas.join(", ")}.`,
    `Estimated time: ${estimate.estimation.estimated_time_minutes} minutes.`,
  ];
  if (obstacles.length > 0) parts.push(`Obstacles: ${obstacles.join(", ")}.`);
  if (estimate.estimation.special_equipment_needed.length > 0)
    parts.push(
      `Equipment: ${estimate.estimation.special_equipment_needed.join(", ")}.`,
    );
  return parts.join(" ");
}

function buildRecommendationNotes(
  existingNotes: string,
  recommendation: BookingAssistantRecommendation,
  contextSummary: string,
): string {
  const trimmed = existingNotes.trim();
  if (trimmed) return trimmed;
  const ctx = contextSummary.trim();
  if (ctx) return ctx;
  return recommendation.rationale;
}

function formatLocalDate(value: Date): string {
  const y = value.getFullYear();
  const m = String(value.getMonth() + 1).padStart(2, "0");
  const d = String(value.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function buildBookingDateRange(): { endDate: string; startDate: string } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(start.getDate() + 13);
  return { endDate: formatLocalDate(end), startDate: formatLocalDate(start) };
}

function getFirstDateWithSlots(days: RestAvailabilityDisplayDay[]): string {
  return days.find((d) => d.slots.length > 0)?.date ?? days[0]?.date ?? "";
}

function getContiguousEndHours(hours: number[], sh: number): number[] {
  const set = new Set(hours);
  if (!set.has(sh)) return [];
  const result: number[] = [];
  let cur = sh;
  while (set.has(cur)) {
    result.push(cur + 1);
    cur += 1;
  }
  return result;
}

function getSelectedDay(
  days: RestAvailabilityDisplayDay[],
  date: string,
): RestAvailabilityDisplayDay | null {
  return days.find((d) => d.date === date) ?? null;
}

function buildAssistantSavedAddressOptions(
  addrs: RestSavedAddress[],
): BookingAssistantSavedAddressOption[] {
  return addrs.map((a) => ({
    assignment_id: a.assignment_id,
    label: formatSavedAddressLabel(a.label),
    summary: formatSavedAddressLines(a),
    is_default: a.is_default,
    address_instructions: a.address_instructions,
  }));
}

export default function BookingFlow() {
  const router = useRouter();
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
  const [previewUrls, setPreviewUrls] = useState<
    ReadonlyArray<{ name: string; url: string }>
  >([]);
  const photoRequestIdRef = useRef(0);
  const generatedPhotoNotesRef = useRef<string | null>(null);
  const pendingSlotSelectionRef = useRef<PendingSlotSelection | null>(null);
  const listBottomRef = useRef<HTMLDivElement | null>(null);
  const photoFileInputRef = useRef<HTMLInputElement | null>(null);
  const photoInputId = useId();

  const rememberPendingSlotSelection = useCallback(
    (next: PendingSlotSelection) => {
      if (!next.cleanerId || !next.serviceDate || !next.startHour) {
        pendingSlotSelectionRef.current = null;
        return;
      }
      pendingSlotSelectionRef.current = next;
    },
    [],
  );

  /* ── Data loading ── */

  useEffect(() => {
    if (!isReady) return;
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
      .then(([currentUser, bookableCleaners, savedResult]) => {
        if (!active) return;
        if (
          currentUser.user_type === "customer" &&
          !savedResult.errorMessage &&
          savedResult.addresses.length === 0
        ) {
          router.replace("/onboarding/customer");
          return;
        }
        setUser(currentUser);
        setCleaners(bookableCleaners);
        const sorted = sortSavedAddresses(savedResult.addresses);
        setSavedAddresses(sorted);
        setSavedAddressesError(savedResult.errorMessage);
        setAddressMode(sorted.length > 0 ? "saved" : "new");
        setSelectedSavedAddressId(sorted[0]?.assignment_id ?? null);
        setSelectedCleanerId((cur) => {
          if (cur && bookableCleaners.some((c) => c.cleaner_id === cur))
            return cur;
          return bookableCleaners[0]?.cleaner_id ?? null;
        });
      })
      .catch((error: unknown) => {
        if (!active) return;
        setPageError(
          error instanceof Error
            ? error.message
            : "Unable to load the booking flow.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [canUseSavedAddresses, isReady, router, userId]);

  /* ── Availability ── */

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
      .then((r) => {
        if (!active) return;
        setAvailabilityDays(r.schedule);
        setSelectedDate((cur) =>
          cur && r.schedule.some((d) => d.date === cur)
            ? cur
            : getFirstDateWithSlots(r.schedule),
        );
      })
      .catch((error: unknown) => {
        if (!active) return;
        setAvailabilityError(
          error instanceof Error
            ? error.message
            : "Unable to load cleaner availability.",
        );
      })
      .finally(() => {
        if (active) setAvailabilityLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedCleanerId]);

  useEffect(() => {
    const day = getSelectedDay(availabilityDays, selectedDate);
    if (!day || day.slots.length === 0) {
      const pending = pendingSlotSelectionRef.current;
      if (
        pending &&
        pending.cleanerId === selectedCleanerId &&
        pending.serviceDate === selectedDate
      )
        return;
      setStartHour("");
      setEndHour("");
      return;
    }
    const hours = day.slots.map((s) => s.hour);
    setStartHour((cur) => {
      const pending = pendingSlotSelectionRef.current;
      if (
        pending &&
        pending.cleanerId === selectedCleanerId &&
        pending.serviceDate === selectedDate &&
        hours.includes(Number(pending.startHour))
      )
        return pending.startHour;
      if (hours.includes(Number(cur))) return cur;
      return String(hours[0] ?? "");
    });
  }, [availabilityDays, selectedCleanerId, selectedDate]);

  useEffect(() => {
    const day = getSelectedDay(availabilityDays, selectedDate);
    if (!day || !startHour) {
      const pending = pendingSlotSelectionRef.current;
      if (
        pending &&
        pending.cleanerId === selectedCleanerId &&
        pending.serviceDate === selectedDate
      )
        return;
      setEndHour("");
      return;
    }
    const opts = getContiguousEndHours(
      day.slots.map((s) => s.hour),
      Number(startHour),
    );
    setEndHour((cur) => {
      const pending = pendingSlotSelectionRef.current;
      if (
        pending &&
        pending.cleanerId === selectedCleanerId &&
        pending.serviceDate === selectedDate &&
        pending.endHour &&
        opts.includes(Number(pending.endHour))
      )
        return pending.endHour;
      if (opts.includes(Number(cur))) return cur;
      return String(opts[0] ?? "");
    });
    const pending = pendingSlotSelectionRef.current;
    if (
      pending &&
      pending.cleanerId === selectedCleanerId &&
      pending.serviceDate === selectedDate
    )
      pendingSlotSelectionRef.current = null;
  }, [availabilityDays, selectedCleanerId, selectedDate, startHour]);

  /* ── Derived state ── */

  const selectedSavedAddress =
    addressMode === "saved"
      ? (savedAddresses.find(
          (a) => a.assignment_id === selectedSavedAddressId,
        ) ?? null)
      : null;
  const assistantSavedAddressOptions = useMemo(
    () => buildAssistantSavedAddressOptions(savedAddresses),
    [savedAddresses],
  );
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

  /* ── Draft patch handling ── */

  const mergeAssistantDraftState = useCallback(
    (patch: BookingAssistantDraft) => {
      setAssistantDraftState((cur) => ({
        preferredCleanerName:
          patch.preferred_cleaner_name !== undefined
            ? (patch.preferred_cleaner_name ?? "")
            : cur.preferredCleanerName,
        budgetCapCents:
          patch.budget_cap_cents !== undefined
            ? patch.budget_cap_cents
            : cur.budgetCapCents,
        timeCapHours:
          patch.time_cap_hours !== undefined
            ? patch.time_cap_hours
            : cur.timeCapHours,
        contextSummary:
          patch.context_summary !== undefined
            ? (patch.context_summary ?? "")
            : cur.contextSummary,
        identifiedObstacles:
          patch.identified_obstacles !== undefined
            ? patch.identified_obstacles
            : cur.identifiedObstacles,
        specialEquipmentNeeded:
          patch.special_equipment_needed !== undefined
            ? patch.special_equipment_needed
            : cur.specialEquipmentNeeded,
        estimatedTimeMinutes:
          patch.estimated_time_minutes !== undefined
            ? patch.estimated_time_minutes
            : cur.estimatedTimeMinutes,
        estimatedTimeConfirmed:
          patch.estimated_time_confirmed !== undefined
            ? patch.estimated_time_confirmed
            : cur.estimatedTimeConfirmed,
        selectedRecommendationLabel:
          patch.selected_recommendation_label !== undefined
            ? (patch.selected_recommendation_label ?? null)
            : cur.selectedRecommendationLabel,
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
      if (patch.selected_cleaner_id !== undefined)
        setSelectedCleanerId(patch.selected_cleaner_id ?? null);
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
        const next = patch.selected_saved_address_id;
        if (next === null) {
          setSelectedSavedAddressId(null);
          setServiceAddressConfirmed(false);
        } else if (savedAddresses.some((a) => a.assignment_id === next)) {
          setAddressMode("saved");
          setSelectedSavedAddressId(next);
          setServiceAddressConfirmed(false);
        }
      }
      if (patch.service_address_confirmed !== undefined)
        setServiceAddressConfirmed(patch.service_address_confirmed);
      if (patch.notes !== undefined) {
        generatedPhotoNotesRef.current = null;
        setFormState((cur) => ({ ...cur, notes: patch.notes ?? "" }));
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

  /* ── Checkout ── */

  const getAddressPayload = useCallback(() => {
    if (addressMode === "saved" && selectedSavedAddressId !== null) {
      const sa = savedAddresses.find(
        (a) => a.assignment_id === selectedSavedAddressId,
      );
      if (sa)
        return {
          addressLine1: sa.address_line1,
          ...(sa.address_line2 ? { addressLine2: sa.address_line2 } : {}),
          city: sa.city,
          state: sa.state ?? "",
          postalCode: sa.postal_code ?? "",
          countryCode: sa.country_code,
          ...(sa.formatted ? { formatted: sa.formatted } : {}),
          ...(sa.address_instructions
            ? { addressInstructions: sa.address_instructions }
            : {}),
        };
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
        ? { addressInstructions: formState.addressInstructions.trim() }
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
      const resolvedStart =
        draftOverride?.start_hour ??
        (draftOverride
          ? hasExplicitAssistantTimeWindow && startHour
            ? Number(startHour)
            : null
          : startHour
            ? Number(startHour)
            : null);
      const resolvedEnd =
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
        resolvedStart == null ||
        resolvedEnd == null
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
          startHour: resolvedStart,
          endHour: resolvedEnd,
          ...getAddressPayload(),
          ...(resolvedNotes ? { notes: resolvedNotes } : {}),
          photos: photoFiles,
        });
        if (!result.checkout_url)
          throw new Error("Stripe Checkout URL was missing.");
        redirectToUrl(result.checkout_url);
      } catch (error: unknown) {
        const msg =
          error instanceof Error ? error.message : "Unable to start checkout.";
        setSubmitError(msg);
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

  /* ── WebSocket ── */

  const {
    messages: assistantMessages,
    status: assistantStatus,
    errorMessage: assistantErrorMessage,
    isConnected: isAssistantConnected,
    isVoiceActive: isAssistantVoiceActive,
    isAssistantSpeaking,
    microphoneSupported,
    recommendations,
    sendSilentText,
    sendDraftPatch,
    toggleVoice: toggleAssistantVoice,
    clearError: clearAssistantError,
  } = useBookingAssistantLive({
    onDraftPatch: applyAssistantDraftPatch,
    onCheckoutRequested: startCheckout,
  });

  /* ── Event handlers ── */

  const handleAssistantSavedAddressSelected = useCallback(
    (assignmentId: number) => {
      const addr = savedAddresses.find((a) => a.assignment_id === assignmentId);
      if (!addr) return;
      setAddressMode("saved");
      setSelectedSavedAddressId(assignmentId);
      setServiceAddressConfirmed(false);
      setSubmitError(null);
      sendSilentText(
        `The customer selected the ${formatSavedAddressLabel(addr.label)} saved address. Confirm that this is the correct service address before checkout.`,
      );
    },
    [savedAddresses, sendSilentText],
  );

  const handlePhotoSelected = useCallback(
    async (files: File[]) => {
      photoRequestIdRef.current += 1;
      const reqId = photoRequestIdRef.current;
      const prevNotes = generatedPhotoNotesRef.current;
      const shouldReplace =
        !formState.notes.trim() || formState.notes === prevNotes;
      setPhotoFiles(files);
      if (photoFileInputRef.current) {
        photoFileInputRef.current.value = "";
      }

      if (files.length === 0) {
        setPhotoState({
          estimate: null,
          errorMessage: null,
          isAnalyzing: false,
        });
        if (shouldReplace) setFormState((c) => ({ ...c, notes: "" }));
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
          ...(shouldReplace ? { notes: null } : {}),
        });
        return;
      }
      setPhotoState({ estimate: null, errorMessage: null, isAnalyzing: true });
      try {
        const result = await restEstimateCleaning({ images: files });
        if (photoRequestIdRef.current !== reqId) return;
        const obstacles = Array.from(
          new Set(
            result.estimate.analyses.flatMap((a) => a.identified_obstacles),
          ),
        );
        const genNotes = buildPhotoEstimateNotes(result.estimate);
        const photoCtx = buildPhotoContextSummary(result.estimate);
        const combined = [assistantDraftState.contextSummary.trim(), photoCtx]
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
          identified_obstacles: obstacles,
          special_equipment_needed:
            result.estimate.estimation.special_equipment_needed,
        });
        if (shouldReplace) {
          setFormState((c) => ({ ...c, notes: genNotes }));
          generatedPhotoNotesRef.current = genNotes;
        }
        sendDraftPatch({
          estimated_time_minutes:
            result.estimate.estimation.estimated_time_minutes,
          estimated_time_confirmed: false,
          identified_obstacles: obstacles,
          special_equipment_needed:
            result.estimate.estimation.special_equipment_needed,
          context_summary: combined || null,
          ...(shouldReplace ? { notes: genNotes } : {}),
        });
        sendSilentText(
          `${files.length === 1 ? "A private room photo was analyzed." : `${files.length} private room photos were analyzed.`} Tell the customer what service this seems to be and ask whether they accept the estimated time of ${result.estimate.estimation.estimated_time_minutes} minutes or want to modify it. Do not assume a one-hour cleaning. If they accept, set estimated_time_confirmed to true. If they want a different duration, update estimated_time_minutes, set estimated_time_confirmed to true, update the booking notes with concise service notes from the photo findings, and then recommend up to three matches if the draft is ready.`,
        );
      } catch (error: unknown) {
        if (photoRequestIdRef.current !== reqId) return;
        setPhotoState({
          estimate: null,
          errorMessage:
            error instanceof Error
              ? error.message
              : "Unable to analyze the room photo.",
          isAnalyzing: false,
        });
        if (shouldReplace) setFormState((c) => ({ ...c, notes: "" }));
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
          ...(shouldReplace ? { notes: null } : {}),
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
    (rec: BookingAssistantRecommendation) => {
      rememberPendingSlotSelection({
        cleanerId: rec.cleaner_id,
        serviceDate: rec.service_date,
        startHour: String(rec.start_hour),
        endHour: String(rec.end_hour),
      });
      setSelectedCleanerId(rec.cleaner_id);
      setHasExplicitServiceDate(true);
      setSelectedDate(rec.service_date);
      setStartHour(String(rec.start_hour));
      setEndHour(String(rec.end_hour));
      setHasExplicitAssistantTimeWindow(true);
      setFormState((c) => ({
        ...c,
        notes: buildRecommendationNotes(
          c.notes,
          rec,
          assistantDraftState.contextSummary,
        ),
      }));
      setAssistantDraftState((c) => ({
        ...c,
        selectedRecommendationLabel: rec.label,
      }));
      setSubmitError(null);
    },
    [assistantDraftState.contextSummary, rememberPendingSlotSelection],
  );

  /* ── Sync draft to server ── */

  const assistantDraftServiceDate = hasExplicitServiceDate
    ? selectedDate || null
    : null;
  const assistantDraftStartHour =
    hasExplicitAssistantTimeWindow && startHour ? Number(startHour) : null;
  const assistantDraftEndHour =
    hasExplicitAssistantTimeWindow && endHour ? Number(endHour) : null;

  useEffect(() => {
    const photoCtx = buildPhotoContextSummary(photoState.estimate);
    const combined = [assistantDraftState.contextSummary.trim(), photoCtx]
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
      context_summary: combined || null,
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

  /* ── Photo preview ── */

  useEffect(() => {
    if (photoFiles.length === 0) {
      setPreviewUrls([]);
      return;
    }
    const urls = photoFiles.map((f) => ({
      name: f.name,
      url: URL.createObjectURL(f),
    }));
    setPreviewUrls(urls);
    return () => {
      for (const u of urls) URL.revokeObjectURL(u.url);
    };
  }, [photoFiles]);

  /* ── Chat scroll ── */

  useEffect(() => {
    if (assistantMessages.length === 0) return;
    listBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [assistantMessages.length]);

  /* ── Manual form handlers ── */

  const handleInputChange =
    (field: keyof BookingFormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFormState((c) => ({ ...c, [field]: event.target.value }));
      if (field === "notes") generatedPhotoNotesRef.current = null;
      else setServiceAddressConfirmed(false);
      setSubmitError(null);
    };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    try {
      await startCheckout();
    } catch {}
  };

  /* ── Computed for rendering ── */

  const selectedCleaner =
    cleaners.find((c) => c.cleaner_id === selectedCleanerId) ?? null;
  const selectedDay = getSelectedDay(availabilityDays, selectedDate);
  const startHourOptions = selectedDay?.slots.map((s) => s.hour) ?? [];
  const endHourOptions =
    selectedDay && startHour
      ? getContiguousEndHours(
          selectedDay.slots.map((s) => s.hour),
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
  const isConversationActive = isAssistantVoiceActive || isAssistantSpeaking;
  const hasMessages = assistantMessages.length > 0;
  const hasPhotoEstimate = photoState.estimate !== null;
  const hasStartedRef = useRef(false);

  const handleVoiceToggle = useCallback(() => {
    if (!hasStartedRef.current && !isConversationActive) {
      hasStartedRef.current = true;
      sendSilentText(
        "The customer just opened the booking flow and tapped the voice button. Greet them warmly, introduce yourself as Clara, and ask them to upload photos of the areas they need cleaned so you can give an accurate estimate. Keep it brief and friendly.",
      );
    }
    toggleAssistantVoice();
  }, [isConversationActive, sendSilentText, toggleAssistantVoice]);

  const handleCheckoutFromSidebar = () => {
    startCheckout().catch(() => {});
  };

  /* ── Loading / error / guard states ── */

  if (!isReady || loading) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[image:var(--hero-gradient)] text-sm text-muted">
        Loading your booking profile...
      </div>
    );
  }

  if (pageError) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[image:var(--hero-gradient)] px-4">
        <ErrorMessage message={pageError} />
        <Link
          href="/bookings"
          className="text-sm font-medium text-teal underline underline-offset-2 dark:text-teal-bright"
        >
          Back to bookings
        </Link>
      </div>
    );
  }

  if (!userId || userType !== "customer" || !user || cleaners.length === 0) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-[image:var(--hero-gradient)] px-4 text-center">
        <p className="text-lg font-semibold text-foreground">
          {!userId
            ? "Sign in to start booking"
            : userType !== "customer"
              ? "Booking is only available to customers"
              : "No cleaners are ready for booking yet"}
        </p>
        <Link
          href={!userId ? "/login" : "/bookings"}
          className="text-sm font-medium text-teal underline underline-offset-2 dark:text-teal-bright"
        >
          {!userId ? "Go to login" : "Back to bookings"}
        </Link>
      </div>
    );
  }

  /* ── Render ── */

  return (
    <div className="relative flex min-h-dvh flex-col bg-[image:var(--hero-gradient)] pb-[env(safe-area-inset-bottom)] text-foreground">
      {/* Top bar */}
      <div className="relative z-10 flex items-center justify-between px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-6 sm:pt-6">
        <Link href="/bookings" className="flex items-center gap-2">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl ring-1 ring-border">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              unoptimized
              className="h-full w-full object-contain"
            />
          </div>
          <span className="text-lg font-semibold leading-none tracking-tight text-foreground">
            Clara
          </span>
        </Link>
        <ThemeToggle />
      </div>

      {/* Ambient orbs -- reduced on mobile for perf */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute left-1/2 top-1/3 h-[300px] w-[300px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-glow/20 blur-[100px] sm:h-[500px] sm:w-[500px] sm:blur-[120px]" />
        <div className="absolute right-[15%] top-[20%] hidden rounded-full bg-teal/10 blur-[80px] sm:block sm:h-32 sm:w-32" />
      </div>

      {/* Content */}
      <div className="relative z-10 mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-8 sm:px-6 sm:py-12">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, ease: "easeOut" }}
        >
          <p className="text-xs font-semibold uppercase tracking-wider text-teal dark:text-teal-bright">
            New booking
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">
            Let&apos;s get your place cleaned
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Clara will walk you through every step.
          </p>
        </motion.div>

        <motion.div
          className="mt-6 flex-1 overflow-hidden rounded-2xl border border-border bg-surface/80 shadow-sm backdrop-blur sm:rounded-3xl"
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.1 }}
        >
          {/* Card header */}
          <div className="border-b border-border bg-surface-alt/80 px-5 py-3">
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${assistantStatus === "connecting" ? "animate-pulse bg-amber-400" : isAssistantConnected ? "bg-teal" : "bg-muted"}`}
              />
              <p className="text-sm font-semibold text-foreground">Clara</p>
              {assistantErrorMessage ? (
                <button
                  type="button"
                  onClick={clearAssistantError}
                  className="ml-auto text-xs text-muted hover:text-foreground"
                >
                  Dismiss error
                </button>
              ) : null}
            </div>
            {assistantErrorMessage ? (
              <div className="mt-2">
                <ErrorMessage message={assistantErrorMessage} />
              </div>
            ) : null}
          </div>

          {isAssistantFlowActive ? (
            <>
              {/* Chat area */}
              <div className="flex flex-col">
                {!hasMessages ? (
                  <div className="flex flex-col items-center justify-center px-4 py-10 sm:py-14">
                    <VoiceOrb
                      isActive={isConversationActive}
                      onClick={handleVoiceToggle}
                    />
                    <AnimatePresence mode="wait">
                      {isAssistantVoiceActive ? (
                        <motion.p
                          key="listening"
                          className="mt-6 flex items-center gap-2 text-sm font-medium text-foreground"
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -6 }}
                          transition={{ duration: 0.25 }}
                        >
                          <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" />
                          Listening...
                        </motion.p>
                      ) : (
                        <motion.p
                          key="idle"
                          className="mt-6 text-sm text-muted"
                          initial={{ opacity: 0 }}
                          animate={{ opacity: 1 }}
                          exit={{ opacity: 0 }}
                          transition={{ duration: 0.3 }}
                        >
                          {microphoneSupported
                            ? "Tap the orb to start talking"
                            : "Voice is unavailable in this browser — use the manual form instead"}
                        </motion.p>
                      )}
                    </AnimatePresence>
                  </div>
                ) : (
                  <div className="max-h-[50vh] overflow-y-auto px-4 py-4 sm:max-h-72 sm:px-5">
                    <motion.div
                      className="space-y-3"
                      variants={staggerContainer}
                      initial="hidden"
                      animate="visible"
                    >
                      {assistantMessages.map(
                        (msg: BookingAssistantChatMessage) => {
                          const isAssistant = msg.sender === "assistant";
                          return (
                            <motion.article
                              key={msg.id}
                              variants={fadeUp}
                              transition={{ duration: 0.25, ease: "easeOut" }}
                              className={`flex ${isAssistant ? "justify-start" : "justify-end"}`}
                            >
                              <div
                                className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 ${isAssistant ? "rounded-tl-md border border-border bg-surface-alt text-foreground" : "rounded-tr-md bg-linear-to-r from-teal-light to-teal-bright text-white shadow-sm"}`}
                              >
                                {msg.text}
                              </div>
                            </motion.article>
                          );
                        },
                      )}
                      {assistantStatus === "thinking" ? (
                        <div className="flex justify-start">
                          <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md border border-border bg-surface-alt px-5 py-3">
                            {[0, 1, 2].map((i) => (
                              <span
                                key={i}
                                className="inline-block h-2 w-2 rounded-full bg-teal dark:bg-teal-bright"
                                style={{
                                  animation: `pulse-dot 1.2s ease-in-out ${i * 0.15}s infinite`,
                                }}
                              />
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </motion.div>
                    <div ref={listBottomRef} />
                  </div>
                )}
              </div>

              {/* Photo upload */}
              <div className="border-t border-border p-4 sm:p-5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-teal dark:text-teal-bright">
                    Room photos
                  </p>
                  {photoFiles.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => handlePhotoSelected([])}
                      className="rounded-lg px-2 py-1 text-xs font-medium text-muted transition hover:text-foreground active:bg-surface-alt"
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
                <label
                  htmlFor={photoInputId}
                  className="mt-3 flex min-h-20 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-surface-alt/50 px-4 py-4 text-center transition hover:border-teal/40 hover:bg-surface active:bg-surface-alt sm:min-h-24"
                >
                  <input
                    ref={photoFileInputRef}
                    id={photoInputId}
                    type="file"
                    accept={imageAcceptAttribute}
                    capture="environment"
                    multiple
                    className="sr-only"
                    onChange={(e) =>
                      handlePhotoSelected(Array.from(e.target.files ?? []))
                    }
                  />
                  {previewUrls.length > 0 ? (
                    <div className="grid w-full gap-2 sm:grid-cols-2">
                      {previewUrls.map((p) => (
                        <div
                          key={`${p.name}-${p.url}`}
                          className="overflow-hidden rounded-xl border border-border bg-surface-alt/80"
                        >
                          {/* biome-ignore lint/performance/noImgElement: object URL previews require a standard img tag */}
                          <img
                            src={p.url}
                            alt={`${p.name} preview`}
                            className="h-28 w-full object-cover"
                            onError={(e) => {
                              e.currentTarget.classList.add("hidden");
                            }}
                          />
                          <p className="px-2 py-1.5 text-xs font-medium text-foreground">
                            {p.name}
                          </p>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <>
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth={1.5}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        className="mb-1 h-6 w-6 text-muted"
                      >
                        <path d="M12 16v-8m0 0-3 3m3-3 3 3" />
                        <path d="M20 16.7428a4.5 4.5 0 0 0-2.1818-7.5169A6.002 6.002 0 0 0 6.2236 7.1605 5 5 0 0 0 5.5 17" />
                      </svg>
                      <p className="text-xs font-medium text-foreground">
                        Tap to upload or take a photo
                      </p>
                      <p className="mt-0.5 text-[10px] text-muted">
                        JPG, PNG, HEIC supported
                      </p>
                    </>
                  )}
                </label>
                {photoState.isAnalyzing ? (
                  <p className="mt-2 text-xs text-muted">Analyzing photos...</p>
                ) : null}
                {photoState.errorMessage ? (
                  <div className="mt-2">
                    <ErrorMessage message={photoState.errorMessage} />
                  </div>
                ) : null}
                <AnimatePresence>
                  {photoState.estimate ? (
                    <motion.div
                      className="mt-3 grid gap-2 sm:grid-cols-2"
                      variants={scaleIn}
                      initial="hidden"
                      animate="visible"
                      exit="hidden"
                      transition={{
                        type: "spring",
                        stiffness: 300,
                        damping: 25,
                      }}
                    >
                      <div className="rounded-xl border border-border bg-surface-alt/80 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                          Estimated time
                        </p>
                        <p className="mt-1 text-sm font-semibold text-foreground">
                          {assistantDraftState.estimatedTimeMinutes ??
                            photoState.estimate.estimation
                              .estimated_time_minutes}{" "}
                          min
                        </p>
                      </div>
                      <div className="rounded-xl border border-border bg-surface-alt/80 p-3">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted">
                          Equipment
                        </p>
                        <p className="mt-1 text-xs text-foreground">
                          {photoState.estimate.estimation
                            .special_equipment_needed.length > 0
                            ? photoState.estimate.estimation.special_equipment_needed.join(
                                ", ",
                              )
                            : "None needed"}
                        </p>
                      </div>
                    </motion.div>
                  ) : null}
                </AnimatePresence>
              </div>

              {/* Progressive booking details -- revealed after photo analysis or assistant progress */}
              <AnimatePresence>
                {hasPhotoEstimate || recommendations.length > 0 ? (
                  <motion.div
                    key="booking-details"
                    className="border-t border-border"
                    initial={{ opacity: 0, height: 0 }}
                    animate={{ opacity: 1, height: "auto" }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.4, ease: "easeOut" }}
                  >
                    <BookingDetailsSidebar
                      selectedCleaner={selectedCleaner}
                      selectedDateLabel={
                        selectedDay ? formatDateLabel(selectedDay.date) : null
                      }
                      startHour={startHour}
                      endHour={endHour}
                      durationHours={durationHours}
                      grossAmountCents={grossAmountCents}
                      savedAddresses={assistantSavedAddressOptions}
                      selectedSavedAddressId={
                        addressMode === "saved" ? selectedSavedAddressId : null
                      }
                      serviceAddressConfirmed={serviceAddressConfirmed}
                      hasServiceAddress={
                        (addressMode === "saved" && savedAddressReady) ||
                        (isUsingManualAddress && manualAddressReady)
                      }
                      selectedAddressSummary={selectedAddressSummary}
                      recommendations={recommendations}
                      selectedRecommendationLabel={
                        assistantDraftState.selectedRecommendationLabel
                      }
                      isCheckoutDisabled={isCheckoutDisabled}
                      submitting={submitting}
                      submitError={submitError}
                      onSelectSavedAddress={handleAssistantSavedAddressSelected}
                      onRecommendationSelected={handleRecommendationSelected}
                      onCheckout={handleCheckoutFromSidebar}
                    />
                  </motion.div>
                ) : null}
              </AnimatePresence>
            </>
          ) : (
            /* Manual form */
            <form onSubmit={handleSubmit} className="divide-y divide-border">
              <div className="p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-teal dark:text-teal-bright">
                  Step 1
                </p>
                <h2 className="mt-2 text-lg font-bold tracking-tight text-foreground">
                  Choose your cleaner
                </h2>
                <div className="mt-4 grid gap-3">
                  {cleaners.map((cleaner) => {
                    const isSel = cleaner.cleaner_id === selectedCleanerId;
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
                        className={`rounded-xl border p-4 text-left transition active:scale-[0.98] ${isSel ? "border-teal/60 bg-teal/5 shadow-sm" : "border-border bg-surface-alt/80 hover:border-teal/40"}`}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <p className="text-sm font-semibold text-foreground">
                            {cleaner.first_name} {cleaner.last_name}
                          </p>
                          <span className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-xs font-semibold text-foreground">
                            {formatCurrency(
                              cleaner.hourly_rate_cents,
                              cleaner.currency,
                            )}
                            /hr
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-muted">
                          {cleaner.bio?.trim() ||
                            "Verified cleaner ready for booking."}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-teal dark:text-teal-bright">
                  Step 2
                </p>
                <h2 className="mt-2 text-lg font-bold tracking-tight text-foreground">
                  Pick a date and time
                </h2>
                {availabilityLoading ? (
                  <p className="mt-4 text-sm text-muted">Loading slots...</p>
                ) : null}
                {availabilityError ? (
                  <div className="mt-4">
                    <ErrorMessage message={availabilityError} />
                  </div>
                ) : null}
                {!availabilityLoading &&
                !availabilityError &&
                availabilityDays.length > 0 ? (
                  <>
                    <div className="mt-4 grid gap-2 sm:grid-cols-3">
                      {availabilityDays.map((day) => {
                        const isSel = day.date === selectedDate;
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
                            className={`rounded-lg border px-3 py-2.5 text-left transition active:scale-[0.97] ${day.slots.length === 0 ? "cursor-not-allowed border-border text-muted-foreground" : isSel ? "border-teal/60 bg-teal/5" : "border-border hover:border-teal/40"}`}
                          >
                            <p className="text-xs font-semibold text-foreground">
                              {formatDateLabel(day.date)}
                            </p>
                            <p className="mt-0.5 text-[10px] text-muted">
                              {day.slots.length > 0
                                ? `${day.slots.length} slots`
                                : "None"}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                    {selectedDay && selectedDay.slots.length > 0 ? (
                      <div className="mt-4 grid gap-4 sm:grid-cols-2">
                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                            Start
                          </span>
                          <select
                            value={startHour}
                            onChange={(e) => {
                              setStartHour(e.target.value);
                              setHasExplicitAssistantTimeWindow(true);
                              setSubmitError(null);
                            }}
                            className={inputClasses}
                          >
                            {startHourOptions.map((h) => (
                              <option key={h} value={h}>
                                {formatHour(h)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                            End
                          </span>
                          <select
                            value={endHour}
                            onChange={(e) => {
                              setEndHour(e.target.value);
                              setHasExplicitAssistantTimeWindow(true);
                              setSubmitError(null);
                            }}
                            className={inputClasses}
                          >
                            {endHourOptions.map((h) => (
                              <option key={h} value={h}>
                                {formatHour(h)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </div>
                    ) : null}
                  </>
                ) : null}
              </div>

              <div className="p-5">
                <p className="text-xs font-semibold uppercase tracking-wider text-teal dark:text-teal-bright">
                  Step 3
                </p>
                <h2 className="mt-2 text-lg font-bold tracking-tight text-foreground">
                  Service address
                </h2>
                {savedAddressesError ? (
                  <div className="mt-4">
                    <ErrorMessage message={savedAddressesError} />
                  </div>
                ) : null}
                {canUseSavedAddresses && savedAddresses.length > 0 ? (
                  <div className="mt-4 space-y-2">
                    {savedAddresses.map((addr) => {
                      const checked =
                        addressMode === "saved" &&
                        addr.assignment_id === selectedSavedAddressId;
                      return (
                        <label
                          key={addr.assignment_id}
                          className={`flex cursor-pointer gap-3 rounded-xl border px-4 py-3 transition ${checked ? "border-teal/60 bg-teal/5" : "border-border hover:border-teal/40"}`}
                        >
                          <input
                            type="radio"
                            name="service-address"
                            checked={checked}
                            onChange={() => {
                              setAddressMode("saved");
                              setSelectedSavedAddressId(addr.assignment_id);
                              setServiceAddressConfirmed(false);
                              setSubmitError(null);
                            }}
                            className="mt-0.5 h-4 w-4 border-border text-teal focus:ring-teal/60"
                          />
                          <div className="min-w-0 flex-1">
                            <span className="text-xs font-semibold text-foreground">
                              {formatSavedAddressLabel(addr.label)}
                            </span>
                            <p className="mt-1 whitespace-pre-line text-xs text-muted">
                              {formatSavedAddressLines(addr)}
                            </p>
                            {addr.address_instructions ? (
                              <p className="mt-1 text-xs text-muted">
                                {addr.address_instructions}
                              </p>
                            ) : null}
                          </div>
                        </label>
                      );
                    })}
                    <label
                      className={`flex cursor-pointer gap-3 rounded-xl border px-4 py-3 transition ${addressMode === "new" ? "border-teal/60 bg-teal/5" : "border-border hover:border-teal/40"}`}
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
                        className="mt-0.5 h-4 w-4 border-border text-teal focus:ring-teal/60"
                      />
                      <span className="text-xs font-semibold text-foreground">
                        Add a new address
                      </span>
                    </label>
                  </div>
                ) : null}
                {isUsingManualAddress ? (
                  <div className="mt-4 grid gap-4 sm:grid-cols-2">
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">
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
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">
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
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">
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
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">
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
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">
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
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                        Country
                      </span>
                      <input
                        type="text"
                        value="United States"
                        readOnly
                        className={`${inputClasses} cursor-not-allowed text-muted`}
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                        Entry or parking notes
                      </span>
                      <textarea
                        value={formState.addressInstructions}
                        onChange={handleInputChange("addressInstructions")}
                        rows={2}
                        className={inputClasses}
                      />
                    </label>
                  </div>
                ) : null}
                <label className="mt-4 block">
                  <span className="text-xs font-semibold uppercase tracking-wider text-muted">
                    Booking notes
                  </span>
                  <textarea
                    value={formState.notes}
                    onChange={handleInputChange("notes")}
                    rows={3}
                    className={inputClasses}
                  />
                </label>
              </div>

              <div className="p-5">
                {submitError ? (
                  <div className="mb-4">
                    <ErrorMessage message={submitError} />
                  </div>
                ) : null}
                <button
                  type="submit"
                  disabled={isCheckoutDisabled}
                  className="w-full rounded-full bg-linear-to-r from-teal-light to-teal-bright px-4 py-3 text-sm font-semibold text-white shadow-sm transition hover:brightness-110 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
                >
                  {submitting
                    ? "Opening secure checkout..."
                    : "Continue to secure checkout"}
                </button>
              </div>
            </form>
          )}
        </motion.div>

        {/* Mode toggle link */}
        <div className="mt-4 text-center">
          <button
            type="button"
            onClick={() =>
              setBookingFlowMode(isAssistantFlowActive ? "form" : "assistant")
            }
            className="rounded-lg px-4 py-2 text-sm font-medium text-teal underline decoration-teal/40 underline-offset-2 transition hover:decoration-teal active:bg-surface-alt/50 dark:text-teal-bright dark:decoration-teal-bright/40 dark:hover:decoration-teal-bright"
          >
            {isAssistantFlowActive
              ? "Prefer to book manually?"
              : "Back to assistant"}
          </button>
        </div>
      </div>
    </div>
  );
}
