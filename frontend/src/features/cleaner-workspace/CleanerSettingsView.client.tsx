"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import type { ChangeEvent, FormEvent } from "react";
import { startTransition, useEffect, useRef, useState } from "react";

import {
  CameraCaptureDialog,
  ConfirmDialog,
  DangerZoneCard,
  ErrorMessage,
  Toast,
} from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency } from "@/lib/formatters";
import { formatUSPhoneDisplay } from "@/lib/phoneFormatting";
import {
  clearStoredAuth,
  type RestCleanerProfileSummary,
  restCreateConnectOnboardingLink,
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

const CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur sm:p-6 dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";
const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const INPUT =
  "mt-2 block w-full rounded-xl border border-border bg-surface-alt/80 px-4 py-3 text-sm text-foreground outline-none transition focus:border-teal/60 focus:ring-1 focus:ring-teal/30 focus:shadow-[0_0_0_4px_rgba(20,100,93,0.08)] dark:focus:shadow-[0_0_0_4px_rgba(45,212,191,0.08)]";
const SECTION_ICON =
  "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal/10 dark:bg-teal-bright/10";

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
  if (!value) return "";
  const dollars = value / 100;
  return Number.isInteger(dollars) ? String(dollars) : dollars.toFixed(2);
}

function parseHourlyRateCents(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error("Hourly rate must be a positive amount in USD.");
  }
  return Math.round(parsed * 100);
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

