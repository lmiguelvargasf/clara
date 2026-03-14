"use client";

import { AnimatePresence, motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import ThemeToggle from "@/features/onboarding/ThemeToggle";
import {
  getPostAuthRedirect,
  getStoredUserType,
  RestRequestError,
  restApplyCleaner,
  restCheckEmailAvailability,
  restGetMe,
  storeAuthSession,
} from "@/lib/restClient";

type StepKey = "account" | "identity" | "review";

type FormState = {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  password: string;
  passwordConfirmation: string;
  identityDocumentNumber: string;
  identityDocumentPicture: File | null;
  backgroundCheckConsent: boolean;
};

type FieldName = keyof FormState;
type FieldErrors = Partial<Record<FieldName, string>>;

const ALLOWED_IMAGE_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const IDENTITY_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;

const PASSWORD_RULES = [
  {
    key: "length",
    label: "At least 8 characters",
    test: (p: string) => p.length >= 8,
  },
  {
    key: "uppercase",
    label: "One uppercase letter",
    test: (p: string) => /[A-Z]/.test(p),
  },
  {
    key: "lowercase",
    label: "One lowercase letter",
    test: (p: string) => /[a-z]/.test(p),
  },
  {
    key: "number",
    label: "One number",
    test: (p: string) => /[0-9]/.test(p),
  },
  {
    key: "special",
    label: "One special character",
    test: (p: string) => /[^A-Za-z0-9]/.test(p),
  },
] as const;

const steps: Array<{
  key: StepKey;
  label: string;
  title: string;
  description: string;
}> = [
  {
    key: "account",
    label: "Account",
    title: "Create your account",
    description: "Enter the details you\u2019ll use to sign in to Clara.",
  },
  {
    key: "identity",
    label: "Identity",
    title: "Verify your identity",
    description: "Upload your document so we can review your application.",
  },
  {
    key: "review",
    label: "Review",
    title: "Review and submit",
    description: "Double-check everything before we begin the review.",
  },
];

const initialFormState: FormState = {
  firstName: "",
  lastName: "",
  email: "",
  phoneNumber: "",
  password: "",
  passwordConfirmation: "",
  identityDocumentNumber: "",
  identityDocumentPicture: null,
  backgroundCheckConsent: false,
};

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

function normalizePassword(value: string): string {
  return value.trim();
}

function validateAccountStep(form: FormState): FieldErrors {
  const errors: FieldErrors = {};
  const password = normalizePassword(form.password);
  const passwordConfirmation = normalizePassword(form.passwordConfirmation);

  if (!form.firstName.trim()) {
    errors.firstName = "First name is required.";
  }
  if (!form.lastName.trim()) {
    errors.lastName = "Last name is required.";
  }
  if (!form.email.trim()) {
    errors.email = "Email is required.";
  } else if (!form.email.includes("@")) {
    errors.email = "Enter a valid email address.";
  }
  if (!form.phoneNumber.trim()) {
    errors.phoneNumber = "Phone number is required.";
  }
  if (!password) {
    errors.password = "Password is required.";
  } else {
    const failing = PASSWORD_RULES.filter((r) => !r.test(password));
    if (failing.length > 0) {
      errors.password = "Password does not meet all requirements.";
    }
  }
  if (!passwordConfirmation) {
    errors.passwordConfirmation = "Please confirm your password.";
  } else if (passwordConfirmation !== password) {
    errors.passwordConfirmation = "Passwords do not match.";
  }
  return errors;
}

function validateIdentityStep(form: FormState): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.identityDocumentNumber.trim()) {
    errors.identityDocumentNumber = "Identity document number is required.";
  }
  const pictureError = validateImageFile(form.identityDocumentPicture, {
    fieldLabel: "Identity document image",
    maxBytes: IDENTITY_DOCUMENT_MAX_BYTES,
    required: true,
  });
  if (pictureError) {
    errors.identityDocumentPicture = pictureError;
  }
  if (!form.backgroundCheckConsent) {
    errors.backgroundCheckConsent =
      "You must consent to verification and background review.";
  }
  return errors;
}

function formatMaxMegabytes(maxBytes: number): string {
  return `${Math.round(maxBytes / (1024 * 1024))} MB`;
}

