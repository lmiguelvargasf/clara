"use client";

import { motion } from "motion/react";
import Image from "next/image";
import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useRef, useState } from "react";

import {
  CameraCaptureDialog,
  ConfirmDialog,
  ErrorMessage,
  Toast,
} from "@/components/ui";
import CustomerSavedAddressesSection from "@/features/addresses/CustomerSavedAddressesSection.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import CustomerBookingsSection from "@/features/bookings/CustomerBookingsSection.client";
import { fadeUp, staggerContainer } from "@/lib/motionVariants";
import {
  clearStoredAuth,
  restGetMe,
  restSoftDeleteMe,
  restUpdateMe,
  restUploadMyProfilePicture,
  type User,
} from "@/lib/restClient";

const CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur sm:p-6 dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";
const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const INPUT =
  "mt-2 block w-full rounded-xl border border-border bg-surface-alt/80 px-4 py-3 text-sm text-foreground outline-none transition focus:border-teal/60 focus:ring-1 focus:ring-teal/30 focus:shadow-[0_0_0_4px_rgba(20,100,93,0.08)] dark:focus:shadow-[0_0_0_4px_rgba(45,212,191,0.08)]";

type FormState = {
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  phoneNumber: string;
};

const initialFormState: FormState = {
  email: "",
  firstName: "",
  lastName: "",
  password: "",
  phoneNumber: "",
};

function buildFormState(user: User): FormState {
  return {
    email: user.email ?? "",
    firstName: user.first_name ?? "",
    lastName: user.last_name ?? "",
    password: "",
    phoneNumber: user.phone_number ?? "",
  };
}

function getDisplayName(user: User | null, form: FormState): string {
  return `${form.firstName || user?.first_name || ""} ${form.lastName || user?.last_name || ""}`.trim();
}

function getMonogram(user: User | null, form: FormState): string {
  const name = getDisplayName(user, form);
  if (name) {
    return name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }
  return (form.email || user?.email)?.[0]?.toUpperCase() ?? "C";
}

function useToast() {
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (!message) return;
    const t = window.setTimeout(() => setMessage(null), 3000);
    return () => window.clearTimeout(t);
  }, [message]);
  return { message, show: setMessage };
}