function getMonogram(user: User | null): string {
  if (!user) return "C";
  const name = `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim();
  if (name) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }
  return user.email?.[0]?.toUpperCase() ?? "C";
}

type StripeSetupState = "not_started" | "in_progress" | "ready";

function getStripeSetupState(
  profile: RestCleanerProfileSummary,
): StripeSetupState {
  if (profile.stripe_charges_enabled && profile.stripe_payouts_enabled)
    return "ready";
  if (profile.stripe_account_id) return "in_progress";
  return "not_started";
}

function getStripeStatusLabel(state: StripeSetupState): string {
  if (state === "ready") return "Stripe payouts ready";
  if (state === "in_progress") return "Setup in progress";
  return "Not started";
}

function getStripeActionLabel(state: StripeSetupState): string {
  if (state === "ready") return "Manage payouts";
  if (state === "in_progress") return "Continue setup";
  return "Start Stripe setup";
}

function useToastState() {
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!toastMessage) return undefined;
    const timeout = window.setTimeout(() => setToastMessage(null), 3000);
    return () => window.clearTimeout(timeout);
  }, [toastMessage]);
  return { toastMessage, setToastMessage };
}

export default function CleanerSettingsView() {
  const router = useRouter();
  const { isReady, userId } = useAuthSession();
  const takePhotoFallbackInputRef = useRef<HTMLInputElement>(null);
  const [user, setUser] = useState<User | null>(null);
  const [formState, setFormState] = useState<FormState>(initialFormState);
  const [loading, setLoading] = useState(true);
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
  const [connectLoading, setConnectLoading] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const { toastMessage, setToastMessage } = useToastState();

  useEffect(() => {
    if (!isReady || !userId) return;

    let active = true;
    setLoading(true);

    restGetMe()
      .then((response) => {
        if (!active) return;
        setUser(response);
        setFormState(buildFormState(response));
      })
      .catch(() => {
        if (!active) return;
        router.replace("/login");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isReady, userId, router]);

  const { imageUrl: profilePictureSrc } = useProfilePicture({
    enabled: Boolean(user?.profile_picture_url && userId),
    refreshKey: profilePhotoRefreshKey,
  });

  const handleInputChange =
    (field: keyof FormState) =>
    (
      e: ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      setFormState((current) => ({ ...current, [field]: e.target.value }));
      setUpdateError(null);
    };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!userId) return;

    setSaving(true);
    setUpdateError(null);

    try {
      let hourlyRateCents: number | null;
      try {
        hourlyRateCents = parseHourlyRateCents(formState.hourlyRateDollars);
      } catch (err) {
        setUpdateError(err instanceof Error ? err.message : "Invalid rate.");
        setSaving(false);
        return;
      }

      const updated = await restUpdateMe({
        firstName: formState.firstName.trim(),
        lastName: formState.lastName.trim(),
        email: formState.email.trim(),
        phoneNumber: formState.phoneNumber.trim(),
        ...(formState.password ? { password: formState.password } : {}),
        bio: formState.bio,
        ...(hourlyRateCents !== null ? { hourlyRateCents } : {}),
      });

      setUser(updated);
      setFormState(buildFormState(updated));
      setToastMessage("Settings updated.");
    } catch (err: unknown) {
      setUpdateError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!userId) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const result = await restSoftDeleteMe();
      if (result.deleted) {
        setShowDeleteDialog(false);
        clearStoredAuth();
        window.location.assign("/");
      }
    } catch (err: unknown) {
      setDeleteError(err instanceof Error ? err.message : "Delete failed.");
    } finally {
      setDeleting(false);
    }
  };

  const uploadProfilePhoto = async (file: File) => {
    setProfilePhotoUploading(true);
    setProfilePhotoError(null);
    try {
      const updated = await restUploadMyProfilePicture({ file });
      setUser(updated);
      setProfilePhotoRefreshKey((k) => k + 1);
      setToastMessage("Profile photo updated.");
    } catch (err: unknown) {
      setProfilePhotoError(
        err instanceof Error ? err.message : "Unable to upload photo.",
      );
    } finally {
      setProfilePhotoUploading(false);
    }
  };

  const handleProfilePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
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

  const handleConnectStripe = async () => {
    if (!user?.cleaner_profile) return;
    const stripeState = getStripeSetupState(user.cleaner_profile);
    if (stripeState === "not_started") {
      redirectToUrl("/cleaner/onboarding");
      return;
    }
    setConnectLoading(true);
    setConnectError(null);
    try {
      const result = await restCreateConnectOnboardingLink({
        returnPath: "/cleaner/settings",
      });
      redirectToUrl(result.url);
    } catch (err: unknown) {
      setConnectError(
        err instanceof Error ? err.message : "Unable to open Stripe.",
      );
    } finally {
      setConnectLoading(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
        </span>
        <p className="text-sm text-muted">Loading settings&hellip;</p>
      </div>
    );
  }

  if (!user) return null;

  const cleanerProfile = user.cleaner_profile;
  const stripeState = cleanerProfile
    ? getStripeSetupState(cleanerProfile)
    : "not_started";
  const displayName =
    `${user.first_name ?? ""} ${user.last_name ?? ""}`.trim() || user.email;

  return (
    <div className="space-y-6">
      {toastMessage ? <Toast message={toastMessage} tone="success" /> : null}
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
      <CameraCaptureDialog
        isOpen={showCameraDialog}
        isBusy={profilePhotoUploading}
        title="Take your profile photo"
        description="Use the front camera for a quick profile photo."
        onCapture={handleCameraCapture}
        onCancel={() => setShowCameraDialog(false)}
      />

      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
          Settings
        </h1>
        <p className="mt-2 text-sm leading-6 text-muted">
          Manage your profile, payouts, and account preferences.
        </p>
      </div>

      <section className={CARD}>
        <div className="flex items-center gap-3">
          <div className={SECTION_ICON}>
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              className="h-4 w-4 text-teal dark:text-teal-bright"
            >
              <path d="M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z" />
              <path d="M2 12h2M20 12h2M12 2v2M12 20v2" />
            </svg>
          </div>
          <h2 className="text-sm font-semibold text-foreground">
            Profile photo
          </h2>
        </div>
        <div className="mt-5 flex flex-col items-center">
          {profilePictureSrc ? (
            <Image
              src={profilePictureSrc}
              alt={`${displayName} profile`}
              width={112}
              height={112}
              unoptimized
              className="h-28 w-28 rounded-full object-cover ring-1 ring-border"
            />
          ) : (
            <div className="flex h-28 w-28 items-center justify-center rounded-full bg-linear-to-br from-teal-light to-teal-bright text-3xl font-semibold text-white">
              {getMonogram(user)}
            </div>
          )}
          <div className="mt-3 flex items-center gap-3">
            <label className="cursor-pointer text-xs font-medium text-teal transition hover:text-teal-bright dark:text-teal-bright dark:hover:text-teal">
              {profilePhotoUploading ? "Uploading..." : "Upload photo"}
              <input
                type="file"
                accept="image/*"
                onChange={handleProfilePhotoChange}
                className="sr-only"
              />
            </label>
            <span className="text-[10px] text-border">|</span>
            <button
              type="button"
              onClick={handleTakePhotoClick}
              disabled={profilePhotoUploading}
              className="text-xs font-medium text-teal transition hover:text-teal-bright disabled:opacity-50 dark:text-teal-bright dark:hover:text-teal"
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
          {profilePhotoError ? (
            <div className="mt-3">
              <ErrorMessage message={profilePhotoError} />
            </div>
          ) : null}
        </div>
      </section>

      <form onSubmit={handleSubmit} className="space-y-6">
        <section className={CARD}>
          <div className="flex items-center gap-3">
            <div className={SECTION_ICON}>
              <svg
                aria-hidden="true"
                viewBox="0 0 20 20"
                fill="currentColor"
                className="h-4 w-4 text-teal dark:text-teal-bright"
              >
                <path
                  fillRule="evenodd"
                  d="M10 9a3 3 0 100-6 3 3 0 000 6zm-7 9a7 7 0 1114 0H3z"
                  clipRule="evenodd"
                />
              </svg>
            </div>
            <h2 className="text-sm font-semibold text-foreground">
              Personal details
            </h2>
          </div>

          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL}>First name</span>
              <input
                type="text"
                autoComplete="given-name"
                value={formState.firstName}
                onChange={handleInputChange("firstName")}
                className={INPUT}
              />
            </label>
            <label className="block">
              <span className={LABEL}>Last name</span>
              <input
                type="text"
                autoComplete="family-name"
                value={formState.lastName}
                onChange={handleInputChange("lastName")}
                className={INPUT}
              />
            </label>
          </div>

          <div className="mt-5 grid gap-5 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL}>Email</span>
              <input
                type="email"
                autoComplete="email"
                value={formState.email}
                onChange={handleInputChange("email")}
                className={INPUT}
              />
            </label>
            <label className="block">
              <span className={LABEL}>Phone number</span>
              <input
                type="tel"
                autoComplete="tel"
                value={formatUSPhoneDisplay(formState.phoneNumber)}
                onChange={(e) => {
                  const raw = e.target.value.replace(/\D/g, "");
                  setFormState((current) => ({
                    ...current,
                    phoneNumber: raw,
                  }));
                  setUpdateError(null);
                }}
                placeholder="(555) 123-4567"
                className={INPUT}
              />
            </label>
          </div>

          <div className="mt-5 grid gap-5 sm:grid-cols-[minmax(0,1fr)_200px]">
            <label className="block">
              <span className={LABEL}>Short bio</span>
              <textarea
                value={formState.bio}
                onChange={handleInputChange("bio")}
                rows={3}
                className={INPUT}
              />
            </label>
            <label className="block">
              <span className={LABEL}>Hourly rate (USD)</span>
              <input
                type="number"
                inputMode="decimal"
                min="1"
                step="0.01"
                value={formState.hourlyRateDollars}
                onChange={handleInputChange("hourlyRateDollars")}
                className={INPUT}
              />
              <p className="mt-1 text-xs text-muted">
                The public rate customers see.
              </p>
            </label>
          </div>
        </section>

        <section className={CARD}>
          <div className="flex items-center gap-3">
            <div className={SECTION_ICON}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 text-teal dark:text-teal-bright"
              >
                <path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z" />
              </svg>
            </div>
            <h2 className="text-sm font-semibold text-foreground">Security</h2>
          </div>
          <p className="mt-3 text-sm text-muted">
            Change your password. Leave blank to keep the current one.
          </p>
          <label className="mt-5 block max-w-sm">
            <span className={LABEL}>New password</span>
            <input
              type="password"
              autoComplete="new-password"
              value={formState.password}
              onChange={handleInputChange("password")}
              className={INPUT}
            />
          </label>
        </section>

        {updateError ? <ErrorMessage message={updateError} /> : null}

        <button
          type="submit"
          disabled={saving}
          className="inline-flex justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-6 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-[14rem]"
        >
          {saving ? "Saving..." : "Save changes"}
        </button>
      </form>

      {cleanerProfile ? (
        <section className={CARD}>
          <div className="flex items-center gap-3">
            <div className={SECTION_ICON}>
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4 text-teal dark:text-teal-bright"
              >
                <rect width="20" height="14" x="2" y="5" rx="2" />
                <path d="M2 10h20" />
              </svg>
            </div>
            <h2 className="text-sm font-semibold text-foreground">
              Stripe payouts
            </h2>
          </div>
          <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="mt-1 text-sm text-muted">
                {stripeState === "ready"
                  ? "Stripe is set up and ready to receive payouts."
                  : "Set up Stripe so Clara can process your payouts."}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] ${
                  stripeState === "ready"
                    ? "border-teal/20 bg-teal/10 text-teal dark:border-teal-bright/20 dark:bg-teal-bright/10 dark:text-teal-bright"
                    : "border-border bg-surface-alt text-muted"
                }`}
              >
                {getStripeStatusLabel(stripeState)}
              </span>
              <button
                type="button"
                onClick={handleConnectStripe}
                disabled={connectLoading}
                className="inline-flex rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-50"
              >
                {connectLoading
                  ? "Opening..."
                  : getStripeActionLabel(stripeState)}
              </button>
            </div>
          </div>
          {cleanerProfile.hourly_rate_cents ? (
            <p className="mt-3 text-sm text-muted">
              Current rate:{" "}
              {formatCurrency(
                cleanerProfile.hourly_rate_cents,
                cleanerProfile.currency ?? "USD",
              )}
              /hr
            </p>
          ) : null}
          {connectError ? (
            <div className="mt-3">
              <ErrorMessage message={connectError} />
            </div>
          ) : null}
        </section>
      ) : null}

      <DangerZoneCard
        title="Delete this account"
        description="This removes your account from the app. Logging in again can reactivate it."
        buttonLabel="Delete account"
        busyLabel="Deleting..."
        isBusy={deleting}
        errorMessage={deleteError}
        onAction={() => setShowDeleteDialog(true)}
      />

      <button
        type="button"
        onClick={() => {
          clearStoredAuth();
          startTransition(() => {
            router.push("/");
          });
        }}
        className="w-full py-3 text-center text-sm font-medium text-muted transition hover:text-foreground"
      >
        Log out
      </button>
    </div>
  );
}
