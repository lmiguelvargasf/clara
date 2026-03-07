"use client";

import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useState } from "react";

import { ConfirmDialog, ErrorMessage, Toast } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import {
  clearStoredAuth,
  type RestUserType,
  restGetMe,
  restSoftDeleteMe,
  restUpdateMe,
  type User,
} from "@/lib/restClient";

type FormState = {
  bio: string;
  email: string;
  firstName: string;
  lastName: string;
  password: string;
  phoneNumber: string;
};

type CompletionItem = {
  isComplete: boolean;
  label: string;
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
  lastName: "",
  password: "",
  phoneNumber: "",
};

function buildFormState(user: User): FormState {
  return {
    bio: user.bio ?? "",
    email: user.email ?? "",
    firstName: user.first_name ?? "",
    lastName: user.last_name ?? "",
    password: "",
    phoneNumber: user.phone_number ?? "",
  };
}

function getCompletionItems(
  userType: RestUserType | null,
  formState: FormState,
): CompletionItem[] {
  const items: CompletionItem[] = [
    {
      label: "First name",
      isComplete: formState.firstName.trim().length > 0,
    },
    {
      label: "Last name",
      isComplete: formState.lastName.trim().length > 0,
    },
    {
      label: "Email",
      isComplete: formState.email.trim().length > 0,
    },
    {
      label: "Phone number",
      isComplete: formState.phoneNumber.trim().length > 0,
    },
  ];

  if (userType === "cleaner") {
    items.push({
      label: "Short bio",
      isComplete: formState.bio.trim().length > 0,
    });
  }

  return items;
}

function getRoleTitle(userType: RestUserType | null): string {
  if (userType === "cleaner") {
    return "Cleaner account";
  }
  if (userType === "admin") {
    return "Admin account";
  }
  return "Customer account";
}

function getCleanerStatusCopy(user: User | null): string | null {
  if (user?.user_type !== "cleaner") {
    return null;
  }

  const status = user.cleaner_profile?.background_check_status ?? "pending";
  if (status === "verified") {
    return "Application approved";
  }
  if (status === "rejected") {
    return "Application needs follow-up";
  }
  return "Application under review";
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
  const { isReady, userId } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [formState, setFormState] = useState<FormState>(initialFormState);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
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

    try {
      const updatedUser = await restUpdateMe({
        email: formState.email,
        firstName: formState.firstName,
        lastName: formState.lastName,
        phoneNumber: formState.phoneNumber,
        ...(formState.password ? { password: formState.password } : {}),
        ...(user.user_type === "cleaner" ? { bio: formState.bio } : {}),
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

  const completionItems = getCompletionItems(
    user?.user_type ?? null,
    formState,
  );
  const completedCount = completionItems.filter(
    (item) => item.isComplete,
  ).length;
  const missingCount = completionItems.length - completedCount;
  const cleanerStatusCopy = getCleanerStatusCopy(user);
  const displayName = `${formState.firstName} ${formState.lastName}`.trim();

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

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      {toastMessage ? <Toast message={toastMessage} tone="success" /> : null}
      {confirmDialog}

      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-7xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Account
          </p>
          <div className="mt-4 flex flex-wrap items-start justify-between gap-6">
            <div className="max-w-3xl space-y-3">
              <h1 className="font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
                {displayName || "Complete your Clara account"}
              </h1>
              <p className="text-base leading-7 text-slate-600">
                {user
                  ? `Signed in as ${user.email}. Keep your details current so Clara always has the right context.`
                  : "Profile, booking, and cleaner status all live behind this account surface."}
              </p>
            </div>

            <div className="rounded-[28px] border border-stone-200 bg-white px-5 py-4 text-right shadow-[0_14px_35px_rgba(15,34,39,0.06)]">
              <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
                Completion
              </p>
              <p className="mt-2 text-2xl font-semibold text-slate-950">
                {completedCount}/{completionItems.length}
              </p>
              <p className="mt-2 text-xs text-slate-500">
                {missingCount === 0
                  ? "Account details look complete."
                  : `${missingCount} detail${missingCount === 1 ? "" : "s"} still missing.`}
              </p>
            </div>
          </div>

          <div className="mt-5 flex flex-wrap gap-3">
            <span className="rounded-full border border-stone-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700">
              {getRoleTitle(user?.user_type ?? null)}
            </span>
            {cleanerStatusCopy ? (
              <span className="rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800">
                {cleanerStatusCopy}
              </span>
            ) : null}
          </div>
        </section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
          <div className="space-y-6">
            {!isReady || loading ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <p className="text-sm text-slate-600">
                  Loading your account...
                </p>
              </section>
            ) : null}

            {isReady && !userId ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Sign in to manage your account
                </h2>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  You need to be logged in to edit profile details, review
                  completion, or reach the booking and cleaner account areas.
                </p>
              </section>
            ) : null}

            {errorMessage ? (
              <section className="rounded-[32px] border border-rose-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <ErrorMessage message={errorMessage} />
              </section>
            ) : null}

            {isReady && user && !loading && !errorMessage ? (
              <>
                <form onSubmit={handleSubmit} className="space-y-6">
                  <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                    <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
                      Personal info
                    </p>
                    <div className="mt-5 grid gap-5 sm:grid-cols-2">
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
                  </section>

                  <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                    <p className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-500">
                      Contact and security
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

                      {user.user_type === "cleaner" ? (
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
                      ) : null}

                      <label className="block">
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
                      <div className="mt-5">
                        <ErrorMessage message={updateError} />
                      </div>
                    ) : null}

                    <div className="mt-6">
                      <button
                        type="submit"
                        disabled={saving}
                        className="inline-flex min-w-[14rem] justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {saving ? "Saving..." : "Save account changes"}
                      </button>
                    </div>
                  </section>
                </form>

                <section className="rounded-[32px] border border-red-200 bg-[linear-gradient(180deg,_#fff8f7_0%,_#fff4f2_100%)] p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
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

          <aside className="space-y-6">
            <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-slate-500">
                Completion checklist
              </p>
              <div className="mt-5 space-y-3">
                {completionItems.map((item) => (
                  <div
                    key={item.label}
                    className="flex items-center justify-between rounded-2xl border border-stone-200 bg-white px-4 py-3"
                  >
                    <p className="text-sm font-medium text-slate-700">
                      {item.label}
                    </p>
                    <span
                      className={`inline-flex h-3 w-3 rounded-full ${
                        item.isComplete ? "bg-teal-600" : "bg-stone-300"
                      }`}
                    />
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-[30px] border border-stone-200 bg-[linear-gradient(180deg,_#f8f5f0_0%,_#f4efe7_100%)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                {user?.user_type === "cleaner"
                  ? "Cleaner context"
                  : "Customer context"}
              </p>
              <h2 className="mt-3 text-2xl font-semibold tracking-tight text-slate-950">
                {user?.user_type === "cleaner"
                  ? "Keep your cleaner profile review-ready."
                  : "Keep the account booking-ready."}
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                {user?.user_type === "cleaner"
                  ? "Application review stays separate from identity documents here. Use this page for contact updates, your bio, and cleaner account readiness."
                  : "This page is where Clara account details stay current before the richer booking workflow arrives."}
              </p>
            </section>

            <AccountActionCluster logoutRedirectHref="/" />
          </aside>
        </div>
      </main>
    </div>
  );
}