function validateImageFile(
  file: File | null,
  options: { fieldLabel: string; maxBytes: number; required: boolean },
): string | null {
  if (!file) {
    return options.required ? `${options.fieldLabel} is required.` : null;
  }
  if (!ALLOWED_IMAGE_CONTENT_TYPES.has(file.type)) {
    return "Uploads must be JPEG, PNG, or WebP images.";
  }
  if (file.size > options.maxBytes) {
    return `${options.fieldLabel} must be ${formatMaxMegabytes(options.maxBytes)} or smaller.`;
  }
  return null;
}

function hasErrors(errors: FieldErrors): boolean {
  return Object.keys(errors).length > 0;
}

function mergeErrors(...errorSets: FieldErrors[]): FieldErrors {
  const merged: FieldErrors = {};
  for (const errorSet of errorSets) {
    for (const [key, value] of Object.entries(errorSet)) {
      if (!value) continue;
      merged[key as FieldName] = value;
    }
  }
  return merged;
}

type ReviewRow = { label: string; value: string; uploaded?: boolean };

function buildReviewRows(form: FormState): ReviewRow[] {
  return [
    {
      label: "Full name",
      value: `${form.firstName} ${form.lastName}`.trim(),
    },
    { label: "Email", value: form.email },
    { label: "Phone", value: form.phoneNumber },
    { label: "Identity number", value: form.identityDocumentNumber },
    {
      label: "Identity document",
      value: form.identityDocumentPicture ? "Uploaded" : "Not attached",
      uploaded: !!form.identityDocumentPicture,
    },
  ];
}

// ---------------------------------------------------------------------------
// Sub-components
// ---------------------------------------------------------------------------

function FieldError({
  id,
  message,
  linkHref,
  linkLabel,
}: {
  id?: string;
  message?: string;
  linkHref?: string;
  linkLabel?: string;
}) {
  if (!message) return null;
  return (
    <p id={id} className="mt-2 text-sm text-rose-500 dark:text-rose-400">
      {message}
      {linkHref && linkLabel ? (
        <>
          {" "}
          <Link
            href={linkHref}
            className="font-semibold underline decoration-rose-400/40 underline-offset-2 transition hover:decoration-rose-500"
          >
            {linkLabel}
          </Link>
        </>
      ) : null}
    </p>
  );
}

