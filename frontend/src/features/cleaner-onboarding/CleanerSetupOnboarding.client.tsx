"use client";

import confetti from "canvas-confetti";
import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ChangeEvent, FormEvent } from "react";
import { useCallback, useEffect, useRef, useState } from "react";

import { CameraCaptureDialog, ErrorMessage } from "@/components/ui";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import ThemeToggle from "@/features/onboarding/ThemeToggle";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  getPostAuthRedirect,
  hasCompletedCleanerOnboarding,
  hasUnlockedCleanerProfile,
  restCreateConnectOnboardingLink,
  restGetMe,
  restRefreshConnectAccountStatus,
  restUpdateMe,
  restUploadMyProfilePicture,
  type User,
} from "@/lib/restClient";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type FormState = {
  addressLine1: string;
  addressLine2: string;
  bio: string;
  city: string;
  dateOfBirth: string;
  hourlyRateDollars: string;
  postalCode: string;
  state: string;
};

type FormField = keyof FormState;
type FieldErrors = Partial<Record<FormField, string>>;
type StripeRedirectState = "idle" | "redirecting" | "error";

type WizardStep = "photo" | "bio" | "rate" | "stripe";

const WIZARD_STEPS: readonly WizardStep[] = [
  "photo",
  "bio",
  "rate",
  "stripe",
] as const;

const STEP_META: Record<WizardStep, { eyebrow: string; title: string }> = {
  photo: { eyebrow: "Your photo", title: "Show your best smile" },
  bio: { eyebrow: "About you", title: "Tell customers about yourself" },
  rate: { eyebrow: "Pricing", title: "Name your price" },
  stripe: { eyebrow: "Payouts", title: "Get paid" },
};

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MINIMUM_STRIPE_CONNECT_AGE = 13;
const BIO_MAX_LENGTH = 500;
const BIO_MIN_LENGTH = 20;

const FIELD_ORDER: readonly FormField[] = [
  "hourlyRateDollars",
  "dateOfBirth",
  "addressLine1",
  "city",
  "state",
  "postalCode",
] as const;

const FORM_FIELD_IDS: Readonly<Record<FormField, string>> = {
  addressLine1: "cleaner-onboarding-address-line-1",
  addressLine2: "cleaner-onboarding-address-line-2",
  bio: "cleaner-onboarding-bio",
  city: "cleaner-onboarding-city",
  dateOfBirth: "cleaner-onboarding-date-of-birth",
  hourlyRateDollars: "cleaner-onboarding-hourly-rate",
  postalCode: "cleaner-onboarding-postal-code",
  state: "cleaner-onboarding-state",
};

const STRIPE_REQUIRED_FIELDS: readonly FormField[] = [
  "dateOfBirth",
  "addressLine1",
  "city",
  "state",
  "postalCode",
] as const;

// ---------------------------------------------------------------------------
// Animation variants
// ---------------------------------------------------------------------------

const slideVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 80 : -80,
    opacity: 0,
  }),
  center: { x: 0, opacity: 1 },
  exit: (direction: number) => ({
    x: direction < 0 ? 80 : -80,
    opacity: 0,
  }),
};

const fadeUp = {
  hidden: { opacity: 0, y: 16 },
  visible: { opacity: 1, y: 0 },
};

// ---------------------------------------------------------------------------
// Helpers (preserved business logic)
// ---------------------------------------------------------------------------

const initialFormState: FormState = {
  addressLine1: "",
  addressLine2: "",
  bio: "",
  city: "",
  dateOfBirth: "",
  hourlyRateDollars: "",
  postalCode: "",
  state: "",
};

function formatHourlyRateDollars(value: number | null | undefined): string {
  if (!value) {
    return "";
  }
  const dollars = value / 100;
  return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
}

function parseHourlyRateCents(value: string): number {
  const trimmedValue = value.trim();
  if (!trimmedValue) {
    throw new Error("Hourly rate is required.");
  }
  const parsedValue = Number(trimmedValue);
  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    throw new Error("Hourly rate must be a positive amount in USD.");
  }
  return Math.round(parsedValue * 100);
}

function getHourlyRateFieldError(value: string): string | undefined {
  try {
    parseHourlyRateCents(value);
    return undefined;
  } catch (error: unknown) {
    return error instanceof Error ? error.message : "Invalid hourly rate.";
  }
}

function formatDateInputValue(date: Date): string {
  const year = String(date.getFullYear());
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getMaximumStripeEligibleDate(): string {
  const today = new Date();
  const maximumDate = new Date(today);
  maximumDate.setFullYear(
    today.getFullYear() - MINIMUM_STRIPE_CONNECT_AGE,
    today.getMonth(),
    today.getDate(),
  );
  return formatDateInputValue(maximumDate);
}

function isAtLeastYearsOld(
  isoDate: string,
  minimumAge: number,
  today: Date = new Date(),
): boolean {
  const [year, month, day] = isoDate.split("-").map(Number);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return false;
  }
  let age = today.getFullYear() - year;
  if (
    today.getMonth() + 1 < month ||
    (today.getMonth() + 1 === month && today.getDate() < day)
  ) {
    age -= 1;
  }
  return age >= minimumAge;
}

function buildFormState(
  user: User,
  previousFormState: FormState = initialFormState,
): FormState {
  return {
    ...previousFormState,
    hourlyRateDollars: formatHourlyRateDollars(
      user.cleaner_profile?.hourly_rate_cents,
    ),
    bio: previousFormState.bio || user.bio || "",
  };
}

function hasStripePayoutsReady(user: User | null): boolean {
  if (user?.user_type !== "cleaner") {
    return false;
  }
  return Boolean(
    user.cleaner_profile?.stripe_charges_enabled &&
      user.cleaner_profile?.stripe_payouts_enabled,
  );
}

function hasStartedStripeOnboarding(user: User | null): boolean {
  if (user?.user_type !== "cleaner") {
    return false;
  }
  return Boolean(user.cleaner_profile?.stripe_account_id);
}

function getStripeFieldErrors(formState: FormState): FieldErrors {
  const errors: FieldErrors = {};
  const dateOfBirth = formState.dateOfBirth.trim();

  if (!dateOfBirth) {
    errors.dateOfBirth = "Date of birth is required.";
  } else if (!isAtLeastYearsOld(dateOfBirth, MINIMUM_STRIPE_CONNECT_AGE)) {
    errors.dateOfBirth =
      "You must be at least 13 years old to set up Stripe payouts.";
  }

  if (!formState.addressLine1.trim()) {
    errors.addressLine1 = "Address line 1 is required.";
  }
  if (!formState.city.trim()) {
    errors.city = "City is required.";
  }
  if (!formState.state.trim()) {
    errors.state = "State is required.";
  }
  if (!formState.postalCode.trim()) {
    errors.postalCode = "Postal code is required.";
  }
  return errors;
}

