"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useRef, useState } from "react";

import { ErrorMessage } from "@/components/ui";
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
  type User,
} from "@/lib/restClient";

type FormState = {
  addressLine1: string;
  addressLine2: string;
  city: string;
  dateOfBirth: string;
  hourlyRateDollars: string;
  postalCode: string;
  state: string;
};

type FormField = keyof FormState;
type FieldErrors = Partial<Record<FormField, string>>;
type StripeRedirectState = "idle" | "redirecting" | "error";

const MINIMUM_STRIPE_CONNECT_AGE = 13;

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

function getInputClasses(hasError: boolean): string {
  return [
    "mt-2 block w-full rounded-2xl border px-4 py-3 text-sm text-slate-900",
    "shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none transition",
    hasError
      ? "border-rose-300 bg-rose-50/70 focus:border-rose-500 focus:bg-white"
      : "border-stone-200 bg-stone-50/70 focus:border-teal-600 focus:bg-white",
  ].join(" ");
}

const initialFormState: FormState = {
  addressLine1: "",
  addressLine2: "",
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

function formatLongDate(isoDate: string): string {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Intl.DateTimeFormat("en-US", {
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date(year, month - 1, day));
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

export default function CleanerSetupOnboarding() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const fieldRefs = useRef<Partial<Record<FormField, HTMLInputElement | null>>>(
    {},
  );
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

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMessage(null);

    restGetMe()
      .then((response) => {
        if (!active) {
          return;
        }

        setUser(response);
        setFormState(buildFormState(response));
        setFieldErrors({});
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load cleaner onboarding.";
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
  }, []);

  useEffect(() => {
    if (!user || stripeRedirectState !== "idle") {
      return;
    }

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
        if (!active) {
          return;
        }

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
        if (!active) {
          return;
        }

        setRefreshingStripeStatus(false);
      });

    return () => {
      active = false;
    };
  }, [hasAttemptedStripeStatusRefresh, stripeRedirectState, user]);

  useEffect(() => {
    if (stripeRedirectState !== "redirecting") {
      return;
    }

    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [stripeRedirectState]);

  const focusFirstInvalidField = (errors: FieldErrors) => {
    const firstInvalidField = FIELD_ORDER.find((field) => errors[field]);
    if (!firstInvalidField) {
      return;
    }

    const element = fieldRefs.current[firstInvalidField];
    if (!element) {
      return;
    }

    if (typeof element.scrollIntoView === "function") {
      element.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    element.focus({ preventScroll: true });
  };

  const setFieldRef =
    (field: FormField) => (element: HTMLInputElement | null) => {
      fieldRefs.current[field] = element;
    };

  const handleInputChange =
    (field: keyof FormState) => (event: ChangeEvent<HTMLInputElement>) => {
      setFormState((current) => {
        const nextState = {
          ...current,
          [field]: event.target.value,
        };

        setFieldErrors((currentErrors) => {
          if (Object.keys(currentErrors).length === 0) {
            return currentErrors;
          }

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
    if (!user) {
      return;
    }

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
        ...(user.bio ? { bio: user.bio } : {}),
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
        router.replace("/profile");
        return;
      }

      if (!hasStripePayoutsReady(updatedUser)) {
        attemptedStripeRedirect = true;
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
  const maximumStripeEligibleDateLabel = formatLongDate(
    maximumStripeEligibleDate,
  );
  const hourlyRateError = fieldErrors.hourlyRateDollars;
  const stripeFieldErrorMessages = getErrorMessages(
    fieldErrors,
    STRIPE_REQUIRED_FIELDS,
  );

  return (
    <div className="relative flex min-h-screen flex-col overflow-x-hidden text-slate-900 dark:text-foreground">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <div className="relative z-10 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6 lg:px-8">
        <Link
          href="/"
          className="flex items-center gap-2"
          aria-label="Back to home"
        >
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

      <main className="relative mx-auto max-w-5xl flex-1 space-y-4 px-4 py-6 sm:space-y-6 sm:px-6 sm:py-8 lg:px-8">
        <section className="rounded-[28px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-5 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:rounded-[36px] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Cleaner onboarding
          </p>
          <h1 className="mt-3 font-display text-[2.35rem] font-semibold leading-none tracking-tight text-slate-950 sm:mt-4 sm:text-5xl">
            Finish your cleaner setup
          </h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:mt-4 sm:text-base sm:leading-7">
            Clara verified your cleaner profile. Set your hourly rate and start
            Stripe payouts here. If Stripe needs more steps later, you can
            finish them from your profile.
          </p>
        </section>

        {loading ? (
          <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
            <p className="text-sm text-slate-600">
              Loading cleaner onboarding...
            </p>
          </section>
        ) : null}

        {!loading && errorMessage ? (
          <section className="rounded-[28px] border border-rose-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
            <ErrorMessage message={errorMessage} />
          </section>
        ) : null}

        {!loading && refreshingStripeStatus ? (
          <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
            <p className="text-sm text-slate-600">
              Refreshing Stripe payout status...
            </p>
          </section>
        ) : null}

        {!loading && hasReturnNotice ? (
          <section className="rounded-[28px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
            <p className="text-sm leading-6 text-slate-700">
              Stripe sent you back here. If Clara still shows payouts as
              incomplete, continue Stripe onboarding again and finish any
              remaining steps there.
            </p>
          </section>
        ) : null}

        {!loading && user?.user_type !== "cleaner" ? (
          <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
            <p className="text-sm font-semibold text-slate-900">
              This area is reserved for cleaner onboarding.
            </p>
            <div className="mt-4">
              <Link
                href="/login"
                className="inline-flex rounded-full bg-slate-900 px-4 py-2 text-sm font-semibold text-white transition hover:bg-slate-800"
              >
                Go to login
              </Link>
            </div>
          </section>
        ) : null}

        {!loading && showStripeRedirectCard ? (
          <section className="rounded-[28px] border border-teal-200 bg-[linear-gradient(180deg,_#f1fcfa_0%,_#fbfffe_100%)] p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-teal-200 bg-white shadow-[0_12px_30px_rgba(15,118,110,0.12)] sm:h-14 sm:w-14">
                <span
                  aria-hidden="true"
                  className="h-7 w-7 animate-spin rounded-full border-2 border-teal-700 border-t-transparent"
                />
              </div>
              <div className="space-y-2">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Stripe Connect
                </p>
                <h2
                  className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl"
                  aria-live="polite"
                >
                  Redirecting you to Stripe
                </h2>
                <p className="max-w-3xl text-sm leading-6 text-slate-600">
                  Clara saved your hourly rate and is opening Stripe Connect so
                  you can finish payout setup securely. This page will redirect
                  automatically.
                </p>
              </div>
            </div>
          </section>
        ) : null}

        {!loading && showOnboardingForm ? (
          <form onSubmit={handleSubmit} className="space-y-6" noValidate>
            <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Step 1
                </p>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
                  Set your hourly rate
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                  Customers only see your cleaner profile after this rate is in
                  place.
                </p>

                {hourlyRateError ? (
                  <div
                    role="alert"
                    className="mt-6 rounded-[24px] border border-rose-200 bg-rose-50/80 px-5 py-4"
                  >
                    <p className="text-sm font-semibold text-rose-700">
                      Fix the highlighted rate field before continuing.
                    </p>
                    <p className="mt-2 text-sm text-rose-600">
                      {hourlyRateError}
                    </p>
                  </div>
                ) : null}

                <label className="mt-6 block w-full max-w-sm sm:max-w-md">
                  <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Hourly rate (USD)
                  </span>
                  <input
                    id={FORM_FIELD_IDS.hourlyRateDollars}
                    ref={setFieldRef("hourlyRateDollars")}
                    type="number"
                    inputMode="decimal"
                    min="1"
                    required
                    step="0.01"
                    value={formState.hourlyRateDollars}
                    onChange={handleInputChange("hourlyRateDollars")}
                    aria-invalid={hourlyRateError ? "true" : undefined}
                    aria-describedby={
                      hourlyRateError
                        ? getFieldErrorId("hourlyRateDollars")
                        : undefined
                    }
                    className={getInputClasses(Boolean(hourlyRateError))}
                  />
                  {hourlyRateError ? (
                    <p
                      id={getFieldErrorId("hourlyRateDollars")}
                      className="mt-2 text-sm text-rose-600"
                    >
                      {hourlyRateError}
                    </p>
                  ) : null}
                </label>
              </div>
            </section>

            {needsStripeSetup ? (
              <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Step 2
                </p>
                <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
                  Prepare Stripe payouts
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                  {needsInitialStripePrefill
                    ? "Clara uses this information to prefill your Stripe Connect onboarding before Stripe collects the rest of the payout details."
                    : "Your Stripe Connect account already exists. Continue to Stripe to finish any remaining payout steps."}
                </p>

                {needsInitialStripePrefill &&
                stripeFieldErrorMessages.length > 0 ? (
                  <div
                    role="alert"
                    className="mt-6 rounded-[24px] border border-rose-200 bg-rose-50/80 px-5 py-4"
                  >
                    <p className="text-sm font-semibold text-rose-700">
                      Add the missing payout details below to continue to
                      Stripe.
                    </p>
                    <ul className="mt-3 space-y-1 text-sm text-rose-600">
                      {stripeFieldErrorMessages.map((message) => (
                        <li key={message}>{message}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {needsInitialStripePrefill ? (
                  <div className="mt-6 grid gap-4 sm:mt-8 sm:grid-cols-2 sm:gap-5">
                    <label className="block">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Date of birth
                      </span>
                      <input
                        id={FORM_FIELD_IDS.dateOfBirth}
                        ref={setFieldRef("dateOfBirth")}
                        type="date"
                        max={maximumStripeEligibleDate}
                        required
                        value={formState.dateOfBirth}
                        onChange={handleInputChange("dateOfBirth")}
                        aria-invalid={
                          fieldErrors.dateOfBirth ? "true" : undefined
                        }
                        aria-describedby={
                          fieldErrors.dateOfBirth
                            ? getFieldErrorId("dateOfBirth")
                            : undefined
                        }
                        className={getInputClasses(
                          Boolean(fieldErrors.dateOfBirth),
                        )}
                      />
                      {fieldErrors.dateOfBirth ? (
                        <p
                          id={getFieldErrorId("dateOfBirth")}
                          className="mt-2 text-sm text-rose-600"
                        >
                          {fieldErrors.dateOfBirth}
                        </p>
                      ) : (
                        <p className="mt-2 text-sm leading-6 text-slate-500">
                          Stripe requires payout accounts to belong to someone
                          13 or older, so dates after{" "}
                          <span className="font-medium text-slate-700">
                            {maximumStripeEligibleDateLabel}
                          </span>{" "}
                          are unavailable.
                        </p>
                      )}
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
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
                          className="mt-2 text-sm text-rose-600"
                        >
                          {fieldErrors.addressLine1}
                        </p>
                      ) : null}
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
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
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        City
                      </span>
                      <input
                        id={FORM_FIELD_IDS.city}
                        ref={setFieldRef("city")}
                        required
                        value={formState.city}
                        onChange={handleInputChange("city")}
                        aria-invalid={fieldErrors.city ? "true" : undefined}
                        aria-describedby={
                          fieldErrors.city ? getFieldErrorId("city") : undefined
                        }
                        className={getInputClasses(Boolean(fieldErrors.city))}
                      />
                      {fieldErrors.city ? (
                        <p
                          id={getFieldErrorId("city")}
                          className="mt-2 text-sm text-rose-600"
                        >
                          {fieldErrors.city}
                        </p>
                      ) : null}
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        State
                      </span>
                      <input
                        id={FORM_FIELD_IDS.state}
                        ref={setFieldRef("state")}
                        required
                        value={formState.state}
                        onChange={handleInputChange("state")}
                        aria-invalid={fieldErrors.state ? "true" : undefined}
                        aria-describedby={
                          fieldErrors.state
                            ? getFieldErrorId("state")
                            : undefined
                        }
                        className={getInputClasses(Boolean(fieldErrors.state))}
                      />
                      {fieldErrors.state ? (
                        <p
                          id={getFieldErrorId("state")}
                          className="mt-2 text-sm text-rose-600"
                        >
                          {fieldErrors.state}
                        </p>
                      ) : null}
                    </label>
                    <label className="block">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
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
                          className="mt-2 text-sm text-rose-600"
                        >
                          {fieldErrors.postalCode}
                        </p>
                      ) : null}
                    </label>
                  </div>
                ) : (
                  <div className="mt-6 rounded-[24px] border border-stone-200 bg-stone-50/70 px-5 py-4 sm:mt-8">
                    <p className="text-sm leading-6 text-slate-700">
                      Clara will reopen Stripe so the cleaner can complete any
                      outstanding verification or payout details there.
                    </p>
                  </div>
                )}
              </section>
            ) : null}

            <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <p className="max-w-2xl text-sm leading-6 text-slate-600">
                  Clara opens your profile as soon as the hourly rate is saved.
                  If Stripe still needs more information afterward, you can
                  continue the payout setup from the profile payments section.
                </p>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[16rem]"
                >
                  {submitting
                    ? "Continuing..."
                    : needsStripeSetup
                      ? "Save and continue to Stripe"
                      : "Finish onboarding"}
                </button>
              </div>
            </section>
          </form>
        ) : null}
      </main>
    </div>
  );
}