export default function ProfilePage() {
  const { isReady, userId } = useAuthSession();
  const takePhotoRef = useRef<HTMLInputElement>(null);
  const [user, setUser] = useState<User | null>(null);
  const [formState, setFormState] = useState<FormState>(initialFormState);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const [photoRefreshKey, setPhotoRefreshKey] = useState(0);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [showCamera, setShowCamera] = useState(false);
  const [showDeleteDialog, setShowDeleteDialog] = useState(false);
  const toast = useToast();

  useEffect(() => {
    if (!isReady || !userId) {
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
      .then((res) => {
        if (!active) return;
        setUser(res);
        setFormState(buildFormState(res));
      })
      .catch((err: unknown) => {
        if (!active) return;
        setErrorMessage(
          err instanceof Error ? err.message : "Unable to load your profile.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isReady, userId]);

  const handleChange =
    (field: keyof FormState) =>
    (e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFormState((c) => ({ ...c, [field]: e.target.value }));
      toast.show(null);
    };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!user) return;
    setSaving(true);
    setUpdateError(null);
    try {
      const updated = await restUpdateMe({
        email: formState.email,
        firstName: formState.firstName,
        lastName: formState.lastName,
        ...(formState.phoneNumber.trim()
          ? { phoneNumber: formState.phoneNumber.trim() }
          : {}),
        ...(formState.password ? { password: formState.password } : {}),
      });
      setUser(updated);
      setFormState(buildFormState(updated));
      toast.show("Account updated.");
    } catch (err: unknown) {
      setUpdateError(err instanceof Error ? err.message : "Update failed.");
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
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

  const uploadPhoto = async (file: File) => {
    setPhotoUploading(true);
    setPhotoError(null);
    try {
      const updated = await restUploadMyProfilePicture({ file });
      setUser(updated);
      setPhotoRefreshKey((c) => c + 1);
      toast.show("Profile photo updated.");
    } catch (err: unknown) {
      setPhotoError(
        err instanceof Error ? err.message : "Unable to upload profile photo.",
      );
    } finally {
      setPhotoUploading(false);
    }
  };

  const handlePhotoChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) await uploadPhoto(file);
  };

  const handleTakePhoto = () => {
    setPhotoError(null);
    if (
      typeof navigator !== "undefined" &&
      typeof navigator.mediaDevices?.getUserMedia === "function"
    ) {
      setShowCamera(true);
      return;
    }
    takePhotoRef.current?.click();
  };

  const {
    errorMessage: picLoadError,
    imageUrl: picSrc,
    loading: picLoading,
  } = useProfilePicture({
    enabled: Boolean(user?.profile_picture_url && userId),
    refreshKey: photoRefreshKey,
  });

  const displayName = getDisplayName(user, formState);

  if (!isReady || loading) {
    return (
      <div className="space-y-6">
        <div className="flex items-start gap-5">
          <div className="skeleton h-18 w-18 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <div className="skeleton h-3 w-16" />
            <div className="skeleton h-7 w-48" />
            <div className="skeleton h-4 w-40" />
          </div>
        </div>
        <div className={`${CARD} space-y-4`}>
          <div className="skeleton h-3 w-24" />
          <div className="skeleton h-6 w-48" />
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <div className="skeleton h-3 w-16" />
              <div className="skeleton h-10 w-full rounded-xl" />
            </div>
            <div className="space-y-2">
              <div className="skeleton h-3 w-16" />
              <div className="skeleton h-10 w-full rounded-xl" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (errorMessage) {
    return (
      <section className={CARD}>
        <ErrorMessage message={errorMessage} />
      </section>
    );
  }

  if (!user) return null;

  return (
    <motion.div
      className="space-y-6"
      variants={staggerContainer}
      initial="hidden"
      animate="visible"
    >
      {toast.message ? <Toast message={toast.message} tone="success" /> : null}
      <ConfirmDialog
        isOpen={showDeleteDialog}
        title="Delete account?"
        description="This will remove your account from the app. You can reactivate by logging in again."
        confirmLabel="Delete account"
        confirmTone="danger"
        isBusy={deleting}
        onConfirm={handleDelete}
        onCancel={() => setShowDeleteDialog(false)}
      />
      <CameraCaptureDialog
        isOpen={showCamera}
        isBusy={photoUploading}
        title="Take your profile photo"
        description="Use the front camera for a quick profile photo."
        onCapture={async (file) => {
          setShowCamera(false);
          await uploadPhoto(file);
        }}
        onCancel={() => setShowCamera(false)}
      />

      <motion.div
        variants={fadeUp}
        transition={{ duration: 0.35 }}
        className="flex flex-col gap-5 sm:flex-row sm:items-start"
      >
        {picSrc ? (
          <Image
            src={picSrc}
            alt={`${displayName || user.email} profile`}
            width={72}
            height={72}
            unoptimized
            className="h-18 w-18 rounded-2xl object-cover shadow-[0_14px_30px_rgba(15,118,110,0.15)] transition-shadow hover:ring-2 hover:ring-teal/30 hover:shadow-[0_18px_40px_rgba(15,118,110,0.22)]"
          />
        ) : (
          <div className="flex h-18 w-18 items-center justify-center rounded-2xl bg-linear-to-br from-teal-light to-teal-bright text-xl font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-shadow hover:ring-2 hover:ring-teal/30 hover:shadow-[0_18px_40px_rgba(15,118,110,0.22)]">
            {getMonogram(user, formState)}
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Account
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            {displayName || user.email}
          </h1>
          <p className="mt-1 text-sm text-muted">{user.email}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <label className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-4 py-2 text-sm font-semibold text-white transition hover:brightness-110">
              {photoUploading ? "Uploading..." : "Upload photo"}
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoChange}
                className="sr-only"
              />
            </label>
            <button
              type="button"
              onClick={handleTakePhoto}
              disabled={photoUploading}
              className="inline-flex items-center justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-50"
            >
              Take photo
            </button>
            <input
              ref={takePhotoRef}
              type="file"
              accept="image/*"
              capture="user"
              onChange={handlePhotoChange}
              className="sr-only"
              tabIndex={-1}
              aria-hidden="true"
            />
          </div>
          {photoUploading || picLoading ? (
            <p className="mt-2 text-xs text-muted">Updating your photo...</p>
          ) : null}
          {photoError || picLoadError ? (
            <div className="mt-2">
              <ErrorMessage message={photoError ?? picLoadError ?? ""} />
            </div>
          ) : null}
        </div>
      </motion.div>

      <motion.form
        variants={fadeUp}
        transition={{ duration: 0.35 }}
        onSubmit={handleSubmit}
        className="space-y-6"
      >
        <section className={CARD}>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Profile details
          </p>
          <h2 className="mt-2 text-xl font-semibold tracking-tight text-foreground">
            Keep the essentials current
          </h2>

          <div className="mt-6 grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL}>First name</span>
              <input
                type="text"
                autoComplete="given-name"
                value={formState.firstName}
                onChange={handleChange("firstName")}
                className={INPUT}
              />
            </label>
            <label className="block">
              <span className={LABEL}>Last name</span>
              <input
                type="text"
                autoComplete="family-name"
                value={formState.lastName}
                onChange={handleChange("lastName")}
                className={INPUT}
              />
            </label>
          </div>

          <div className="mt-6 border-t border-border pt-6">
            <p className={LABEL}>Contact</p>
            <div className="mt-4 grid gap-4">
              <label className="block">
                <span className={LABEL}>Email</span>
                <input
                  type="email"
                  autoComplete="email"
                  value={formState.email}
                  onChange={handleChange("email")}
                  className={INPUT}
                />
              </label>
              <label className="block">
                <span className={LABEL}>Phone number</span>
                <input
                  type="tel"
                  autoComplete="tel"
                  value={formState.phoneNumber}
                  onChange={handleChange("phoneNumber")}
                  className={INPUT}
                />
              </label>
            </div>
          </div>

          <div className="mt-6 border-t border-border pt-6">
            <p className={LABEL}>Security</p>
            <label className="mt-4 block">
              <span className={LABEL}>New password</span>
              <input
                type="password"
                autoComplete="new-password"
                value={formState.password}
                onChange={handleChange("password")}
                className={INPUT}
              />
              <p className="mt-1.5 text-xs text-muted">
                Leave blank to keep the current password.
              </p>
            </label>
          </div>

          {updateError ? (
            <div className="mt-5">
              <ErrorMessage message={updateError} />
            </div>
          ) : null}

          <div className="mt-6 border-t border-border pt-6">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto"
            >
              {saving ? "Saving..." : "Save changes"}
            </button>
          </div>
        </section>
      </motion.form>

      <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
        <CustomerBookingsSection limit={3} showViewAllLink={true} />
      </motion.div>

      <motion.div variants={fadeUp} transition={{ duration: 0.35 }}>
        <CustomerSavedAddressesSection />
      </motion.div>

      <motion.section
        variants={fadeUp}
        transition={{ duration: 0.35 }}
        className="rounded-2xl border border-red-200 bg-red-50/60 p-5 dark:border-red-500/20 dark:bg-red-500/5"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-red-100 dark:bg-red-500/10">
            <svg
              aria-hidden="true"
              className="h-4 w-4 text-red-500"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z" />
              <path d="M12 9v4M12 17h.01" />
            </svg>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-red-500">
            Danger zone
          </p>
        </div>
        <h2 className="mt-3 text-xl font-semibold tracking-tight text-foreground">
          Delete this account
        </h2>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-muted">
          This removes your account from the app. Logging in again can
          reactivate it.
        </p>
        {deleteError ? (
          <div className="mt-4">
            <ErrorMessage message={deleteError} />
          </div>
        ) : null}
        <button
          type="button"
          onClick={() => setShowDeleteDialog(true)}
          disabled={deleting}
          className="mt-4 inline-flex justify-center rounded-xl border border-red-200 bg-surface px-5 py-3 text-sm font-semibold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-red-500/30 dark:hover:bg-red-500/10"
        >
          {deleting ? "Deleting..." : "Delete account"}
        </button>
      </motion.section>
    </motion.div>
  );
}