function getValidationErrors(
  formState: FormState,
  options: {
    needsInitialStripePrefill: boolean;
    needsStripeSetup: boolean;
  },
): FieldErrors {
  const errors: FieldErrors = {};
  const hourlyRateError = getHourlyRateFieldError(formState.hourlyRateDollars);

  if (hourlyRateError) {
    errors.hourlyRateDollars = hourlyRateError;
  }

  if (options.needsStripeSetup && options.needsInitialStripePrefill) {
    Object.assign(errors, getStripeFieldErrors(formState));
  }

  return errors;
}

function getErrorMessages(
  errors: FieldErrors,
  fields: readonly FormField[],
): string[] {
  return fields.flatMap((field) => (errors[field] ? [errors[field]] : []));
}

function mapBackendMessageToFieldErrors(message: string): FieldErrors {
  switch (message) {
    case "date_of_birth must be a valid ISO date.":
      return { dateOfBirth: "Enter a valid date of birth." };
    case "date_of_birth must not be in the future.":
      return { dateOfBirth: "Date of birth must not be in the future." };
    case "date_of_birth must be at least 13 years in the past.":
      return {
        dateOfBirth:
          "You must be at least 13 years old to set up Stripe payouts.",
      };
    case "address_line1 is required.":
      return { addressLine1: "Address line 1 is required." };
    case "city is required.":
      return { city: "City is required." };
    case "state is required.":
      return { state: "State is required." };
    case "postal_code is required.":
      return { postalCode: "Postal code is required." };
    default:
      return {};
  }
}

function getFieldErrorId(field: FormField): string {
  return `${FORM_FIELD_IDS[field]}-error`;
}

function getSelectClasses(hasError: boolean): string {
  return [
    "mt-2 block w-full appearance-none rounded-xl border px-4 py-3 text-sm text-foreground",
    "shadow-sm outline-none transition",
    "bg-[length:16px_16px] bg-[position:right_12px_center] bg-no-repeat",
    "bg-[image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 20 20'%3E%3Cpath stroke='%2394a3b8' stroke-linecap='round' stroke-linejoin='round' stroke-width='1.5' d='m6 8 4 4 4-4'/%3E%3C/svg%3E\")]",
    "pr-10",
    hasError
      ? "border-rose-400/70 bg-rose-50/70 focus:border-rose-500 focus:bg-surface dark:bg-rose-950/20 dark:border-rose-500/40"
      : "border-border bg-surface-alt/80 focus:border-teal focus:bg-surface",
  ].join(" ");
}

const MONTHS = [
  { value: "01", label: "January" },
  { value: "02", label: "February" },
  { value: "03", label: "March" },
  { value: "04", label: "April" },
  { value: "05", label: "May" },
  { value: "06", label: "June" },
  { value: "07", label: "July" },
  { value: "08", label: "August" },
  { value: "09", label: "September" },
  { value: "10", label: "October" },
  { value: "11", label: "November" },
  { value: "12", label: "December" },
] as const;

function getDaysInMonth(month: string, year: string): number {
  if (!month || !year) return 31;
  return new Date(Number(year), Number(month), 0).getDate();
}

function buildDobIso(month: string, day: string, year: string): string {
  if (!month || !day || !year) return "";
  return `${year}-${month}-${day}`;
}

function getInputClasses(hasError: boolean): string {
  return [
    "mt-2 block w-full rounded-xl border px-4 py-3 text-sm text-foreground",
    "shadow-sm outline-none transition",
    hasError
      ? "border-rose-400/70 bg-rose-50/70 focus:border-rose-500 focus:bg-surface dark:bg-rose-950/20 dark:border-rose-500/40"
      : "border-border bg-surface-alt/80 focus:border-teal focus:bg-surface",
  ].join(" ");
}

function fireCelebration() {
  const defaults = {
    startVelocity: 30,
    spread: 360,
    ticks: 60,
    zIndex: 100,
    disableForReducedMotion: true,
  };

  const shoot = (particleRatio: number, opts: confetti.Options) => {
    void confetti({
      ...defaults,
      particleCount: Math.floor(200 * particleRatio),
      ...opts,
    });
  };

  shoot(0.25, { spread: 26, startVelocity: 55 });
  shoot(0.2, { spread: 60 });
  shoot(0.35, { spread: 100, decay: 0.91, scalar: 0.8 });
  shoot(0.1, { spread: 120, startVelocity: 25, decay: 0.92, scalar: 1.2 });
  shoot(0.1, { spread: 120, startVelocity: 45 });
}

// ---------------------------------------------------------------------------
// ProgressStepper
// ---------------------------------------------------------------------------

function ProgressStepper({
  currentIndex,
  stepCount,
}: {
  currentIndex: number;
  stepCount: number;
}) {
  return (
    <nav
      className="flex items-center justify-center gap-1.5 sm:gap-2"
      aria-label="Setup progress"
    >
      {Array.from({ length: stepCount }, (_, i) => {
        const isCompleted = i < currentIndex;
        const isCurrent = i === currentIndex;
        const stepKey = WIZARD_STEPS[i] ?? `step-${i}`;

        return (
          <div key={stepKey} className="flex items-center gap-1.5 sm:gap-2">
            <div className="relative flex items-center justify-center">
              <motion.div
                className={[
                  "flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-colors sm:h-9 sm:w-9 sm:text-sm",
                  isCompleted
                    ? "bg-teal text-white"
                    : isCurrent
                      ? "border-2 border-teal bg-surface text-teal"
                      : "border border-border bg-surface-alt text-muted",
                ].join(" ")}
                animate={isCurrent ? { scale: [1, 1.08, 1] } : { scale: 1 }}
                transition={
                  isCurrent
                    ? { duration: 2, repeat: Infinity, ease: "easeInOut" }
                    : undefined
                }
                aria-current={isCurrent ? "step" : undefined}
              >
                {isCompleted ? (
                  <motion.svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4 sm:h-5 sm:w-5"
                    initial={{ scale: 0, rotate: -45 }}
                    animate={{ scale: 1, rotate: 0 }}
                    transition={{ type: "spring", stiffness: 300, damping: 20 }}
                  >
                    <path
                      fillRule="evenodd"
                      d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                      clipRule="evenodd"
                    />
                  </motion.svg>
                ) : (
                  i + 1
                )}
              </motion.div>
            </div>
            {i < stepCount - 1 ? (
              <div className="h-0.5 w-6 overflow-hidden rounded-full bg-border/60 sm:w-10 md:w-14">
                <motion.div
                  className="h-full bg-teal"
                  initial={false}
                  animate={{ width: isCompleted ? "100%" : "0%" }}
                  transition={{ duration: 0.4, ease: "easeInOut" }}
                />
              </div>
            ) : null}
          </div>
        );
      })}
    </nav>
  );
}

