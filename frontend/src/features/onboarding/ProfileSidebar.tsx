"use client";

import { useEffect, useState } from "react";

import type { OnboardingProfile } from "@/features/onboarding/types";

type ProfileSidebarProps = {
  profile: OnboardingProfile;
  isSubmitting: boolean;
  onSubmitAccount: (
    password: string,
    passwordConfirmation: string,
    profilePatch: OnboardingProfile,
  ) => void;
};

const requiredFields: Array<keyof OnboardingProfile> = [
  "first_name",
  "last_name",
  "email",
  "phone",
];

type FieldConfig = {
  autoComplete?: string;
  inputMode?: "email" | "tel" | "text";
  key: keyof OnboardingProfile;
  label: string;
  type?: "email" | "tel" | "text";
};

const fieldConfigs: FieldConfig[] = [
  { key: "first_name", label: "First name", autoComplete: "given-name" },
  { key: "last_name", label: "Last name", autoComplete: "family-name" },
  {
    key: "email",
    label: "Email",
    type: "email",
    inputMode: "email",
    autoComplete: "email",
  },
  {
    key: "phone",
    label: "Phone",
    type: "tel",
    inputMode: "tel",
    autoComplete: "tel",
  },
];

export default function ProfileSidebar({
  profile,
  isSubmitting,
  onSubmitAccount,
}: ProfileSidebarProps) {
  const [draftProfile, setDraftProfile] = useState<OnboardingProfile>({});
  const [dirtyFields, setDirtyFields] = useState<
    Partial<Record<keyof OnboardingProfile, boolean>>
  >({});
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);

  useEffect(() => {
    setDraftProfile((prev) => {
      let changed = false;
      const next: OnboardingProfile = { ...prev };
      for (const field of fieldConfigs) {
        if (dirtyFields[field.key]) {
          continue;
        }
        const incomingValue = profile[field.key] ?? "";
        if ((next[field.key] ?? "") === incomingValue) {
          continue;
        }
        changed = true;
        if (incomingValue) {
          next[field.key] = incomingValue;
        } else {
          delete next[field.key];
        }
      }
      return changed ? next : prev;
    });
  }, [dirtyFields, profile]);

  const missingRequiredFields = requiredFields.filter((fieldName) => {
    const value = draftProfile[fieldName];
    return !value || !value.trim();
  });
  const isProfileComplete = missingRequiredFields.length === 0;
  const completedFieldCount =
    requiredFields.length - missingRequiredFields.length;

  const handleCreate = () => {
    setLocalError(null);
    const trimmedPassword = password.trim();
    const trimmedConfirmPassword = confirmPassword.trim();

    if (!trimmedPassword) {
      setLocalError("Please enter a password.");
      return;
    }
    if (trimmedPassword.length < 8) {
      setLocalError("Password must be at least 8 characters.");
      return;
    }
    if (trimmedPassword !== trimmedConfirmPassword) {
      setLocalError("Passwords do not match.");
      return;
    }
    onSubmitAccount(trimmedPassword, trimmedConfirmPassword, draftProfile);
  };

  return (
    <aside className="flex h-full min-h-0 flex-col bg-white">
      <div className="shrink-0 border-b border-stone-200 px-6 py-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
              Profile
            </p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
              Create account
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Clara prepares these account details from the conversation so
              customers only review, confirm, and create the account.
            </p>
          </div>
          <div className="rounded-full border border-stone-200 bg-stone-50 px-3 py-2 text-right">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              Completion
            </p>
            <p className="mt-1 text-base font-semibold text-slate-950">
              {completedFieldCount}/{requiredFields.length}
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-slate-500">
          For safety, type your password and confirmation below. Do not share it
          in chat or voice.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mb-5 rounded-[24px] border border-stone-200 bg-stone-50 p-4">
          <div
            aria-label="Profile completion"
            aria-valuemax={requiredFields.length}
            aria-valuemin={0}
            aria-valuenow={completedFieldCount}
            aria-valuetext={`${completedFieldCount} of ${requiredFields.length} fields completed`}
            className="h-2 rounded-full bg-white"
            role="progressbar"
          >
            <div
              className="h-full rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] transition-all"
              style={{
                width: `${(completedFieldCount / requiredFields.length) * 100}%`,
              }}
            />
          </div>
          <p className="mt-3 text-sm text-slate-600">
            Account details arrive from the live conversation and stay editable
            here. Cleaning needs come after the account is created.
          </p>
        </div>

        <div className="space-y-4">
          {fieldConfigs.map((fieldConfig) => {
            const value = draftProfile[fieldConfig.key] ?? "";
            const isRequired = requiredFields.includes(fieldConfig.key);
            return (
              <label key={fieldConfig.key} className="block">
                <span
                  className={[
                    "mb-1 block text-xs font-semibold uppercase tracking-[0.12em]",
                    "text-slate-500",
                  ].join(" ")}
                >
                  {fieldConfig.label}
                  {isRequired ? " *" : ""}
                </span>
                <input
                  autoComplete={fieldConfig.autoComplete}
                  inputMode={fieldConfig.inputMode}
                  type={fieldConfig.type ?? "text"}
                  value={value}
                  onChange={(event) => {
                    const nextValue = event.target.value;
                    setDraftProfile((prev) => ({
                      ...prev,
                      [fieldConfig.key]: nextValue,
                    }));
                    setDirtyFields((prev) => ({
                      ...prev,
                      [fieldConfig.key]: true,
                    }));
                  }}
                  className={[
                    "block w-full rounded-2xl border border-stone-200",
                    "bg-white px-4 py-3 text-sm text-slate-700 shadow-[0_10px_25px_rgba(15,34,39,0.04)]",
                  ].join(" ")}
                />
              </label>
            );
          })}
        </div>

        <div className="mt-6 space-y-3 rounded-[28px] border border-stone-200 bg-[linear-gradient(180deg,_#f8f5f0_0%,_#f4efe7_100%)] p-5">
          <p className="text-sm font-semibold text-slate-800">Set password</p>
          <label className="block">
            <span
              className={[
                "mb-1 block text-xs font-semibold uppercase tracking-[0.12em]",
                "text-slate-500",
              ].join(" ")}
            >
              Password
            </span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={[
                "block w-full rounded-2xl border border-stone-300 bg-white",
                "px-4 py-3 text-sm text-slate-800",
              ].join(" ")}
            />
          </label>
          <label className="block">
            <span
              className={[
                "mb-1 block text-xs font-semibold uppercase tracking-[0.12em]",
                "text-slate-500",
              ].join(" ")}
            >
              Confirm password
            </span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className={[
                "block w-full rounded-2xl border border-stone-300 bg-white",
                "px-4 py-3 text-sm text-slate-800",
              ].join(" ")}
            />
          </label>
        </div>
      </div>

      <div className="shrink-0 border-t border-stone-200 p-6">
        {missingRequiredFields.length > 0 ? (
          <p className="mb-3 text-xs text-amber-700">
            Missing: {missingRequiredFields.join(", ").replaceAll("_", " ")}
          </p>
        ) : null}
        {localError ? (
          <p className="mb-3 text-xs text-rose-700">{localError}</p>
        ) : null}
        <button
          type="button"
          onClick={handleCreate}
          disabled={!isProfileComplete || isSubmitting}
          className={[
            "w-full rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-4 py-3 text-sm font-semibold text-white",
            "hover:brightness-105 disabled:cursor-not-allowed disabled:bg-slate-300",
          ].join(" ")}
        >
          {isSubmitting ? "Creating account..." : "Create account"}
        </button>
      </div>
    </aside>
  );
}