function PasswordChecklist({ password }: { password: string }) {
  if (!password) return null;
  return (
    <ul className="mt-3 space-y-1.5">
      {PASSWORD_RULES.map((rule) => {
        const passed = rule.test(password);
        return (
          <li key={rule.key} className="flex items-center gap-2 text-xs">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full transition-colors duration-200 ${
                passed
                  ? "bg-teal dark:bg-teal-bright"
                  : "bg-muted-foreground/40"
              }`}
            />
            <span
              className={`transition-colors duration-200 ${
                passed ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              {rule.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function ProgressStepper({ currentIndex }: { currentIndex: number }) {
  return (
    <nav aria-label="Application progress" className="flex items-center">
      {steps.map((step, index) => {
        const isComplete = index < currentIndex;
        const isCurrent = index === currentIndex;
        return (
          <div key={step.key} className="flex items-center">
            <div className="flex flex-col items-center gap-1.5">
              <div
                aria-current={isCurrent ? "step" : undefined}
                className={`relative flex h-8 w-8 items-center justify-center rounded-full text-xs font-semibold transition-all duration-300 ${
                  isComplete
                    ? "bg-teal text-white dark:bg-teal-bright dark:text-[#0a1a1f]"
                    : isCurrent
                      ? "bg-teal text-white shadow-[0_0_14px_var(--teal-glow)] dark:bg-teal-bright dark:text-[#0a1a1f]"
                      : "border border-border bg-surface-alt text-muted-foreground"
                }`}
              >
                {isComplete ? (
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                    className="h-4 w-4"
                  >
                    <path
                      fillRule="evenodd"
                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                      clipRule="evenodd"
                    />
                  </svg>
                ) : (
                  index + 1
                )}
                {isCurrent ? (
                  <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-25" />
                ) : null}
              </div>
              <span
                className={`text-[11px] font-medium tracking-wide ${
                  isCurrent || isComplete
                    ? "text-teal dark:text-teal-bright"
                    : "text-muted-foreground"
                }`}
              >
                {step.label}
              </span>
            </div>

            {index < steps.length - 1 ? (
              <div className="mx-2 mb-5 h-[2px] w-12 overflow-hidden rounded-full bg-border sm:w-16 md:w-20">
                <motion.div
                  className="h-full bg-teal dark:bg-teal-bright"
                  initial={false}
                  animate={{ width: isComplete ? "100%" : "0%" }}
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
// Step-transition animation variants
// ---------------------------------------------------------------------------

const slideVariants = {
  enter: (direction: number) => ({
    x: direction > 0 ? 60 : -60,
    opacity: 0,
  }),
  center: { x: 0, opacity: 1 },
  exit: (direction: number) => ({
    x: direction > 0 ? -60 : 60,
    opacity: 0,
  }),
};

const INPUT_BASE =
  "mt-2 block w-full rounded-xl border px-4 py-3 text-sm text-foreground outline-none transition placeholder:text-muted-foreground";

function inputClass(hasError?: boolean): string {
  if (hasError) {
    return `${INPUT_BASE} border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-1 focus:ring-rose-400/30 dark:border-rose-500 dark:bg-rose-950/20 dark:focus:border-rose-400`;
  }
  return `${INPUT_BASE} border-border bg-surface-alt focus:border-teal-light focus:bg-surface focus:ring-1 focus:ring-teal-light/30`;
}

const EMAIL_TAKEN_MESSAGE =
  "An account with this email already exists. Please sign in or use a different email.";

const DEBOUNCE_MS = 400;

// ---------------------------------------------------------------------------
// Main component
// ---------------------------------------------------------------------------

export default function CleanerApplicationFlow() {
  const router = useRouter();
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [direction, setDirection] = useState(1);
  const [form, setForm] = useState<FormState>(initialFormState);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [redirectingCleaner, setRedirectingCleaner] = useState(false);
  const [passwordFocused, setPasswordFocused] = useState(false);
  const [emailChecking, setEmailChecking] = useState(false);
  const formTopRef = useRef<HTMLDivElement>(null);
  const isSubmitPendingRef = useRef(false);
  const emailCheckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const emailCheckAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (getStoredUserType() !== "cleaner") return;

    let active = true;
    setRedirectingCleaner(true);

    restGetMe()
      .then((user) => {
        if (!active) return;
        router.replace(getPostAuthRedirect(user));
      })
      .catch(() => {
        if (!active) return;
        setRedirectingCleaner(false);
      });

    return () => {
      active = false;
    };
  }, [router]);

  const currentStep = steps[currentStepIndex];
  const reviewRows = useMemo(() => buildReviewRows(form), [form]);

  const setValue = <K extends FieldName>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFieldErrors((current) => {
      const next = { ...current };
      delete next[key];
      return next;
    });
    setErrorMessage(null);
  };

  const setImageFile = (key: "identityDocumentPicture", file: File | null) => {
    const validationMessage = validateImageFile(file, {
      fieldLabel: "Identity document image",
      maxBytes: IDENTITY_DOCUMENT_MAX_BYTES,
      required: false,
    });

    setForm((current) => ({
      ...current,
      [key]: validationMessage ? null : file,
    }));
    setFieldErrors((current) => {
      const next = { ...current };
      if (validationMessage) {
        next[key] = validationMessage;
      } else {
        delete next[key];
      }
      return next;
    });
    setErrorMessage(null);
  };

  const checkEmailAvailability = useCallback((email: string) => {
    if (emailCheckTimerRef.current) {
      clearTimeout(emailCheckTimerRef.current);
      emailCheckTimerRef.current = null;
    }
    emailCheckAbortRef.current?.abort();
    emailCheckAbortRef.current = null;

    const trimmed = email.trim();
    if (!trimmed || !trimmed.includes("@")) {
      setEmailChecking(false);
      return;
    }

    emailCheckTimerRef.current = setTimeout(() => {
      const controller = new AbortController();
      emailCheckAbortRef.current = controller;
      setEmailChecking(true);

      restCheckEmailAvailability(trimmed)
        .then((result) => {
          if (controller.signal.aborted) return;
          if (!result.available) {
            setFieldErrors((prev) => ({
              ...prev,
              email: EMAIL_TAKEN_MESSAGE,
            }));
          }
        })
        .catch(() => {})
        .finally(() => {
          if (!controller.signal.aborted) {
            setEmailChecking(false);
          }
        });
    }, DEBOUNCE_MS);
  }, []);

  const handlePasswordConfirmationBlur = useCallback(() => {
    const password = normalizePassword(form.password);
    const confirmation = normalizePassword(form.passwordConfirmation);
    if (!confirmation) return;
    if (confirmation !== password) {
      setFieldErrors((prev) => ({
        ...prev,
        passwordConfirmation: "Passwords do not match.",
      }));
    }
  }, [form.password, form.passwordConfirmation]);

  const goToNextStep = () => {
    const errors =
      currentStep.key === "account"
        ? validateAccountStep(form)
        : currentStep.key === "identity"
          ? validateIdentityStep(form)
          : {};

    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setDirection(1);
    setCurrentStepIndex((i) => Math.min(i + 1, steps.length - 1));
    formTopRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    });
  };

  const goToPreviousStep = () => {
    setFieldErrors({});
    setDirection(-1);
    setCurrentStepIndex((i) => Math.max(i - 1, 0));
    formTopRef.current?.scrollIntoView?.({
      behavior: "smooth",
      block: "start",
    });
  };

  const handleSubmit = async () => {
    if (isSubmitPendingRef.current) {
      return;
    }

    const cleanedPassword = normalizePassword(form.password);
    const cleanedPasswordConfirmation = normalizePassword(
      form.passwordConfirmation,
    );
    const accountErrors = validateAccountStep(form);
    const identityErrors = validateIdentityStep(form);
    const errors = mergeErrors(accountErrors, identityErrors);

    if (hasErrors(errors)) {
      setFieldErrors(errors);
      if (hasErrors(accountErrors)) {
        setDirection(-1);
        setCurrentStepIndex(0);
      } else if (hasErrors(identityErrors)) {
        setDirection(-1);
        setCurrentStepIndex(1);
      }
      return;
    }

    if (!form.identityDocumentPicture) return;

    isSubmitPendingRef.current = true;
    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await restApplyCleaner({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        phoneNumber: form.phoneNumber.trim(),
        password: cleanedPassword,
        passwordConfirmation: cleanedPasswordConfirmation,
        identityDocumentNumber: form.identityDocumentNumber.trim(),
        identityDocumentPicture: form.identityDocumentPicture,
        backgroundCheckConsent: form.backgroundCheckConsent,
      });
      storeAuthSession({
        token: result.token,
        userId: String(result.user.id),
        userType: result.user.user_type,
      });
      router.replace(getPostAuthRedirect(result.user));
    } catch (error: unknown) {
      isSubmitPendingRef.current = false;
      setIsSubmitting(false);

      if (error instanceof RestRequestError && error.status === 409) {
        setFieldErrors({ email: EMAIL_TAKEN_MESSAGE });
        setDirection(-1);
        setCurrentStepIndex(0);
        formTopRef.current?.scrollIntoView?.({
          behavior: "smooth",
          block: "start",
        });
        return;
      }

      const message =
        error instanceof Error
          ? error.message
          : "Unable to submit your application.";
      setErrorMessage(message);
    }
  };

  const normalizedPassword = normalizePassword(form.password);
  const showPasswordHints = passwordFocused || normalizedPassword.length > 0;
  const passwordDescribedBy = fieldErrors.password
    ? "err-password"
    : showPasswordHints
      ? "password-hints"
      : undefined;

  if (redirectingCleaner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted">
        Checking your cleaner access&hellip;
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col overflow-hidden bg-background text-foreground">
      {/* Background glow orbs */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-0">
        <div className="absolute left-1/2 top-1/3 h-[500px] w-[500px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-glow/20 blur-[120px]" />
        <div className="absolute right-[10%] top-[15%] h-32 w-32 rounded-full bg-teal/10 blur-[80px]" />
        <div className="absolute bottom-[15%] left-[8%] h-28 w-28 rounded-full bg-amber-500/5 blur-[60px] dark:bg-amber-500/10" />
      </div>

      <div className="relative z-10 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6">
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

      <div className="relative z-10 mx-auto flex flex-1 max-w-xl flex-col items-center px-4 py-8 sm:px-6 sm:py-12">
        <motion.div
          className="w-full text-center"
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
        >
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-teal dark:text-teal-bright">
            Cleaner application
          </p>
        </motion.div>

        {/* Page heading */}
        <motion.div
          className="mt-8 text-center"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5 }}
        >
          <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Join Clara as a cleaner
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Complete these steps to create your account. It only takes a few
            minutes.
          </p>
        </motion.div>

        {/* Progress stepper */}
        <motion.div
          className="mt-8"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.1 }}
        >
          <ProgressStepper currentIndex={currentStepIndex} />
        </motion.div>

        {/* Form card */}
        <motion.div
          ref={formTopRef}
          className="mt-8 w-full overflow-hidden rounded-2xl border border-border bg-surface/80 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]"
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.2 }}
        >
          {/* Step header */}
          <div className="border-b border-border px-6 py-5 sm:px-8">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
              Step {currentStepIndex + 1} of {steps.length}
            </p>
            <h2 className="mt-2 text-xl font-semibold tracking-tight">
              {currentStep.title}
            </h2>
            <p className="mt-1 text-sm text-muted">{currentStep.description}</p>
          </div>

          {/* Step content with animated transitions */}
          <div className="px-6 py-6 sm:px-8 sm:py-8">
            <AnimatePresence mode="wait" custom={direction}>
              <motion.div
                key={currentStep.key}
                custom={direction}
                variants={slideVariants}
                initial="enter"
                animate="center"
                exit="exit"
                transition={{ duration: 0.25, ease: "easeInOut" }}
              >
                {/* ── Step 1: Account ── */}
                {currentStep.key === "account" ? (
                  <div className="grid gap-5 sm:grid-cols-2">
                    <label className="block">
                      <span className="text-sm font-medium">First name</span>
                      <input
                        value={form.firstName}
                        onChange={(e) => setValue("firstName", e.target.value)}
                        aria-invalid={!!fieldErrors.firstName}
                        aria-describedby={
                          fieldErrors.firstName ? "err-firstName" : undefined
                        }
                        className={inputClass(!!fieldErrors.firstName)}
                      />
                      <FieldError
                        id="err-firstName"
                        message={fieldErrors.firstName}
                      />
                    </label>
                    <label className="block">
                      <span className="text-sm font-medium">Last name</span>
                      <input
                        value={form.lastName}
                        onChange={(e) => setValue("lastName", e.target.value)}
                        aria-invalid={!!fieldErrors.lastName}
                        aria-describedby={
                          fieldErrors.lastName ? "err-lastName" : undefined
                        }
                        className={inputClass(!!fieldErrors.lastName)}
                      />
                      <FieldError
                        id="err-lastName"
                        message={fieldErrors.lastName}
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-sm font-medium">Email address</span>
                      <input
                        type="email"
                        value={form.email}
                        onChange={(e) => setValue("email", e.target.value)}
                        onBlur={() => checkEmailAvailability(form.email)}
                        aria-invalid={!!fieldErrors.email}
                        aria-describedby={
                          fieldErrors.email ? "err-email" : undefined
                        }
                        className={inputClass(!!fieldErrors.email)}
                      />
                      {emailChecking ? (
                        <p className="mt-2 text-xs text-muted-foreground">
                          Checking availability&hellip;
                        </p>
                      ) : null}
                      <FieldError
                        id="err-email"
                        message={fieldErrors.email}
                        linkHref={
                          fieldErrors.email === EMAIL_TAKEN_MESSAGE
                            ? "/login"
                            : undefined
                        }
                        linkLabel={
                          fieldErrors.email === EMAIL_TAKEN_MESSAGE
                            ? "Sign in instead"
                            : undefined
                        }
                      />
                    </label>
                    <label className="block sm:col-span-2">
                      <span className="text-sm font-medium">Phone number</span>
                      <input
                        type="tel"
                        value={form.phoneNumber}
                        onChange={(e) =>
                          setValue("phoneNumber", e.target.value)
                        }
                        aria-invalid={!!fieldErrors.phoneNumber}
                        aria-describedby={
                          fieldErrors.phoneNumber
                            ? "err-phoneNumber"
                            : undefined
                        }
                        className={inputClass(!!fieldErrors.phoneNumber)}
                      />
                      <FieldError
                        id="err-phoneNumber"
                        message={fieldErrors.phoneNumber}
                      />
                    </label>
                    <label className="block">
                      <span className="text-sm font-medium">Password</span>
                      <input
                        type="password"
                        value={form.password}
                        onChange={(e) => setValue("password", e.target.value)}
                        onFocus={() => setPasswordFocused(true)}
                        onBlur={() => setPasswordFocused(false)}
                        aria-invalid={!!fieldErrors.password}
                        aria-describedby={passwordDescribedBy}
                        className={inputClass(!!fieldErrors.password)}
                      />
                      <FieldError
                        id="err-password"
                        message={fieldErrors.password}
                      />
                      {showPasswordHints ? (
                        <div id="password-hints">
                          <PasswordChecklist password={normalizedPassword} />
                        </div>
                      ) : null}
                    </label>
                    <label className="block">
                      <span className="text-sm font-medium">
                        Confirm password
                      </span>
                      <input
                        type="password"
                        value={form.passwordConfirmation}
                        onChange={(e) =>
                          setValue("passwordConfirmation", e.target.value)
                        }
                        onBlur={handlePasswordConfirmationBlur}
                        aria-invalid={!!fieldErrors.passwordConfirmation}
                        aria-describedby={
                          fieldErrors.passwordConfirmation
                            ? "err-passwordConfirmation"
                            : undefined
                        }
                        className={inputClass(
                          !!fieldErrors.passwordConfirmation,
                        )}
                      />
                      <FieldError
                        id="err-passwordConfirmation"
                        message={fieldErrors.passwordConfirmation}
                      />
                    </label>
                  </div>
                ) : null}

                {/* ── Step 2: Identity ── */}
                {currentStep.key === "identity" ? (
                  <div className="space-y-5">
                    <label className="block">
                      <span className="text-sm font-medium">
                        Identity document number
                      </span>
                      <input
                        value={form.identityDocumentNumber}
                        onChange={(e) =>
                          setValue("identityDocumentNumber", e.target.value)
                        }
                        aria-invalid={!!fieldErrors.identityDocumentNumber}
                        aria-describedby={
                          fieldErrors.identityDocumentNumber
                            ? "err-identityDocumentNumber"
                            : undefined
                        }
                        className={inputClass(
                          !!fieldErrors.identityDocumentNumber,
                        )}
                      />
                      <FieldError
                        id="err-identityDocumentNumber"
                        message={fieldErrors.identityDocumentNumber}
                      />
                    </label>

                    <label className="block rounded-xl border border-dashed border-border bg-surface-alt p-5">
                      <span className="text-sm font-semibold">
                        Upload identity document
                      </span>
                      <p className="mt-1 text-xs text-muted">
                        Accepted formats: JPG, PNG, or WebP up to 8 MB.
                      </p>
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp"
                        onChange={(e) =>
                          setImageFile(
                            "identityDocumentPicture",
                            e.target.files?.[0] ?? null,
                          )
                        }
                        className="mt-3 block w-full text-sm text-muted file:mr-3 file:rounded-full file:border-0 file:bg-teal file:px-4 file:py-2 file:text-xs file:font-semibold file:text-white file:transition hover:file:opacity-90 dark:file:bg-teal-bright dark:file:text-[#0a1a1f]"
                      />
                      <p className="mt-2 text-xs text-muted">
                        {form.identityDocumentPicture
                          ? `Selected: ${form.identityDocumentPicture.name}`
                          : "No file selected yet."}
                      </p>
                      <FieldError
                        message={fieldErrors.identityDocumentPicture}
                      />
                    </label>

                    <label className="flex items-start gap-3 rounded-xl border border-border bg-surface px-4 py-4">
                      <input
                        type="checkbox"
                        checked={form.backgroundCheckConsent}
                        onChange={(e) =>
                          setValue("backgroundCheckConsent", e.target.checked)
                        }
                        className="mt-0.5 h-4 w-4 rounded border-border accent-teal"
                      />
                      <span>
                        <span className="block text-sm font-semibold">
                          I consent to verification and background review
                        </span>
                        <span className="mt-1 block text-xs leading-5 text-muted">
                          Clara uses this information to decide whether your
                          cleaner account can be approved.
                        </span>
                        <FieldError
                          message={fieldErrors.backgroundCheckConsent}
                        />
                      </span>
                    </label>
                  </div>
                ) : null}

                {/* ── Step 3: Review ── */}
                {currentStep.key === "review" ? (
                  isSubmitting ? (
                    <div className="flex flex-col items-center justify-center py-12">
                      <div className="relative flex h-14 w-14 items-center justify-center">
                        <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-30" />
                        <span className="relative block h-10 w-10 rounded-full bg-linear-to-br from-teal-light to-teal-bright shadow-[0_0_20px_var(--teal-glow)]" />
                      </div>
                      <p className="mt-6 font-display text-lg font-semibold tracking-tight">
                        Creating your account&hellip;
                      </p>
                      <p className="mt-2 text-sm text-muted-foreground">
                        This may take a moment.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-5">
                      <dl className="grid gap-3 sm:grid-cols-2">
                        {reviewRows.map((row) => (
                          <div
                            key={row.label}
                            className="rounded-xl border border-border-subtle bg-surface-alt px-4 py-3"
                          >
                            <dt className="text-[11px] font-semibold uppercase tracking-[0.15em] text-muted-foreground">
                              {row.label}
                            </dt>
                            <dd className="mt-1 text-sm">
                              {row.uploaded ? (
                                <span className="inline-flex items-center gap-1.5 text-teal dark:text-teal-bright">
                                  <svg
                                    aria-hidden="true"
                                    viewBox="0 0 20 20"
                                    fill="currentColor"
                                    className="h-3.5 w-3.5"
                                  >
                                    <path
                                      fillRule="evenodd"
                                      d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                                      clipRule="evenodd"
                                    />
                                  </svg>
                                  {row.value}
                                </span>
                              ) : (
                                row.value
                              )}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      <p className="text-center text-xs text-muted-foreground">
                        You will be logged in and can track your review status.
                      </p>
                    </div>
                  )
                ) : null}
              </motion.div>
            </AnimatePresence>

            {errorMessage ? (
              <div
                role="alert"
                className="mt-6 rounded-xl border border-rose-200 bg-rose-50/60 px-4 py-3 dark:border-rose-800/40 dark:bg-rose-950/30"
              >
                <p className="text-sm font-medium text-rose-600 dark:text-rose-400">
                  Something went wrong
                </p>
                <p className="mt-1 text-sm text-rose-500 dark:text-rose-400/80">
                  {errorMessage}
                </p>
              </div>
            ) : null}
          </div>

          {/* Footer actions (hidden during submission) */}
          {isSubmitting ? null : (
            <div className="flex items-center justify-between border-t border-border px-6 py-4 sm:px-8">
              <div>
                {currentStepIndex > 0 ? (
                  <button
                    type="button"
                    onClick={goToPreviousStep}
                    className="rounded-full border border-border px-5 py-2.5 text-sm font-semibold transition hover:bg-surface-alt"
                  >
                    Back
                  </button>
                ) : null}
              </div>
              <div>
                {currentStep.key === "review" ? (
                  <button
                    type="button"
                    onClick={() => void handleSubmit()}
                    className="rounded-full bg-linear-to-r from-teal-light to-teal-bright px-6 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:opacity-90"
                  >
                    Submit application
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={goToNextStep}
                    className="rounded-full bg-teal px-6 py-2.5 text-sm font-semibold text-white transition hover:opacity-90 dark:bg-teal-bright dark:text-[#0a1a1f]"
                  >
                    Continue
                  </button>
                )}
              </div>
            </div>
          )}
        </motion.div>

        {/* Login link */}
        <motion.p
          className="mt-6 text-sm text-muted-foreground"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.4 }}
        >
          Already have an account?{" "}
          <Link
            href="/login"
            className="font-semibold text-teal underline decoration-teal/30 underline-offset-2 transition hover:decoration-teal dark:text-teal-bright dark:decoration-teal-bright/30 dark:hover:decoration-teal-bright"
          >
            Log in
          </Link>
        </motion.p>
      </div>
    </div>
  );
}
