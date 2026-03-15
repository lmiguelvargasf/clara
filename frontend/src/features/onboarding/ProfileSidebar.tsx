"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import type { OnboardingProfile } from "@/features/onboarding/types";
import {
  PASSWORD_RULES,
  PasswordChecklist,
} from "@/features/shared/passwordRules";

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

function formatUSPhone(raw: string): string {
  const digits = raw.replace(/\D/g, "");
  const normalized = digits.startsWith("1") ? digits.slice(1) : digits;
  if (normalized.length === 0) return "";
  if (normalized.length <= 3) return `(${normalized}`;
  if (normalized.length <= 6)
    return `(${normalized.slice(0, 3)}) ${normalized.slice(3)}`;
  return `(${normalized.slice(0, 3)}) ${normalized.slice(3, 6)}-${normalized.slice(6, 10)}`;
}

function unformatPhone(formatted: string): string {
  return formatted.replace(/\D/g, "");
}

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
  const [revealedFields, setRevealedFields] = useState<
    Set<keyof OnboardingProfile>
  >(new Set());
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [localError, setLocalError] = useState<string | null>(null);
  const prevProfileRef = useRef<OnboardingProfile>({});

  useEffect(() => {
    setDraftProfile((prev) => {
      let changed = false;
      const next: OnboardingProfile = { ...prev };
      for (const field of fieldConfigs) {
        const incomingValue = profile[field.key] ?? "";
        const prevIncoming = prevProfileRef.current[field.key] ?? "";

        if (dirtyFields[field.key] && incomingValue === prevIncoming) continue;

        if ((next[field.key] ?? "") === incomingValue) continue;
        changed = true;
        if (incomingValue) {
          next[field.key] = incomingValue;
        } else {
          delete next[field.key];
        }
      }
      return changed ? next : prev;
    });

    const dirtyFieldsToClear: Array<keyof OnboardingProfile> = [];
    for (const field of fieldConfigs) {
      if (!dirtyFields[field.key]) continue;
      const incomingValue = profile[field.key] ?? "";
      const prevIncoming = prevProfileRef.current[field.key] ?? "";
      if (incomingValue !== prevIncoming) {
        dirtyFieldsToClear.push(field.key);
      }
    }
    if (dirtyFieldsToClear.length > 0) {
      setDirtyFields((prev) => {
        const next = { ...prev };
        for (const key of dirtyFieldsToClear) {
          delete next[key];
        }
        return next;
      });
    }

    const newRevealed = new Set(revealedFields);
    let didChange = false;
    for (const field of fieldConfigs) {
      const val = profile[field.key];
      const prevVal = prevProfileRef.current[field.key];
      if (val?.trim() && !prevVal?.trim() && !newRevealed.has(field.key)) {
        newRevealed.add(field.key);
        didChange = true;
      }
    }
    if (didChange) setRevealedFields(newRevealed);
    prevProfileRef.current = { ...profile };
  }, [dirtyFields, profile, revealedFields]);

  const missingRequiredFields = requiredFields.filter((fieldName) => {
    const value = draftProfile[fieldName];
    return !value || !value.trim();
  });
  const isProfileComplete = missingRequiredFields.length === 0;
  const completedFieldCount =
    requiredFields.length - missingRequiredFields.length;

  const visibleFields = fieldConfigs.filter(
    (f) =>
      revealedFields.has(f.key) ||
      dirtyFields[f.key] ||
      (draftProfile[f.key] && draftProfile[f.key]?.trim()),
  );
  const hasAnyField = visibleFields.length > 0;
  const hasHiddenFields = visibleFields.length < fieldConfigs.length;

  const handleFillManually = () => {
    const next = new Set(revealedFields);
    for (const field of fieldConfigs) {
      next.add(field.key);
    }
    setRevealedFields(next);
  };

  const [passwordFocused, setPasswordFocused] = useState(false);
  const [confirmPasswordError, setConfirmPasswordError] = useState<
    string | null
  >(null);
  const normalizedPassword = password.trim();
  const showPasswordHints = passwordFocused || normalizedPassword.length > 0;

  const handleConfirmPasswordBlur = () => {
    const trimmedConfirm = confirmPassword.trim();
    if (!trimmedConfirm) return;
    if (trimmedConfirm !== password.trim()) {
      setConfirmPasswordError("Passwords do not match.");
    } else {
      setConfirmPasswordError(null);
    }
  };

  const handleCreate = () => {
    setLocalError(null);
    const trimmedPassword = password.trim();
    const trimmedConfirmPassword = confirmPassword.trim();

    if (!trimmedPassword) {
      setLocalError("Please enter a password.");
      return;
    }
    const failing = PASSWORD_RULES.filter((r) => !r.test(trimmedPassword));
    if (failing.length > 0) {
      setLocalError("Password does not meet all requirements.");
      return;
    }
    if (trimmedPassword !== trimmedConfirmPassword) {
      setConfirmPasswordError("Passwords do not match.");
      return;
    }
    onSubmitAccount(trimmedPassword, trimmedConfirmPassword, draftProfile);
  };

  return (
    <aside className="flex h-full min-h-0 flex-col bg-surface">
      <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <AnimatePresence initial={false}>
          {!hasAnyField ? (
            <motion.div
              key="waiting"
              className="flex flex-col items-center gap-3 py-12 text-center"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.3 }}
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-full border border-border bg-surface-alt">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-5 w-5 text-muted-foreground"
                >
                  <rect x="7" y="2" width="6" height="10" rx="3" />
                  <path d="M4 9a6 6 0 0012 0h-1.5a4.5 4.5 0 01-9 0H4z" />
                  <rect x="9.25" y="15" width="1.5" height="3" rx="0.75" />
                </svg>
              </div>
              <p className="text-sm text-muted">
                Start talking — your cleaning profile builds itself as Clara
                listens.
              </p>
              <button
                type="button"
                onClick={handleFillManually}
                className="mt-2 text-sm font-medium text-teal underline decoration-teal/40 underline-offset-2 transition hover:decoration-teal dark:text-teal-bright dark:decoration-teal-bright/40 dark:hover:decoration-teal-bright"
              >
                Fill manually
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>

        <div className="space-y-3">
          <AnimatePresence initial={false}>
            {visibleFields.map((fieldConfig) => {
              const value = draftProfile[fieldConfig.key] ?? "";
              const isRequired = requiredFields.includes(fieldConfig.key);
              return (
                <motion.label
                  key={fieldConfig.key}
                  className="block"
                  initial={{ opacity: 0, y: 16, height: 0 }}
                  animate={{ opacity: 1, y: 0, height: "auto" }}
                  transition={{
                    duration: 0.4,
                    ease: "easeOut",
                  }}
                  layout
                >
                  <span className="mb-1 block text-xs font-semibold tracking-[0.12em] uppercase text-muted">
                    {fieldConfig.label}
                    {isRequired ? " *" : ""}
                  </span>
                  <input
                    autoComplete={fieldConfig.autoComplete}
                    inputMode={fieldConfig.inputMode}
                    type={fieldConfig.type ?? "text"}
                    value={
                      fieldConfig.key === "phone" ? formatUSPhone(value) : value
                    }
                    onChange={(event) => {
                      const raw = event.target.value;
                      const nextValue =
                        fieldConfig.key === "phone" ? unformatPhone(raw) : raw;
                      setDraftProfile((prev) => ({
                        ...prev,
                        [fieldConfig.key]: nextValue,
                      }));
                      setDirtyFields((prev) => ({
                        ...prev,
                        [fieldConfig.key]: true,
                      }));
                    }}
                    className="block w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-foreground shadow-sm transition focus:border-teal/40 focus:shadow-[0_0_0_2px_var(--teal-glow)] focus:outline-none"
                  />
                </motion.label>
              );
            })}
          </AnimatePresence>

          {hasAnyField && hasHiddenFields ? (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.3, delay: 0.1 }}
              className="pt-2"
            >
              <button
                type="button"
                onClick={handleFillManually}
                className="text-sm font-medium text-teal underline decoration-teal/40 underline-offset-2 transition hover:decoration-teal dark:text-teal-bright dark:decoration-teal-bright/40 dark:hover:decoration-teal-bright"
              >
                Fill remaining fields manually
              </button>
            </motion.div>
          ) : null}
        </div>

        <AnimatePresence>
          {hasAnyField ? (
            <motion.div
              key="password-section"
              className="mt-5 space-y-3 rounded-2xl border border-border bg-surface-alt p-4"
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4, delay: 0.2 }}
            >
              <p className="text-sm font-semibold">Set password</p>
              <p className="text-xs text-muted">
                Type your password here — do not share it by voice.
              </p>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold tracking-[0.12em] uppercase text-muted">
                  Password
                </span>
                <input
                  type="password"
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onFocus={() => setPasswordFocused(true)}
                  onBlur={() => setPasswordFocused(false)}
                  className="block w-full rounded-xl border border-border bg-surface px-4 py-2.5 text-sm text-foreground shadow-sm transition focus:border-teal/40 focus:shadow-[0_0_0_2px_var(--teal-glow)] focus:outline-none"
                />
                {showPasswordHints ? (
                  <PasswordChecklist password={normalizedPassword} />
                ) : null}
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold tracking-[0.12em] uppercase text-muted">
                  Confirm password
                </span>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(event) => {
                    setConfirmPassword(event.target.value);
                    if (confirmPasswordError) setConfirmPasswordError(null);
                  }}
                  onBlur={handleConfirmPasswordBlur}
                  aria-invalid={!!confirmPasswordError}
                  className={`block w-full rounded-xl border bg-surface px-4 py-2.5 text-sm text-foreground shadow-sm transition focus:outline-none ${
                    confirmPasswordError
                      ? "border-rose-500 focus:border-rose-500 focus:shadow-[0_0_0_2px_rgba(244,63,94,0.25)]"
                      : "border-border focus:border-teal/40 focus:shadow-[0_0_0_2px_var(--teal-glow)]"
                  }`}
                />
                {confirmPasswordError ? (
                  <p className="mt-2 text-sm text-rose-500 dark:text-rose-400">
                    {confirmPasswordError}
                  </p>
                ) : null}
              </label>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      <div className="shrink-0 border-t border-border p-5">
        {localError ? (
          <p className="mb-3 text-xs text-rose-600 dark:text-rose-400">
            {localError}
          </p>
        ) : null}
        <button
          type="button"
          onClick={handleCreate}
          disabled={!isProfileComplete || isSubmitting}
          className="w-full rounded-full bg-gradient-to-r from-teal-light to-teal-bright px-4 py-3 text-sm font-semibold text-white shadow-[0_8px_20px_var(--teal-glow)] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
        >
          {isSubmitting
            ? "Creating account..."
            : isProfileComplete
              ? "Create account"
              : `Create account (${completedFieldCount}/${requiredFields.length})`}
        </button>
      </div>
    </aside>
  );
}
