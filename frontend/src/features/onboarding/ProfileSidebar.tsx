"use client";

import { useEffect, useMemo, useState } from "react";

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
  key: keyof OnboardingProfile;
  label: string;
};

const fieldConfigs: FieldConfig[] = [
  { key: "first_name", label: "👤 First name" },
  { key: "last_name", label: "👤 Last name" },
  { key: "email", label: "📧 Email" },
  { key: "phone", label: "📞 Phone" },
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

  const missingRequiredFields = useMemo(
    () =>
      requiredFields.filter((fieldName) => {
        const value = draftProfile[fieldName];
        return !value || !value.trim();
      }),
    [draftProfile],
  );

  const isProfileComplete = missingRequiredFields.length === 0;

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
      <div className="shrink-0 border-b border-slate-200 px-6 py-5">
        <h2 className="text-lg font-semibold text-slate-900">Create account</h2>
        <p className="mt-1 text-sm text-slate-600">
          Clara fills this profile from the conversation.
        </p>
        <p className="mt-2 text-xs text-slate-500">
          For safety, type your password and confirmation below. Do not share it
          in chat or voice.
        </p>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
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
                    "block w-full rounded-lg border border-slate-200",
                    "bg-white px-3 py-2 text-sm text-slate-700",
                  ].join(" ")}
                />
              </label>
            );
          })}
        </div>

        <div className="mt-6 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <p className="text-sm font-semibold text-slate-800">Set password</p>
          <label className="block">
            <span
              className={[
                "mb-1 block text-xs font-semibold uppercase tracking-[0.12em]",
                "text-slate-500",
              ].join(" ")}
            >
              🔒 Password
            </span>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className={[
                "block w-full rounded-lg border border-slate-300 bg-white",
                "px-3 py-2 text-sm text-slate-800",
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
              🔐 Confirm password
            </span>
            <input
              type="password"
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className={[
                "block w-full rounded-lg border border-slate-300 bg-white",
                "px-3 py-2 text-sm text-slate-800",
              ].join(" ")}
            />
          </label>
        </div>
      </div>

      <div className="shrink-0 border-t border-slate-200 p-6">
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
            "w-full rounded-xl bg-teal-600 px-4 py-3 text-sm font-semibold text-white",
            "hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300",
          ].join(" ")}
        >
          {isSubmitting ? "Creating account..." : "Create account"}
        </button>
      </div>
    </aside>
  );
}
