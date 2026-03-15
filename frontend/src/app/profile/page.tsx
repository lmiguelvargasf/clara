"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useRef, useState } from "react";

import {
  CameraCaptureDialog,
  ConfirmDialog,
  ErrorMessage,
  Toast,
} from "@/components/ui";
import CustomerSavedAddressesSection from "@/features/addresses/CustomerSavedAddressesSection.client";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import CleanerAvailabilitySection from "@/features/availability/CleanerAvailabilitySection.client";
import CleanerPaymentsSection from "@/features/bookings/CleanerPaymentsSection.client";
import CustomerBookingsSection from "@/features/bookings/CustomerBookingsSection.client";
import { formatCurrency } from "@/lib/formatters";
import {
  clearStoredAuth,
  hasUnlockedCleanerProfile,
  restGetMe,
  restSoftDeleteMe,
  restUpdateMe,
  restUploadMyProfilePicture,
  type User,
} from "@/lib/restClient";

type FormState = {
  bio: string;
  email: string;
  firstName: string;
  hourlyRateDollars: string;
  lastName: string;
  password: string;
  phoneNumber: string;
};

type SummaryField = {
  label: string;
  value: string;
};

const inputClasses = [
  "mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3",
  "text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none",
  "transition focus:border-teal-600 focus:bg-white",
].join(" ");

const initialFormState: FormState = {
  bio: "",
  email: "",
  firstName: "",
  hourlyRateDollars: "",
  lastName: "",
  password: "",
  phoneNumber: "",
};

function formatHourlyRateDollars(value: number | null | undefined): string {
  if (!value) {
    return "";
  }

  const dollars = value / 100;
  return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
}

function parseHourlyRateCents(value: string): number | null {
  const trimmedValue = value.trim();
  if (!trimmedValue) {
    return null;
  }

  const parsedValue = Number(trimmedValue);
  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    throw new Error("Hourly rate must be a positive amount in USD.");
  }

  return Math.round(parsedValue * 100);
}

function buildFormState(user: User): FormState {
  return {
    bio: user.bio ?? "",
    email: user.email ?? "",
    firstName: user.first_name ?? "",
    hourlyRateDollars: formatHourlyRateDollars(
      user.cleaner_profile?.hourly_rate_cents,
    ),
    lastName: user.last_name ?? "",
    password: "",
    phoneNumber: user.phone_number ?? "",
  };
}

function getDisplayName(
  input: Pick<User, "first_name" | "last_name" | "email"> | FormState | null,
): string {
  if (!input) {
    return "";
  }

  if ("first_name" in input) {
    return `${input.first_name ?? ""} ${input.last_name ?? ""}`.trim();
  }

  return `${input.firstName} ${input.lastName}`.trim();
}

function getMonogram(
  input: Pick<User, "first_name" | "last_name" | "email"> | FormState | null,
): string {
  const displayName = getDisplayName(input);
  if (displayName) {
    return displayName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }

  return input?.email?.[0]?.toUpperCase() ?? "C";
}

function getCleanerStatusCopy(user: User | null): string | null {
  if (user?.user_type !== "cleaner") {
    return null;
  }

  const status = user.cleaner_profile?.background_check_status ?? "pending";
  if (status === "rejected") {
    return "Application needs follow-up";
  }
  if (status === "pending") {
    return "Application under review";
  }
  return null;
}

function getCleanerStripeStatusCopy(user: User): string {
  const cleanerProfile = user.cleaner_profile;
  if (
    cleanerProfile?.stripe_charges_enabled &&
    cleanerProfile.stripe_payouts_enabled
  ) {
    return "Ready";
  }
  if (cleanerProfile?.stripe_account_id) {
    return "Setup in progress";
  }
  return "Not started";
}

function getSummaryFields(
  user: User | null,
  formState: FormState,
): SummaryField[] {
  if (!user) {
    return [];
  }

  const baseFields: SummaryField[] = [];

  if (formState.phoneNumber.trim()) {
    baseFields.push({
      label: "Phone number",
      value: formState.phoneNumber,
    });
  }

  if (user.user_type === "cleaner") {
    const cleanerStatusCopy = getCleanerStatusCopy(user);
    if (cleanerStatusCopy) {
      baseFields.push({
        label: "Background check",
        value: cleanerStatusCopy,
      });
    }
    if (user.cleaner_profile?.hourly_rate_cents) {
      baseFields.push({
        label: "Hourly rate",
        value: `${formatCurrency(
          user.cleaner_profile.hourly_rate_cents,
          user.cleaner_profile.currency ?? "USD",
        )}/hr`,
      });
    }
    baseFields.push({
      label: "Stripe payouts",
      value: getCleanerStripeStatusCopy(user),
    });
    if (formState.bio.trim()) {
      baseFields.push({
        label: "Short bio",
        value: formState.bio,
      });
    }
  }

  return baseFields;
}