// ---------------------------------------------------------------------------
// StepShell — shared wrapper per wizard screen
// ---------------------------------------------------------------------------

function StepShell({
  step,
  children,
}: {
  step: WizardStep;
  children: React.ReactNode;
}) {
  const meta = STEP_META[step];
  return (
    <div className="flex flex-1 flex-col">
      <motion.div
        variants={fadeUp}
        initial="hidden"
        animate="visible"
        transition={{ duration: 0.35 }}
        className="mb-6 text-center sm:mb-8"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal">
          {meta.eyebrow}
        </p>
        <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight text-foreground sm:text-4xl md:text-5xl">
          {meta.title}
        </h1>
      </motion.div>
      {children}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function CleanerSetupOnboarding() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fieldRefs = useRef<
    Partial<Record<FormField, HTMLInputElement | HTMLSelectElement | null>>
  >({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const takePhotoFallbackRef = useRef<HTMLInputElement>(null);

  // Core state
  const [user, setUser] = useState<User | null>(null);
  const [formState, setFormState] = useState<FormState>(initialFormState);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [refreshingStripeStatus, setRefreshingStripeStatus] = useState(false);
  const [hasAttemptedStripeStatusRefresh, setHasAttemptedStripeStatusRefresh] =
    useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [stripeRedirectState, setStripeRedirectState] =
    useState<StripeRedirectState>("idle");

  // Wizard state
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [direction, setDirection] = useState(0);
  const currentStep = WIZARD_STEPS[currentStepIndex];

  // DOB select state
  const [dobMonth, setDobMonth] = useState("");
  const [dobDay, setDobDay] = useState("");
  const [dobYear, setDobYear] = useState("");

  const handleDobChange = useCallback(
    (month: string, day: string, year: string) => {
      setDobMonth(month);
      setDobDay(day);
      setDobYear(year);
      const maxDay = getDaysInMonth(month, year);
      const clampedDay =
        day && Number(day) > maxDay ? String(maxDay).padStart(2, "0") : day;
      if (day && Number(day) > maxDay) setDobDay(clampedDay);
      const iso = buildDobIso(month, clampedDay, year);
      setFormState((s) => ({ ...s, dateOfBirth: iso }));
      setFieldErrors((e) => {
        if (!e.dateOfBirth) return e;
        const { dateOfBirth: _, ...rest } = e;
        return rest;
      });
      setErrorMessage(null);
    },
    [],
  );

  // Photo state
  const [showCameraDialog, setShowCameraDialog] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoRefreshKey, setPhotoRefreshKey] = useState(0);
  const [hasUploadedPhoto, setHasUploadedPhoto] = useState(false);

  const profilePicture = useProfilePicture({
    enabled: user !== null,
    refreshKey: photoRefreshKey,
  });

  const hasPhoto = hasUploadedPhoto || profilePicture.imageUrl !== null;

  // -----------------------------------------------------------------------
  // Data loading effects (preserved from original)
  // -----------------------------------------------------------------------

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMessage(null);

    restGetMe()
      .then((response) => {
        if (!active) return;
        setUser(response);
        setFormState(buildFormState(response));
        setFieldErrors({});
        if (response.profile_picture_url) {
          setHasUploadedPhoto(true);
        }
      })
      .catch((error: unknown) => {
        if (!active) return;
        const message =
          error instanceof Error
            ? error.message
            : "Unable to load cleaner onboarding.";
        setErrorMessage(message);
      })
      .finally(() => {
        if (!active) return;
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!user || stripeRedirectState !== "idle") return;
    const redirectPath = getPostAuthRedirect(user);
    if (redirectPath !== "/cleaner/onboarding") {
      router.replace(redirectPath);
    }
  }, [router, stripeRedirectState, user]);

  useEffect(() => {
    if (
      stripeRedirectState !== "idle" ||
      hasAttemptedStripeStatusRefresh ||
      user?.user_type !== "cleaner" ||
      user.cleaner_profile?.stripe_account_id == null ||
      hasCompletedCleanerOnboarding(user)
    ) {
      return;
    }

    let active = true;
    setHasAttemptedStripeStatusRefresh(true);
    setRefreshingStripeStatus(true);

    restRefreshConnectAccountStatus()
      .then((status) => {
        if (!active) return;
        setUser((current) => {
          if (
            current?.user_type !== "cleaner" ||
            current.cleaner_profile == null
          ) {
            return current;
          }
          return {
            ...current,
            cleaner_profile: {
              ...current.cleaner_profile,
              stripe_account_id: status.stripe_account_id,
              stripe_charges_enabled: status.charges_enabled,
              stripe_payouts_enabled: status.payouts_enabled,
            },
          };
        });
      })
      .finally(() => {
        if (!active) return;
        setRefreshingStripeStatus(false);
      });

    return () => {
      active = false;
    };
  }, [hasAttemptedStripeStatusRefresh, stripeRedirectState, user]);

  useEffect(() => {
    if (stripeRedirectState !== "redirecting") return;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [stripeRedirectState]);

  // -----------------------------------------------------------------------
  // Wizard navigation
  // -----------------------------------------------------------------------

  const goToNext = useCallback(() => {
    setDirection(1);
    setCurrentStepIndex((i) => Math.min(i + 1, WIZARD_STEPS.length - 1));
  }, []);

  const goToPrevious = useCallback(() => {
    setDirection(-1);
    setCurrentStepIndex((i) => Math.max(i - 1, 0));
  }, []);

  // -----------------------------------------------------------------------
  // Photo handlers
  // -----------------------------------------------------------------------

  const uploadPhoto = async (file: File) => {
    setPhotoUploading(true);
    setPhotoError(null);

    try {
      const updatedUser = await restUploadMyProfilePicture({ file });
      setUser(updatedUser);
      setPhotoRefreshKey((k) => k + 1);
      setHasUploadedPhoto(true);
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to upload profile photo.";
      setPhotoError(message);
    } finally {
      setPhotoUploading(false);
    }
  };

  const handlePhotoFileChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    await uploadPhoto(file);
  };

  const handleTakePhotoClick = () => {
    setPhotoError(null);
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function"
    ) {
      setShowCameraDialog(true);
      return;
    }
    takePhotoFallbackRef.current?.click();
  };

  const handleCameraCapture = async (file: File) => {
    await uploadPhoto(file);
    setShowCameraDialog(false);
  };

  // -----------------------------------------------------------------------
  // Form handlers (preserved from original)
  // -----------------------------------------------------------------------

  const focusFirstInvalidField = (errors: FieldErrors) => {
    const firstInvalidField = FIELD_ORDER.find((field) => errors[field]);
    if (!firstInvalidField) return;
    const element = fieldRefs.current[firstInvalidField];
    if (!element) return;
    if (typeof element.scrollIntoView === "function") {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    element.focus({ preventScroll: true });
  };

  const setFieldRef =
    (field: FormField) =>
    (element: HTMLInputElement | HTMLSelectElement | null) => {
      fieldRefs.current[field] = element;
    };

  const handleInputChange =
    (field: keyof FormState) => (event: ChangeEvent<HTMLInputElement>) => {
      setFormState((current) => {
        const nextState = { ...current, [field]: event.target.value };
        setFieldErrors((currentErrors) => {
          if (Object.keys(currentErrors).length === 0) return currentErrors;
          return getValidationErrors(nextState, {
            needsInitialStripePrefill:
              !hasStripePayoutsReady(user) && !hasStartedStripeOnboarding(user),
            needsStripeSetup: !hasStripePayoutsReady(user),
          });
        });
        return nextState;
      });
      setErrorMessage(null);
    };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) return;

    const needsStripeSetup = !hasStripePayoutsReady(user);
    const needsInitialStripePrefill = !hasStartedStripeOnboarding(user);

    const validationErrors = getValidationErrors(formState, {
      needsInitialStripePrefill,
      needsStripeSetup,
    });

    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setErrorMessage(null);
      focusFirstInvalidField(validationErrors);
      return;
    }

    setSubmitting(true);
    setFieldErrors({});
    setErrorMessage(null);
    let attemptedStripeRedirect = false;
    try {
      const hourlyRateCents = parseHourlyRateCents(formState.hourlyRateDollars);
      const updatedUser = await restUpdateMe({
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        ...(user.phone_number ? { phoneNumber: user.phone_number } : {}),
        bio: formState.bio.trim() || user.bio || undefined,
        hourlyRateCents,
      });
      if (!hasStripePayoutsReady(updatedUser)) {
        setStripeRedirectState("redirecting");
      } else {
        setStripeRedirectState("idle");
      }
      setUser(updatedUser);
      setFormState((current) => buildFormState(updatedUser, current));

      if (hasCompletedCleanerOnboarding(updatedUser)) {
        fireCelebration();
        setTimeout(() => router.replace("/profile"), 1800);
        return;
      }

      if (!hasStripePayoutsReady(updatedUser)) {
        attemptedStripeRedirect = true;
        fireCelebration();
        const result = await restCreateConnectOnboardingLink({
          returnPath: "/profile",
          ...(needsInitialStripePrefill
            ? {
                dateOfBirth: formState.dateOfBirth.trim(),
                addressLine1: formState.addressLine1.trim(),
                ...(formState.addressLine2.trim()
                  ? { addressLine2: formState.addressLine2.trim() }
                  : {}),
                city: formState.city.trim(),
                state: formState.state.trim(),
                postalCode: formState.postalCode.trim(),
                countryCode: "US",
              }
            : {}),
        });
        redirectToUrl(result.url);
        return;
      }

      router.replace("/profile");
    } catch (error: unknown) {
      setStripeRedirectState((current) =>
        attemptedStripeRedirect || current === "error" ? "error" : "idle",
      );
      const message =
        error instanceof Error
          ? error.message
          : "Unable to continue cleaner onboarding.";
      const backendFieldErrors = mapBackendMessageToFieldErrors(message);
      if (Object.keys(backendFieldErrors).length > 0) {
        setFieldErrors(backendFieldErrors);
        setErrorMessage(null);
        focusFirstInvalidField(backendFieldErrors);
        return;
      }
      setFieldErrors({});
      setErrorMessage(message);
    } finally {
      setSubmitting(false);
    }
  };

  // -----------------------------------------------------------------------
  // Derived state
  // -----------------------------------------------------------------------

  const stripeStatus = searchParams.get("stripe");
  const hasReturnNotice =
    (stripeStatus === "return" || stripeStatus === "refresh") &&
    user?.user_type === "cleaner" &&
    !hasCompletedCleanerOnboarding(user);
  const needsStripeSetup = !hasStripePayoutsReady(user);
  const needsInitialStripePrefill =
    needsStripeSetup && !hasStartedStripeOnboarding(user);
  const shouldStayOnOnboarding =
    user?.user_type === "cleaner" &&
    user.cleaner_profile?.background_check_status === "verified" &&
    !hasUnlockedCleanerProfile(user);
  const showStripeRedirectCard = stripeRedirectState === "redirecting";
  const showOnboardingForm =
    stripeRedirectState !== "redirecting" &&
    user?.user_type === "cleaner" &&
    (shouldStayOnOnboarding || stripeRedirectState === "error");
  const maximumStripeEligibleDate = getMaximumStripeEligibleDate();
  const hourlyRateError = fieldErrors.hourlyRateDollars;
  const stripeFieldErrorMessages = getErrorMessages(
    fieldErrors,
    STRIPE_REQUIRED_FIELDS,
  );

  const bioTooShort =
    formState.bio.trim().length > 0 &&
    formState.bio.trim().length < BIO_MIN_LENGTH;

  // -----------------------------------------------------------------------
  // Render
  // -----------------------------------------------------------------------

  return (
    <div className="relative flex min-h-[100dvh] flex-col overflow-x-hidden text-foreground">
      {/* Background gradient */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[image:var(--hero-gradient)]"
      />

      {/* Top bar */}
      <div className="relative z-10 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2">
          <div className="h-8 w-8 overflow-hidden rounded-xl ring-1 ring-border">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={32}
              height={32}
              className="h-full w-full"
            />
          </div>
          <span className="hidden text-sm font-semibold text-foreground sm:inline">
            Clara
          </span>
        </Link>
        <ThemeToggle />
      </div>

      {/* Main content */}
      <main className="relative z-10 mx-auto flex w-full max-w-2xl flex-1 flex-col px-4 py-6 sm:px-6 sm:py-8">
        {/* Loading */}
        {loading ? (
          <div className="flex flex-1 items-center justify-center">
            <motion.div
              className="h-8 w-8 rounded-full border-2 border-teal border-t-transparent"
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
            />
          </div>
        ) : null}

        {/* Load error */}
        {!loading && errorMessage && !showOnboardingForm ? (
          <section className="rounded-3xl border border-border bg-surface/60 p-5 shadow-sm backdrop-blur-xl sm:p-6">
            <ErrorMessage message={errorMessage} />
          </section>
        ) : null}

        {/* Not a cleaner */}
        {!loading && user?.user_type !== "cleaner" ? (
          <section className="rounded-3xl border border-border bg-surface/60 p-5 shadow-sm backdrop-blur-xl sm:p-6">
            <p className="text-sm font-semibold text-foreground">
              This area is reserved for cleaner onboarding.
            </p>
            <div className="mt-4">
              <Link
                href="/login"
                className="inline-flex rounded-full bg-linear-to-br from-teal-light to-teal-bright px-4 py-2 text-sm font-semibold text-white transition hover:-translate-y-0.5 hover:brightness-105"
              >
                Go to login
              </Link>
            </div>
          </section>
        ) : null}

        {/* Refreshing stripe */}
        {!loading && refreshingStripeStatus ? (
          <div className="flex flex-1 items-center justify-center">
            <div className="text-center">
              <motion.div
                className="mx-auto h-8 w-8 rounded-full border-2 border-teal border-t-transparent"
                animate={{ rotate: 360 }}
                transition={{ duration: 1, repeat: Infinity, ease: "linear" }}
              />
              <p className="mt-4 text-sm text-muted">
                Checking payout status...
              </p>
            </div>
          </div>
        ) : null}

        {/* Stripe return notice */}
        {!loading && hasReturnNotice ? (
          <motion.section
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-4 rounded-2xl border border-amber-300/50 bg-amber-50/80 p-4 dark:border-amber-500/30 dark:bg-amber-950/30"
          >
            <p className="text-sm leading-6 text-foreground">
              Stripe sent you back here. If Clara still shows payouts as
              incomplete, continue Stripe onboarding again and finish any
              remaining steps there.
            </p>
          </motion.section>
        ) : null}

        {/* Stripe redirect celebration */}
        {!loading && showStripeRedirectCard ? (
          <motion.section
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="flex flex-1 items-center justify-center"
          >
            <div className="text-center">
              <motion.div
                className="mx-auto flex h-16 w-16 items-center justify-center rounded-full border border-border bg-surface shadow-lg"
                animate={{ scale: [1, 1.06, 1] }}
                transition={{ duration: 2, repeat: Infinity }}
              >
                <span
                  aria-hidden="true"
                  className="h-7 w-7 animate-spin rounded-full border-2 border-teal border-t-transparent"
                />
              </motion.div>
              <p className="mt-4 text-xs font-semibold uppercase tracking-[0.22em] text-teal">
                Stripe Connect
              </p>
              <h2
                className="mt-2 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl"
                aria-live="polite"
              >
                Redirecting you to Stripe
              </h2>
              <p className="mx-auto mt-3 max-w-md text-sm leading-6 text-muted">
                Clara saved your details and is opening Stripe Connect so you
                can finish payout setup securely.
              </p>
            </div>
          </motion.section>
        ) : null}

        {/* ---- Wizard ---- */}
        {!loading && showOnboardingForm ? (
          <div className="flex flex-1 flex-col">
            {/* Progress stepper */}
            <div className="mb-6 sm:mb-8">
              <ProgressStepper
                currentIndex={currentStepIndex}
                stepCount={WIZARD_STEPS.length}
              />
            </div>

            {/* Step content with animated transitions */}
            <AnimatePresence mode="wait" custom={direction}>
              <motion.div
                key={currentStep}
                custom={direction}
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.3, ease: "easeInOut" }}
                className="flex flex-1 flex-col"
              >
                {/* Step 1: Photo */}
                {currentStep === "photo" ? (
                  <StepShell step="photo">
                    <div className="flex flex-1 flex-col items-center">
                      {/* Photo preview circle */}
                      <div className="relative flex h-48 w-48 items-center justify-center overflow-hidden rounded-full border-2 border-border bg-surface-alt sm:h-56 sm:w-56">
                        {profilePicture.loading || photoUploading ? (
                          <motion.div
                            className="h-8 w-8 rounded-full border-2 border-teal border-t-transparent"
                            animate={{ rotate: 360 }}
                            transition={{
                              duration: 1,
                              repeat: Infinity,
                              ease: "linear",
                            }}
                          />
                        ) : profilePicture.imageUrl ? (
                          <motion.div
                            className="h-full w-full"
                            initial={{ scale: 0.8, opacity: 0 }}
                            animate={{ scale: 1, opacity: 1 }}
                            transition={{
                              type: "spring",
                              stiffness: 200,
                              damping: 20,
                            }}
                          >
                            <Image
                              src={profilePicture.imageUrl}
                              alt="Your profile"
                              width={224}
                              height={224}
                              unoptimized
                              className="h-full w-full object-cover"
                            />
                          </motion.div>
                        ) : (
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 24 24"
                            fill="currentColor"
                            className="h-20 w-20 text-border sm:h-24 sm:w-24"
                            aria-hidden="true"
                          >
                            <path
                              fillRule="evenodd"
                              d="M7.5 6a4.5 4.5 0 1 1 9 0 4.5 4.5 0 0 1-9 0ZM3.751 20.105a8.25 8.25 0 0 1 16.498 0 .75.75 0 0 1-.437.695A18.683 18.683 0 0 1 12 22.5c-2.786 0-5.433-.608-7.812-1.7a.75.75 0 0 1-.437-.695Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        )}

                        {hasPhoto && !photoUploading ? (
                          <motion.div
                            className="absolute right-2 bottom-2 flex h-8 w-8 items-center justify-center rounded-full bg-teal text-white shadow-lg sm:h-9 sm:w-9"
                            initial={{ scale: 0 }}
                            animate={{ scale: 1 }}
                            transition={{
                              type: "spring",
                              stiffness: 300,
                              delay: 0.2,
                            }}
                            role="img"
                            aria-label="Photo uploaded"
                          >
                            <svg
                              xmlns="http://www.w3.org/2000/svg"
                              viewBox="0 0 20 20"
                              fill="currentColor"
                              className="h-4 w-4 sm:h-5 sm:w-5"
                              aria-hidden="true"
                            >
                              <path
                                fillRule="evenodd"
                                d="M16.704 4.153a.75.75 0 0 1 .143 1.052l-8 10.5a.75.75 0 0 1-1.127.075l-4.5-4.5a.75.75 0 0 1 1.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 0 1 1.05-.143Z"
                                clipRule="evenodd"
                              />
                            </svg>
                          </motion.div>
                        ) : null}
                      </div>

                      {/* Action buttons — tight to circle */}
                      <div className="mt-5 flex gap-3">
                        <label className="inline-flex cursor-pointer items-center justify-center rounded-full bg-linear-to-br from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition hover:-translate-y-0.5 hover:brightness-105">
                          {photoUploading
                            ? "Uploading..."
                            : hasPhoto
                              ? "Change photo"
                              : "Upload photo"}
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handlePhotoFileChange}
                            className="sr-only"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={handleTakePhotoClick}
                          disabled={photoUploading}
                          className="inline-flex items-center justify-center rounded-full border border-border bg-surface px-5 py-3 text-sm font-semibold text-foreground transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Take photo
                        </button>
                        <input
                          ref={takePhotoFallbackRef}
                          type="file"
                          accept="image/*"
                          capture="user"
                          onChange={handlePhotoFileChange}
                          className="sr-only"
                          tabIndex={-1}
                          aria-hidden="true"
                        />
                      </div>

                      <p className="mt-3 max-w-xs text-center text-xs leading-5 text-muted">
                        A clear, friendly headshot builds trust with customers.
                      </p>

                      {photoError ? (
                        <div className="mt-3">
                          <ErrorMessage message={photoError} />
                        </div>
                      ) : null}

                      {/* Forward arrow */}
                      <div className="mt-auto flex justify-center pt-8">
                        <button
                          type="button"
                          onClick={goToNext}
                          disabled={!hasPhoto || photoUploading}
                          aria-label="Continue to next step"
                          className="flex h-12 w-12 items-center justify-center rounded-full bg-linear-to-br from-teal-light to-teal-bright text-white shadow-[0_14px_30px_rgba(15,118,110,0.22)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            className="h-5 w-5"
                            aria-hidden="true"
                          >
                            <path
                              fillRule="evenodd"
                              d="M3 10a.75.75 0 0 1 .75-.75h10.638L10.23 5.29a.75.75 0 1 1 1.04-1.08l5.5 5.25a.75.75 0 0 1 0 1.08l-5.5 5.25a.75.75 0 1 1-1.04-1.08l4.158-3.96H3.75A.75.75 0 0 1 3 10Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </button>
                      </div>
                    </div>

                    <CameraCaptureDialog
                      isOpen={showCameraDialog}
                      isBusy={photoUploading}
                      title="Take your profile photo"
                      description="Center your face in the frame and tap capture when ready."
                      onCapture={handleCameraCapture}
                      onCancel={() => setShowCameraDialog(false)}
                    />
                  </StepShell>
                ) : null}

                {/* Step 2: Bio */}
                {currentStep === "bio" ? (
                  <StepShell step="bio">
                    <div className="flex flex-1 flex-col">
                      <div className="mx-auto w-full max-w-lg">
                        <label className="block">
                          <span className="sr-only">Short bio</span>
                          <textarea
                            id={FORM_FIELD_IDS.bio}
                            maxLength={BIO_MAX_LENGTH}
                            rows={6}
                            value={formState.bio}
                            onChange={(e) => {
                              setFormState((s) => ({
                                ...s,
                                bio: e.target.value,
                              }));
                            }}
                            placeholder="I'm a detail-oriented cleaner who loves making spaces sparkle. I specialize in deep cleaning and organizing..."
                            className="block w-full resize-none border-none bg-transparent text-base leading-7 text-foreground outline-none placeholder:text-muted-foreground/60 sm:text-lg sm:leading-8"
                          />
                        </label>
                        <div className="mt-3 h-px bg-border/60" />
                        <div className="mt-2 flex items-center justify-between">
                          {bioTooShort ? (
                            <p className="text-xs text-muted">
                              At least {BIO_MIN_LENGTH} characters
                            </p>
                          ) : (
                            <span />
                          )}
                          <p
                            className={[
                              "text-xs tabular-nums transition-colors",
                              formState.bio.length > BIO_MAX_LENGTH * 0.9
                                ? "text-teal"
                                : "text-muted-foreground",
                            ].join(" ")}
                          >
                            {formState.bio.length}/{BIO_MAX_LENGTH}
                          </p>
                        </div>
                      </div>

                      {/* Navigation arrows */}
                      <div className="mt-auto flex justify-center gap-4 pt-8">
                        <button
                          type="button"
                          onClick={goToPrevious}
                          aria-label="Go back"
                          className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:bg-surface-alt"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            className="h-5 w-5"
                            aria-hidden="true"
                          >
                            <path
                              fillRule="evenodd"
                              d="M17 10a.75.75 0 0 1-.75.75H5.612l4.158 3.96a.75.75 0 1 1-1.04 1.08l-5.5-5.25a.75.75 0 0 1 0-1.08l5.5-5.25a.75.75 0 1 1 1.04 1.08L5.612 9.25H16.25A.75.75 0 0 1 17 10Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </button>
                        <button
                          type="button"
                          onClick={goToNext}
                          disabled={
                            formState.bio.trim().length < BIO_MIN_LENGTH
                          }
                          aria-label="Continue to next step"
                          className="flex h-12 w-12 items-center justify-center rounded-full bg-linear-to-br from-teal-light to-teal-bright text-white shadow-[0_14px_30px_rgba(15,118,110,0.22)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            className="h-5 w-5"
                            aria-hidden="true"
                          >
                            <path
                              fillRule="evenodd"
                              d="M3 10a.75.75 0 0 1 .75-.75h10.638L10.23 5.29a.75.75 0 1 1 1.04-1.08l5.5 5.25a.75.75 0 0 1 0 1.08l-5.5 5.25a.75.75 0 1 1-1.04-1.08l4.158-3.96H3.75A.75.75 0 0 1 3 10Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </StepShell>
                ) : null}

                {/* Step 3: Rate */}
                {currentStep === "rate" ? (
                  <StepShell step="rate">
                    <div className="flex flex-1 flex-col">
                      <div className="mx-auto w-full max-w-lg">
                        <p className="text-center text-sm leading-6 text-muted">
                          Customers only see your profile after this rate is in
                          place.
                        </p>

                        {/* Large centered price display */}
                        <label className="mt-8 flex flex-col items-center">
                          <span className="sr-only">Hourly rate (USD)</span>
                          <div
                            className={[
                              "flex items-baseline justify-center gap-1 transition-colors",
                              hourlyRateError
                                ? "text-rose-600 dark:text-rose-400"
                                : "text-foreground",
                            ].join(" ")}
                          >
                            <span className="text-3xl font-semibold text-muted sm:text-4xl">
                              $
                            </span>
                            <input
                              id={FORM_FIELD_IDS.hourlyRateDollars}
                              ref={setFieldRef("hourlyRateDollars")}
                              type="number"
                              inputMode="decimal"
                              min="1"
                              required
                              step="0.01"
                              placeholder="0"
                              value={formState.hourlyRateDollars}
                              onChange={handleInputChange("hourlyRateDollars")}
                              aria-label="Hourly rate (USD)"
                              aria-invalid={
                                hourlyRateError ? "true" : undefined
                              }
                              aria-describedby={
                                hourlyRateError
                                  ? getFieldErrorId("hourlyRateDollars")
                                  : undefined
                              }
                              className="w-28 appearance-none border-none bg-transparent text-center font-display text-6xl font-semibold tracking-tight text-foreground outline-none placeholder:text-border sm:w-36 sm:text-7xl [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                            />
                            <span className="text-lg font-medium text-muted sm:text-xl">
                              /hr
                            </span>
                          </div>
                          <div className="mt-2 h-0.5 w-24 rounded-full bg-border" />
                        </label>

                        {hourlyRateError ? (
                          <p
                            id={getFieldErrorId("hourlyRateDollars")}
                            role="alert"
                            className="mt-4 text-center text-sm text-rose-600 dark:text-rose-400"
                          >
                            {hourlyRateError}
                          </p>
                        ) : null}
                      </div>

                      {/* Navigation arrows */}
                      <div className="mt-auto flex justify-center gap-4 pt-8">
                        <button
                          type="button"
                          onClick={goToPrevious}
                          aria-label="Go back"
                          className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:bg-surface-alt"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            className="h-5 w-5"
                            aria-hidden="true"
                          >
                            <path
                              fillRule="evenodd"
                              d="M17 10a.75.75 0 0 1-.75.75H5.612l4.158 3.96a.75.75 0 1 1-1.04 1.08l-5.5-5.25a.75.75 0 0 1 0-1.08l5.5-5.25a.75.75 0 1 1 1.04 1.08L5.612 9.25H16.25A.75.75 0 0 1 17 10Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            const error = getHourlyRateFieldError(
                              formState.hourlyRateDollars,
                            );
                            if (error) {
                              setFieldErrors((e) => ({
                                ...e,
                                hourlyRateDollars: error,
                              }));
                              fieldRefs.current.hourlyRateDollars?.focus();
                              return;
                            }
                            setFieldErrors((e) => {
                              const { hourlyRateDollars: _, ...rest } = e;
                              return rest;
                            });
                            goToNext();
                          }}
                          aria-label="Continue to next step"
                          className="flex h-12 w-12 items-center justify-center rounded-full bg-linear-to-br from-teal-light to-teal-bright text-white shadow-[0_14px_30px_rgba(15,118,110,0.22)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            className="h-5 w-5"
                            aria-hidden="true"
                          >
                            <path
                              fillRule="evenodd"
                              d="M3 10a.75.75 0 0 1 .75-.75h10.638L10.23 5.29a.75.75 0 1 1 1.04-1.08l5.5 5.25a.75.75 0 0 1 0 1.08l-5.5 5.25a.75.75 0 1 1-1.04-1.08l4.158-3.96H3.75A.75.75 0 0 1 3 10Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </button>
                      </div>
                    </div>
                  </StepShell>
                ) : null}

                {/* Step 4: Stripe */}
                {currentStep === "stripe" ? (
                  <StepShell step="stripe">
                    <form
                      onSubmit={handleSubmit}
                      className="flex flex-1 flex-col"
                      noValidate
                    >
                      <div className="mx-auto w-full max-w-lg">
                        <p className="text-center text-sm leading-6 text-muted">
                          {needsInitialStripePrefill
                            ? "Clara uses this to prefill your Stripe Connect onboarding before Stripe collects the rest."
                            : "Your Stripe Connect account already exists. Continue to finish any remaining payout steps."}
                        </p>

                        {errorMessage ? (
                          <div className="mt-4">
                            <ErrorMessage message={errorMessage} />
                          </div>
                        ) : null}

                        {needsInitialStripePrefill &&
                        stripeFieldErrorMessages.length > 0 ? (
                          <div
                            role="alert"
                            className="mt-6 rounded-2xl border border-rose-300/60 bg-rose-50/80 px-5 py-4 dark:border-rose-500/30 dark:bg-rose-950/30"
                          >
                            <p className="text-sm font-semibold text-rose-700 dark:text-rose-400">
                              Add the missing payout details below to continue
                              to Stripe.
                            </p>
                            <ul className="mt-3 space-y-1 text-sm text-rose-600 dark:text-rose-400">
                              {stripeFieldErrorMessages.map((message) => (
                                <li key={message}>{message}</li>
                              ))}
                            </ul>
                          </div>
                        ) : null}

                        {needsInitialStripePrefill ? (
                          <div className="mt-6 grid gap-4 sm:grid-cols-2 sm:gap-5">
                            <fieldset className="sm:col-span-2">
                              <legend className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                                Date of birth
                              </legend>
                              <div className="mt-2 grid grid-cols-[1fr_5rem_5.5rem] gap-2 sm:grid-cols-[1fr_5rem_6rem] sm:gap-3">
                                <select
                                  id={FORM_FIELD_IDS.dateOfBirth}
                                  ref={setFieldRef("dateOfBirth")}
                                  value={dobMonth}
                                  onChange={(e) =>
                                    handleDobChange(
                                      e.target.value,
                                      dobDay,
                                      dobYear,
                                    )
                                  }
                                  aria-label="Month"
                                  aria-invalid={
                                    fieldErrors.dateOfBirth ? "true" : undefined
                                  }
                                  className={getSelectClasses(
                                    Boolean(fieldErrors.dateOfBirth),
                                  )}
                                >
                                  <option value="">Month</option>
                                  {MONTHS.map((m) => (
                                    <option key={m.value} value={m.value}>
                                      {m.label}
                                    </option>
                                  ))}
                                </select>
                                <select
                                  value={dobDay}
                                  onChange={(e) =>
                                    handleDobChange(
                                      dobMonth,
                                      e.target.value,
                                      dobYear,
                                    )
                                  }
                                  aria-label="Day"
                                  aria-invalid={
                                    fieldErrors.dateOfBirth ? "true" : undefined
                                  }
                                  className={getSelectClasses(
                                    Boolean(fieldErrors.dateOfBirth),
                                  )}
                                >
                                  <option value="">Day</option>
                                  {Array.from(
                                    {
                                      length: getDaysInMonth(dobMonth, dobYear),
                                    },
                                    (_, i) => {
                                      const d = String(i + 1).padStart(2, "0");
                                      return (
                                        <option key={d} value={d}>
                                          {i + 1}
                                        </option>
                                      );
                                    },
                                  )}
                                </select>
                                <select
                                  value={dobYear}
                                  onChange={(e) =>
                                    handleDobChange(
                                      dobMonth,
                                      dobDay,
                                      e.target.value,
                                    )
                                  }
                                  aria-label="Year"
                                  aria-invalid={
                                    fieldErrors.dateOfBirth ? "true" : undefined
                                  }
                                  className={getSelectClasses(
                                    Boolean(fieldErrors.dateOfBirth),
                                  )}
                                >
                                  <option value="">Year</option>
                                  {Array.from(
                                    {
                                      length:
                                        Number(
                                          maximumStripeEligibleDate.slice(0, 4),
                                        ) -
                                        1920 +
                                        1,
                                    },
                                    (_, i) => {
                                      const y = String(
                                        Number(
                                          maximumStripeEligibleDate.slice(0, 4),
                                        ) - i,
                                      );
                                      return (
                                        <option key={y} value={y}>
                                          {y}
                                        </option>
                                      );
                                    },
                                  )}
                                </select>
                              </div>
                              {fieldErrors.dateOfBirth ? (
                                <p
                                  id={getFieldErrorId("dateOfBirth")}
                                  className="mt-2 text-sm text-rose-600 dark:text-rose-400"
                                >
                                  {fieldErrors.dateOfBirth}
                                </p>
                              ) : (
                                <p className="mt-2 text-xs text-muted-foreground">
                                  Must be 13+
                                </p>
                              )}
                            </fieldset>
                            <label className="block sm:col-span-2">
                              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                                Address line 1
                              </span>
                              <input
                                id={FORM_FIELD_IDS.addressLine1}
                                ref={setFieldRef("addressLine1")}
                                required
                                value={formState.addressLine1}
                                onChange={handleInputChange("addressLine1")}
                                aria-invalid={
                                  fieldErrors.addressLine1 ? "true" : undefined
                                }
                                aria-describedby={
                                  fieldErrors.addressLine1
                                    ? getFieldErrorId("addressLine1")
                                    : undefined
                                }
                                className={getInputClasses(
                                  Boolean(fieldErrors.addressLine1),
                                )}
                              />
                              {fieldErrors.addressLine1 ? (
                                <p
                                  id={getFieldErrorId("addressLine1")}
                                  className="mt-2 text-sm text-rose-600 dark:text-rose-400"
                                >
                                  {fieldErrors.addressLine1}
                                </p>
                              ) : null}
                            </label>
                            <label className="block sm:col-span-2">
                              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                                Address line 2
                              </span>
                              <input
                                id={FORM_FIELD_IDS.addressLine2}
                                ref={setFieldRef("addressLine2")}
                                value={formState.addressLine2}
                                onChange={handleInputChange("addressLine2")}
                                className={getInputClasses(false)}
                              />
                            </label>
                            <label className="block">
                              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                                City
                              </span>
                              <input
                                id={FORM_FIELD_IDS.city}
                                ref={setFieldRef("city")}
                                required
                                value={formState.city}
                                onChange={handleInputChange("city")}
                                aria-invalid={
                                  fieldErrors.city ? "true" : undefined
                                }
                                aria-describedby={
                                  fieldErrors.city
                                    ? getFieldErrorId("city")
                                    : undefined
                                }
                                className={getInputClasses(
                                  Boolean(fieldErrors.city),
                                )}
                              />
                              {fieldErrors.city ? (
                                <p
                                  id={getFieldErrorId("city")}
                                  className="mt-2 text-sm text-rose-600 dark:text-rose-400"
                                >
                                  {fieldErrors.city}
                                </p>
                              ) : null}
                            </label>
                            <label className="block">
                              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                                State
                              </span>
                              <input
                                id={FORM_FIELD_IDS.state}
                                ref={setFieldRef("state")}
                                required
                                value={formState.state}
                                onChange={handleInputChange("state")}
                                aria-invalid={
                                  fieldErrors.state ? "true" : undefined
                                }
                                aria-describedby={
                                  fieldErrors.state
                                    ? getFieldErrorId("state")
                                    : undefined
                                }
                                className={getInputClasses(
                                  Boolean(fieldErrors.state),
                                )}
                              />
                              {fieldErrors.state ? (
                                <p
                                  id={getFieldErrorId("state")}
                                  className="mt-2 text-sm text-rose-600 dark:text-rose-400"
                                >
                                  {fieldErrors.state}
                                </p>
                              ) : null}
                            </label>
                            <label className="block">
                              <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                                Postal code
                              </span>
                              <input
                                id={FORM_FIELD_IDS.postalCode}
                                ref={setFieldRef("postalCode")}
                                required
                                value={formState.postalCode}
                                onChange={handleInputChange("postalCode")}
                                aria-invalid={
                                  fieldErrors.postalCode ? "true" : undefined
                                }
                                aria-describedby={
                                  fieldErrors.postalCode
                                    ? getFieldErrorId("postalCode")
                                    : undefined
                                }
                                className={getInputClasses(
                                  Boolean(fieldErrors.postalCode),
                                )}
                              />
                              {fieldErrors.postalCode ? (
                                <p
                                  id={getFieldErrorId("postalCode")}
                                  className="mt-2 text-sm text-rose-600 dark:text-rose-400"
                                >
                                  {fieldErrors.postalCode}
                                </p>
                              ) : null}
                            </label>
                          </div>
                        ) : (
                          <div className="mt-6 rounded-2xl border border-border bg-surface-alt/80 px-5 py-4">
                            <p className="text-sm leading-6 text-muted">
                              Clara will reopen Stripe so you can complete any
                              outstanding verification or payout details there.
                            </p>
                          </div>
                        )}
                      </div>

                      {/* Navigation: back arrow + text CTA */}
                      <div className="mt-auto flex items-center justify-center gap-4 pt-8">
                        <button
                          type="button"
                          onClick={goToPrevious}
                          aria-label="Go back"
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full border border-border bg-surface text-foreground transition hover:bg-surface-alt"
                        >
                          <svg
                            xmlns="http://www.w3.org/2000/svg"
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            className="h-5 w-5"
                            aria-hidden="true"
                          >
                            <path
                              fillRule="evenodd"
                              d="M17 10a.75.75 0 0 1-.75.75H5.612l4.158 3.96a.75.75 0 1 1-1.04 1.08l-5.5-5.25a.75.75 0 0 1 0-1.08l5.5-5.25a.75.75 0 1 1 1.04 1.08L5.612 9.25H16.25A.75.75 0 0 1 17 10Z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </button>
                        <button
                          type="submit"
                          disabled={submitting}
                          className="inline-flex items-center justify-center rounded-full bg-linear-to-br from-teal-light to-teal-bright px-6 py-3.5 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.22)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {submitting
                            ? "Continuing..."
                            : needsStripeSetup
                              ? "Save and continue to Stripe"
                              : "Finish onboarding"}
                        </button>
                      </div>

                      {/* Footer note */}
                      <p className="mt-4 text-center text-xs leading-5 text-muted">
                        Clara opens your profile as soon as the hourly rate is
                        saved. If Stripe still needs more information afterward,
                        you can continue the payout setup from the profile
                        payments section.
                      </p>
                    </form>
                  </StepShell>
                ) : null}
              </motion.div>
            </AnimatePresence>
          </div>
        ) : null}
      </main>
    </div>
  );
}
