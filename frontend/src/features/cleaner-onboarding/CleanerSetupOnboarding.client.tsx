"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  getPostAuthRedirect,
  hasCompletedCleanerOnboarding,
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

const inputClasses = [
  "mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3",
  "text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none",
  "transition focus:border-teal-600 focus:bg-white",
].join(" ");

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

function buildFormState(user: User): FormState {
  return {
    ...initialFormState,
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

function getStripeFieldErrors(formState: FormState): string[] {
  const requiredFields: Array<[string, string]> = [
    ["Date of birth", formState.dateOfBirth],
    ["Address line 1", formState.addressLine1],
    ["City", formState.city],
    ["State", formState.state],
    ["Postal code", formState.postalCode],
  ];

  return requiredFields
    .filter(([, value]) => !value.trim())
    .map(([label]) => `${label} is required.`);
}

export default function CleanerSetupOnboarding() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [user, setUser] = useState<User | null>(null);
  const [formState, setFormState] = useState<FormState>(initialFormState);
  const [refreshingStripeStatus, setRefreshingStripeStatus] = useState(false);
  const [hasAttemptedStripeStatusRefresh, setHasAttemptedStripeStatusRefresh] =
    useState(false);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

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
    if (!user) {
      return;
    }

    const redirectPath = getPostAuthRedirect(user);
    if (redirectPath !== "/cleaner/onboarding") {
      router.replace(redirectPath);
    }
  }, [router, user]);

  useEffect(() => {
    if (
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
  }, [hasAttemptedStripeStatusRefresh, user]);

  const handleInputChange =
    (field: keyof FormState) => (event: ChangeEvent<HTMLInputElement>) => {
      setFormState((current) => ({
        ...current,
        [field]: event.target.value,
      }));
      setErrorMessage(null);
    };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) {
      return;
    }

    let hourlyRateCents: number;
    try {
      hourlyRateCents = parseHourlyRateCents(formState.hourlyRateDollars);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Invalid hourly rate.";
      setErrorMessage(message);
      return;
    }

    const needsStripeSetup = !hasStripePayoutsReady(user);
    const needsInitialStripePrefill = !hasStartedStripeOnboarding(user);
    if (needsStripeSetup && needsInitialStripePrefill) {
      const stripeFieldErrors = getStripeFieldErrors(formState);
      if (stripeFieldErrors.length > 0) {
        setErrorMessage(stripeFieldErrors[0]);
        return;
      }
    }

    setSubmitting(true);
    setErrorMessage(null);
    try {
      const updatedUser = await restUpdateMe({
        email: user.email,
        firstName: user.first_name,
        lastName: user.last_name,
        ...(user.phone_number ? { phoneNumber: user.phone_number } : {}),
        ...(user.bio ? { bio: user.bio } : {}),
        hourlyRateCents,
      });
      setUser(updatedUser);
      setFormState(buildFormState(updatedUser));

      if (hasCompletedCleanerOnboarding(updatedUser)) {
        router.replace("/profile");
        return;
      }

      if (!hasStripePayoutsReady(updatedUser)) {
        const result = await restCreateConnectOnboardingLink({
          returnPath: "/cleaner/onboarding",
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
      const message =
        error instanceof Error
          ? error.message
          : "Unable to continue cleaner onboarding.";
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

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-5xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Cleaner onboarding
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            Finish your cleaner setup
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Clara verified your cleaner profile. Set your hourly rate and finish
            Stripe payouts here before the full profile opens.
          </p>
        </section>

        {loading ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <p className="text-sm text-slate-600">
              Loading cleaner onboarding...
            </p>
          </section>
        ) : null}

        {!loading && errorMessage ? (
          <section className="rounded-[32px] border border-rose-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <ErrorMessage message={errorMessage} />
          </section>
        ) : null}

        {!loading && refreshingStripeStatus ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <p className="text-sm text-slate-600">
              Refreshing Stripe payout status...
            </p>
          </section>
        ) : null}

        {!loading && hasReturnNotice ? (
          <section className="rounded-[32px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
            <p className="text-sm leading-6 text-slate-700">
              Stripe sent you back here. If Clara still shows payouts as
              incomplete, continue Stripe onboarding again and finish any
              remaining steps there.
            </p>
          </section>
        ) : null}

        {!loading && user?.user_type !== "cleaner" ? (
          <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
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

        {!loading &&
        user?.user_type === "cleaner" &&
        getPostAuthRedirect(user) === "/cleaner/onboarding" ? (
          <form onSubmit={handleSubmit} className="space-y-6">
            <section className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_280px]">
              <div className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Step 1
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                  Set your hourly rate
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                  Customers only see your cleaner profile after this rate is in
                  place.
                </p>

                <label className="mt-6 block">
                  <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                    Hourly rate (USD)
                  </span>
                  <input
                    type="number"
                    inputMode="decimal"
                    min="1"
                    step="0.01"
                    value={formState.hourlyRateDollars}
                    onChange={handleInputChange("hourlyRateDollars")}
                    className={inputClasses}
                  />
                </label>
              </div>

              <aside className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                  Setup checklist
                </p>
                <div className="mt-5 space-y-3">
                  <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Hourly rate
                    </p>
                    <p className="mt-2 text-sm text-slate-700">
                      {user.cleaner_profile?.hourly_rate_cents
                        ? "Saved"
                        : "Still needed"}
                    </p>
                  </div>
                  <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                      Stripe payouts
                    </p>
                    <p className="mt-2 text-sm text-slate-700">
                      {hasStripePayoutsReady(user) ? "Ready" : "Still needed"}
                    </p>
                  </div>
                </div>
              </aside>
            </section>

            {needsStripeSetup ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Step 2
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                  Prepare Stripe payouts
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                  {needsInitialStripePrefill
                    ? "Clara uses this information to prefill your Stripe Connect onboarding before Stripe collects the rest of the payout details."
                    : "Your Stripe Connect account already exists. Continue to Stripe to finish any remaining payout steps."}
                </p>

                {needsInitialStripePrefill ? (
                  <div className="mt-8 grid gap-5 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Date of birth
                      </span>
                      <input
                        type="date"
                        value={formState.dateOfBirth}
                        onChange={handleInputChange("dateOfBirth")}
                        className={inputClasses}
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Address line 1
                      </span>
                      <input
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
                        value={formState.postalCode}
                        onChange={handleInputChange("postalCode")}
                        className={inputClasses}
                      />
                    </label>
                  </div>
                ) : (
                  <div className="mt-8 rounded-[24px] border border-stone-200 bg-stone-50/70 px-5 py-4">
                    <p className="text-sm leading-6 text-slate-700">
                      Clara will reopen Stripe so the cleaner can complete any
                      outstanding verification or payout details there.
                    </p>
                  </div>
                )}
              </section>
            ) : null}

            <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <p className="text-sm leading-6 text-slate-600">
                  Clara sends you to the full profile as soon as your hourly
                  rate is saved and Stripe payouts are ready.
                </p>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex min-w-[16rem] justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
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