function getRecommendedItems(
  user: User | null,
  formState: FormState,
): string[] {
  if (!user) {
    return [];
  }

  const items: string[] = [];
  if (!formState.phoneNumber.trim()) {
    items.push("a phone number");
  }
  if (!user.profile_picture_url) {
    items.push("a profile photo");
  }
  if (user.user_type === "cleaner" && !formState.bio.trim()) {
    items.push("a short bio");
  }
  if (
    user.user_type === "cleaner" &&
    !user.cleaner_profile?.hourly_rate_cents &&
    !formState.hourlyRateDollars.trim()
  ) {
    items.push("an hourly rate");
  }
  if (
    user.user_type === "cleaner" &&
    user.cleaner_profile?.background_check_status === "verified" &&
    (!user.cleaner_profile?.stripe_charges_enabled ||
      !user.cleaner_profile?.stripe_payouts_enabled)
  ) {
    items.push(
      user.cleaner_profile?.stripe_account_id
        ? "finishing Stripe payouts"
        : "starting Stripe payouts",
    );
  }

  return items;
}

function formatList(items: string[]): string {
  if (items.length <= 1) {
    return items[0] ?? "";
  }
  if (items.length === 2) {
    return `${items[0]} and ${items[1]}`;
  }
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

function useToastState() {
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!toastMessage) {
      return undefined;
    }

    const timeout = window.setTimeout(() => {
      setToastMessage(null);
    }, 3000);

    return () => window.clearTimeout(timeout);
  }, [toastMessage]);

  return { toastMessage, setToastMessage };
}

export default function ProfilePage() {
  const router = useRouter();
  const { isReady, userId } = useAuthSession();
  const takePhotoFallbackInputRef = useRef<HTMLInputElement>(null);
  const [user, setUser] = useState<User | null>(null);
  const [formState, setFormState] = useState<FormState>(initialFormState);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [profilePhotoError, setProfilePhotoError] = useState<string | null>(
    null,
  );
  const [profilePhotoRefreshKey, setProfilePhotoRefreshKey] = useState(0);
  const [profilePhotoUploading, setProfilePhotoUploading] = useState(false);
  const [showCameraDialog, setShowCameraDialog] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const { toastMessage, setToastMessage } = useToastState();

  useEffect(() => {
    if (!isReady) {
      return;
    }

    if (!userId) {
      setUser(null);
      setFormState(initialFormState);
      setLoading(false);
      setErrorMessage(null);
      return;
    }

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
            : "Unable to load your profile.";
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
  }, [isReady, userId]);

  useEffect(() => {
    if (!loading && user?.user_type === "cleaner") {
      const status = user.cleaner_profile?.background_check_status;
      if (status !== "verified") {
        router.replace("/cleaner/application-status");
      } else if (!hasUnlockedCleanerProfile(user)) {
        router.replace("/cleaner/onboarding");
      } else {
        router.replace("/cleaner/settings");
      }
    }
  }, [loading, router, user]);

  const handleInputChange =
    (field: keyof FormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFormState((current) => ({
        ...current,
        [field]: event.target.value,
      }));
      setToastMessage(null);
    };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!user) {
      return;
    }

    setSaving(true);
    setUpdateError(null);
    const trimmedPhoneNumber = formState.phoneNumber.trim();
    let hourlyRateCents: number | undefined;

    if (user.user_type === "cleaner") {
      try {
        const parsedHourlyRateCents = parseHourlyRateCents(
          formState.hourlyRateDollars,
        );
        if (parsedHourlyRateCents !== null) {
          hourlyRateCents = parsedHourlyRateCents;
        }
      } catch (error: unknown) {
        const message =
          error instanceof Error ? error.message : "Invalid hourly rate.";
        setUpdateError(message);
        setSaving(false);
        return;
      }
    }

    try {
      const updatedUser = await restUpdateMe({
        email: formState.email,
        firstName: formState.firstName,
        lastName: formState.lastName,
        ...(trimmedPhoneNumber ? { phoneNumber: trimmedPhoneNumber } : {}),
        ...(formState.password ? { password: formState.password } : {}),
        ...(user.user_type === "cleaner"
          ? {
              bio: formState.bio,
              ...(hourlyRateCents !== undefined ? { hourlyRateCents } : {}),
            }
          : {}),
      });

      setUser(updatedUser);
      setFormState(buildFormState(updatedUser));
      setToastMessage("Account updated.");
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Update failed.";
      setUpdateError(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!userId) {
      return;
    }

    setDeleting(true);
    setDeleteError(null);

    try {
      const result = await restSoftDeleteMe();
      if (result.deleted) {
        setShowDeleteDialog(false);
        clearStoredAuth();
        window.location.assign("/");
      }
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Delete failed.";
      setDeleteError(message);
    } finally {
      setDeleting(false);
    }
  };

  const uploadProfilePhoto = async (file: File) => {
    setProfilePhotoUploading(true);
    setProfilePhotoError(null);

    try {
      const updatedUser = await restUploadMyProfilePicture({ file });
      setUser(updatedUser);
      setProfilePhotoRefreshKey((current) => current + 1);
      setToastMessage("Profile photo updated.");
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to upload profile photo.";
      setProfilePhotoError(message);
    } finally {
      setProfilePhotoUploading(false);
    }
  };

  const handleProfilePhotoChange = async (
    event: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = event.target.files?.[0];
    event.target.value = "";

    if (!file) {
      return;
    }

    await uploadProfilePhoto(file);
  };

  const handleTakePhotoClick = () => {
    setProfilePhotoError(null);
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function"
    ) {
      setShowCameraDialog(true);
      return;
    }

    takePhotoFallbackInputRef.current?.click();
  };

  const handleCameraCapture = async (file: File) => {
    setShowCameraDialog(false);
    await uploadProfilePhoto(file);
  };

  const cleanerStatusCopy = getCleanerStatusCopy(user);
  const shouldRedirectToCleanerOnboarding =
    !loading &&
    user?.user_type === "cleaner" &&
    user.cleaner_profile?.background_check_status === "verified" &&
    !hasUnlockedCleanerProfile(user);
  const showPrimaryAccountAction =
    user?.user_type !== "cleaner" ||
    user.cleaner_profile?.background_check_status !== "verified";
  const displayName = getDisplayName(formState) || getDisplayName(user);
  const summaryFields = getSummaryFields(user, formState);
  const recommendedItems = getRecommendedItems(user, formState);
  const {
    errorMessage: profilePictureLoadError,
    imageUrl: profilePictureSrc,
    loading: profilePictureLoading,
  } = useProfilePicture({
    enabled: Boolean(user?.profile_picture_url && userId),
    refreshKey: profilePhotoRefreshKey,
  });

  const confirmDialog = (
    <ConfirmDialog
      isOpen={showDeleteDialog}
      title="Delete account?"
      description="This will remove your account from the app. You can reactivate by logging in again."
      confirmLabel="Delete account"
      confirmTone="danger"
      isBusy={deleting}
      onConfirm={handleDeleteConfirm}
      onCancel={() => setShowDeleteDialog(false)}
    />
  );

  const cameraCaptureDialog = (
    <CameraCaptureDialog
      isOpen={showCameraDialog}
      isBusy={profilePhotoUploading}
      title="Take your profile photo"
      description="Use the front camera for a quick profile photo. Clara only uses this image for your profile."
      onCapture={handleCameraCapture}
      onCancel={() => setShowCameraDialog(false)}
    />
  );

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-6 text-slate-900 sm:px-6 sm:py-8 lg:px-8">
      {toastMessage ? <Toast message={toastMessage} tone="success" /> : null}
      {confirmDialog}
      {cameraCaptureDialog}

      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-7xl space-y-4 sm:space-y-6">
        <section className="rounded-[28px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-5 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:rounded-[36px] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Account
          </p>
          <h1 className="mt-3 font-display text-[2.35rem] font-semibold leading-none tracking-tight text-slate-950 sm:mt-4 sm:text-5xl">
            Your Clara profile
          </h1>
          <p className="mt-3 max-w-3xl text-sm leading-6 text-slate-600 sm:mt-4 sm:text-base sm:leading-7">
            {user
              ? `Signed in as ${user.email}. Update the essentials here so Clara always has the right account details.`
              : "Profile, booking, and cleaner status all live behind this account surface."}
          </p>
          {cleanerStatusCopy ? (
            <div className="mt-5">
              <span className="rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800">
                {cleanerStatusCopy}
              </span>
            </div>
          ) : null}
        </section>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-6">
          <div className="min-w-0 space-y-4 sm:space-y-6">
            {!isReady || loading ? (
              <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
                <p className="text-sm text-slate-600">
                  Loading your account...
                </p>
              </section>
            ) : null}

            {isReady && !userId ? (
              <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Sign in to manage your account
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  You need to be logged in to edit profile details, review the
                  current account information, or reach the booking and cleaner
                  account areas.
                </p>
              </section>
            ) : null}

            {errorMessage ? (
              <section className="rounded-[28px] border border-rose-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
                <ErrorMessage message={errorMessage} />
              </section>
            ) : null}

            {shouldRedirectToCleanerOnboarding ? (
              <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-6">
                <p className="text-sm text-slate-600">
                  Opening cleaner onboarding...
                </p>
              </section>
            ) : null}

            {isReady &&
            user &&
            !loading &&
            !errorMessage &&
            !shouldRedirectToCleanerOnboarding ? (
              <>
                <form onSubmit={handleSubmit} className="space-y-6">
                  <section className="rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8">
                    <div className="space-y-3">
                      <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                        Profile details
                      </p>
                      <h2 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
                        Keep the essentials current
                      </h2>
                      <p className="max-w-2xl text-sm leading-6 text-slate-600">
                        Update your name, contact details, and security settings
                        here. Clara uses this information across the signed-in
                        experience.
                      </p>
                    </div>

                    <div className="mt-8 grid gap-5 sm:grid-cols-2">
                      <label className="block">
                        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                          First name
                        </span>
                        <input
                          type="text"
                          autoComplete="given-name"
                          value={formState.firstName}
                          onChange={handleInputChange("firstName")}
                          className={inputClasses}
                        />
                      </label>

                      <label className="block">
                        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                          Last name
                        </span>
                        <input
                          type="text"
                          autoComplete="family-name"
                          value={formState.lastName}
                          onChange={handleInputChange("lastName")}
                          className={inputClasses}
                        />
                      </label>
                    </div>

                    <div className="mt-8 border-t border-stone-200 pt-8">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Contact
                      </p>
                      <div className="mt-5 grid gap-5">
                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            Email
                          </span>
                          <input
                            type="email"
                            autoComplete="email"
                            value={formState.email}
                            onChange={handleInputChange("email")}
                            className={inputClasses}
                          />
                        </label>

                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            Phone number
                          </span>
                          <input
                            type="tel"
                            autoComplete="tel"
                            value={formState.phoneNumber}
                            onChange={handleInputChange("phoneNumber")}
                            className={inputClasses}
                          />
                        </label>
                      </div>
                    </div>

                    {user.user_type === "cleaner" ? (
                      <div className="mt-8 border-t border-stone-200 pt-8">
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                          Cleaner profile
                        </p>
                        <div className="mt-5 grid gap-5 sm:grid-cols-[minmax(0,1fr)_220px]">
                          <label className="block">
                            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                              Short bio
                            </span>
                            <textarea
                              value={formState.bio}
                              onChange={handleInputChange("bio")}
                              rows={4}
                              className={inputClasses}
                            />
                          </label>

                          <label className="block">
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
                            <p className="mt-2 text-xs text-slate-500">
                              This is the public booking rate customers see.
                            </p>
                          </label>
                        </div>
                      </div>
                    ) : null}

                    <div className="mt-8 border-t border-stone-200 pt-8">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Security
                      </p>
                      <label className="mt-5 block">
                        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                          New password
                        </span>
                        <input
                          type="password"
                          autoComplete="new-password"
                          value={formState.password}
                          onChange={handleInputChange("password")}
                          className={inputClasses}
                        />
                        <p className="mt-2 text-xs text-slate-500">
                          Leave this blank if you want to keep the current
                          password.
                        </p>
                      </label>
                    </div>

                    {updateError ? (
                      <div className="mt-6">
                        <ErrorMessage message={updateError} />
                      </div>
                    ) : null}

                    <div className="mt-8 flex flex-col gap-3 border-t border-stone-200 pt-8 sm:flex-row sm:items-center sm:flex-wrap">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[14rem]"
                      >
                        {saving ? "Saving..." : "Save account changes"}
                      </button>
                      <p className="min-w-0 text-sm leading-6 text-slate-500">
                        Changes here update the profile Clara uses across the
                        signed-in experience.
                      </p>
                    </div>
                  </section>
                </form>

                {user.user_type === "customer" ? (
                  <>
                    <CustomerBookingsSection limit={3} showViewAllLink={true} />
                    <CustomerSavedAddressesSection />
                  </>
                ) : null}

                {user.user_type === "cleaner" && user.cleaner_profile ? (
                  <>
                    <CleanerPaymentsSection
                      cleanerProfile={user.cleaner_profile}
                    />
                    <CleanerAvailabilitySection
                      cleanerProfileId={user.cleaner_profile.id}
                    />
                  </>
                ) : null}

                <section className="rounded-[28px] border border-red-200 bg-[linear-gradient(180deg,_#fff8f7_0%,_#fff4f2_100%)] p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8">
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-red-500">
                    Danger zone
                  </p>
                  <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">
                    Delete this account
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                    This removes your account from the app. Logging in again can
                    reactivate it, but Clara will treat this as a soft-deleted
                    account until then.
                  </p>
                  {deleteError ? (
                    <div className="mt-5">
                      <ErrorMessage message={deleteError} />
                    </div>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setShowDeleteDialog(true)}
                    disabled={deleting}
                    className="mt-6 inline-flex justify-center rounded-full border border-red-200 bg-white px-5 py-3 text-sm font-semibold text-red-700 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {deleting ? "Deleting..." : "Delete account"}
                  </button>
                </section>
              </>
            ) : null}
          </div>

          <aside className="min-w-0 space-y-4 sm:space-y-6">
            {user ? (
              <section className="rounded-[28px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-5 shadow-[0_22px_60px_rgba(15,34,39,0.08)] sm:rounded-[30px] sm:p-6">
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  {profilePictureSrc ? (
                    <Image
                      src={profilePictureSrc}
                      alt={`${displayName || user.email} profile`}
                      width={80}
                      height={80}
                      unoptimized={true}
                      className="h-20 w-20 rounded-[28px] object-cover shadow-[0_18px_40px_rgba(15,118,110,0.18)]"
                    />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded-[28px] bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-2xl font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)]">
                      {getMonogram(formState.email ? formState : user)}
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                      Account summary
                    </p>
                    <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {displayName || user.email}
                    </h2>
                    <p className="mt-2 break-all text-sm text-slate-600 sm:truncate">
                      {formState.email || user.email}
                    </p>
                    <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                      <label className="inline-flex w-full cursor-pointer items-center justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-4 py-2 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition hover:-translate-y-0.5 sm:w-auto">
                        {profilePhotoUploading
                          ? "Uploading..."
                          : "Upload photo"}
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleProfilePhotoChange}
                          className="sr-only"
                        />
                      </label>
                      <button
                        type="button"
                        onClick={handleTakePhotoClick}
                        disabled={profilePhotoUploading}
                        className="inline-flex w-full items-center justify-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
                      >
                        Take photo
                      </button>
                      <input
                        ref={takePhotoFallbackInputRef}
                        type="file"
                        accept="image/*"
                        capture="user"
                        onChange={handleProfilePhotoChange}
                        className="sr-only"
                        tabIndex={-1}
                        aria-hidden="true"
                      />
                    </div>
                    {profilePhotoUploading || profilePictureLoading ? (
                      <p className="mt-3 text-xs text-slate-500">
                        Updating your profile photo...
                      </p>
                    ) : null}
                  </div>
                </div>

                {profilePhotoError || profilePictureLoadError ? (
                  <div className="mt-5">
                    <ErrorMessage
                      message={
                        profilePhotoError ?? profilePictureLoadError ?? ""
                      }
                    />
                  </div>
                ) : null}

                {summaryFields.length > 0 ? (
                  <div className="mt-6 space-y-3">
                    {summaryFields.map((field) => (
                      <div
                        key={field.label}
                        className="rounded-[22px] border border-stone-200 bg-white px-4 py-4"
                      >
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                          {field.label}
                        </p>
                        <p className="mt-2 text-sm leading-6 text-slate-700">
                          {field.value}
                        </p>
                      </div>
                    ))}
                  </div>
                ) : null}
              </section>
            ) : null}

            {user && recommendedItems.length > 0 ? (
              <section className="rounded-[28px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-5 shadow-[0_22px_60px_rgba(15,34,39,0.08)] sm:rounded-[30px] sm:p-6">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">
                  Nice to add
                </p>
                <p className="mt-3 text-lg font-semibold tracking-tight text-slate-950">
                  Add {formatList(recommendedItems)}.
                </p>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  These details help Clara keep booking, follow-up, and support
                  conversations smoother.
                </p>
              </section>
            ) : null}

            <AccountActionCluster
              description={null}
              isReadyOverride={Boolean(user) || isReady}
              logoutRedirectHref="/"
              showPrimaryLink={showPrimaryAccountAction}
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
