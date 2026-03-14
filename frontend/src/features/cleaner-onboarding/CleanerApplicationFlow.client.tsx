"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import {
  getPostAuthRedirect,
  getStoredUserType,
  restApplyCleaner,
  restGetMe,
  storeAuthSession,
} from "@/lib/restClient";

type StepKey = "account" | "identity" | "profile" | "review";

type FormState = {
  firstName: string;
  lastName: string;
  email: string;
  phoneNumber: string;
  password: string;
  passwordConfirmation: string;
  identityDocumentNumber: string;
  identityDocumentPicture: File | null;
  profilePicture: File | null;
  backgroundCheckConsent: boolean;
  bio: string;
};

type FieldName = keyof FormState;
type FieldErrors = Partial<Record<FieldName, string>>;

const ALLOWED_IMAGE_CONTENT_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
]);
const IDENTITY_DOCUMENT_MAX_BYTES = 8 * 1024 * 1024;
const PROFILE_PICTURE_MAX_BYTES = 5 * 1024 * 1024;

const steps: Array<{
  key: StepKey;
  eyebrow: string;
  title: string;
  description: string;
}> = [
  {
    key: "account",
    eyebrow: "Step 1",
    title: "Create your cleaner login",
    description: "We need the account details you will use to access Clara.",
  },
  {
    key: "identity",
    eyebrow: "Step 2",
    title: "Confirm your identity",
    description:
      "Share the document details we need for manual review and approval.",
  },
  {
    key: "profile",
    eyebrow: "Step 3",
    title: "Shape your profile",
    description:
      "Add a short bio and optional profile photo so your account is review-ready.",
  },
  {
    key: "review",
    eyebrow: "Step 4",
    title: "Review and submit",
    description:
      "Check the application summary before we send it for manual approval.",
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
  profilePicture: null,
  backgroundCheckConsent: false,
  bio: "",
};

function validateAccountStep(form: FormState): FieldErrors {
  const errors: FieldErrors = {};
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
  if (!form.password.trim()) {
    errors.password = "Password is required.";
  } else if (form.password.trim().length < 8) {
    errors.password = "Password must be at least 8 characters.";
  }
  if (!form.passwordConfirmation.trim()) {
    errors.passwordConfirmation = "Please confirm your password.";
  } else if (form.passwordConfirmation !== form.password) {
    errors.passwordConfirmation = "Passwords do not match.";
  }
  return errors;
}

function validateIdentityStep(form: FormState): FieldErrors {
  const errors: FieldErrors = {};
  if (!form.identityDocumentNumber.trim()) {
    errors.identityDocumentNumber = "Identity document number is required.";
  }
  const identityDocumentPictureError = validateImageFile(
    form.identityDocumentPicture,
    {
      fieldLabel: "Identity document image",
      maxBytes: IDENTITY_DOCUMENT_MAX_BYTES,
      required: true,
    },
  );
  if (identityDocumentPictureError) {
    errors.identityDocumentPicture = identityDocumentPictureError;
  }
  if (!form.backgroundCheckConsent) {
    errors.backgroundCheckConsent =
      "You must consent to the background check review.";
  }
  return errors;
}

function validateProfileStep(form: FormState): FieldErrors {
  const errors: FieldErrors = {};
  const profilePictureError = validateImageFile(form.profilePicture, {
    fieldLabel: "Profile photo",
    maxBytes: PROFILE_PICTURE_MAX_BYTES,
    required: false,
  });
  if (profilePictureError) {
    errors.profilePicture = profilePictureError;
  }
  return errors;
}

function formatMaxMegabytes(maxBytes: number): string {
  return `${Math.round(maxBytes / (1024 * 1024))} MB`;
}

function validateImageFile(
  file: File | null,
  options: {
    fieldLabel: string;
    maxBytes: number;
    required: boolean;
  },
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
      if (!value) {
        continue;
      }
      merged[key as FieldName] = value;
    }
  }
  return merged;
}

function buildReviewRows(
  form: FormState,
): Array<{ label: string; value: string }> {
  return [
    { label: "Full name", value: `${form.firstName} ${form.lastName}`.trim() },
    { label: "Email", value: form.email },
    { label: "Phone", value: form.phoneNumber },
    { label: "Identity number", value: form.identityDocumentNumber },
    {
      label: "Identity document",
      value: form.identityDocumentPicture?.name ?? "Not attached",
    },
    {
      label: "Profile photo",
      value: form.profilePicture?.name ?? "Skip for now",
    },
    { label: "Bio", value: form.bio.trim() || "No bio added" },
  ];
}

function FieldError({ message }: { message?: string }) {
  if (!message) {
    return null;
  }
  return <p className="mt-2 text-sm text-rose-600">{message}</p>;
}

export default function CleanerApplicationFlow() {
  const router = useRouter();
  const [currentStepIndex, setCurrentStepIndex] = useState(0);
  const [form, setForm] = useState<FormState>(initialFormState);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [redirectingCleaner, setRedirectingCleaner] = useState(false);

  useEffect(() => {
    if (getStoredUserType() !== "cleaner") {
      return;
    }

    let active = true;
    setRedirectingCleaner(true);

    restGetMe()
      .then((user) => {
        if (!active) {
          return;
        }

        router.replace(getPostAuthRedirect(user));
      })
      .catch(() => {
        if (!active) {
          return;
        }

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

  const setImageFile = (
    key: "identityDocumentPicture" | "profilePicture",
    file: File | null,
  ) => {
    const validationMessage = validateImageFile(file, {
      fieldLabel:
        key === "identityDocumentPicture"
          ? "Identity document image"
          : "Profile photo",
      maxBytes:
        key === "identityDocumentPicture"
          ? IDENTITY_DOCUMENT_MAX_BYTES
          : PROFILE_PICTURE_MAX_BYTES,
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

  const goToNextStep = () => {
    const errors =
      currentStep.key === "account"
        ? validateAccountStep(form)
        : currentStep.key === "identity"
          ? validateIdentityStep(form)
          : currentStep.key === "profile"
            ? validateProfileStep(form)
            : {};

    if (hasErrors(errors)) {
      setFieldErrors(errors);
      return;
    }

    setFieldErrors({});
    setCurrentStepIndex((index) => Math.min(index + 1, steps.length - 1));
  };

  const goToPreviousStep = () => {
    setFieldErrors({});
    setCurrentStepIndex((index) => Math.max(index - 1, 0));
  };

  const handleSubmit = async () => {
    const accountErrors = validateAccountStep(form);
    const identityErrors = validateIdentityStep(form);
    const profileErrors = validateProfileStep(form);
    const errors = mergeErrors(accountErrors, identityErrors, profileErrors);

    if (hasErrors(errors)) {
      setFieldErrors(errors);
      if (hasErrors(accountErrors)) {
        setCurrentStepIndex(0);
      } else if (hasErrors(identityErrors)) {
        setCurrentStepIndex(1);
      } else if (hasErrors(profileErrors)) {
        setCurrentStepIndex(2);
      }
      return;
    }

    if (!form.identityDocumentPicture) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const result = await restApplyCleaner({
        firstName: form.firstName.trim(),
        lastName: form.lastName.trim(),
        email: form.email.trim(),
        phoneNumber: form.phoneNumber.trim(),
        password: form.password,
        passwordConfirmation: form.passwordConfirmation,
        identityDocumentNumber: form.identityDocumentNumber.trim(),
        identityDocumentPicture: form.identityDocumentPicture,
        profilePicture: form.profilePicture,
        backgroundCheckConsent: form.backgroundCheckConsent,
        bio: form.bio.trim(),
      });
      storeAuthSession({
        token: result.token,
        userId: String(result.user.id),
        userType: result.user.user_type,
      });
      router.replace(getPostAuthRedirect(result.user));
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to submit your application.";
      setErrorMessage(message);
    } finally {
      setIsSubmitting(false);
    }
  };

  if (redirectingCleaner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-100 text-sm text-slate-600">
        Checking your cleaner access...
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top_left,_rgba(13,148,136,0.18),_transparent_34%),linear-gradient(180deg,_#f8f5ef_0%,_#f6f0e8_48%,_#fffdf9_100%)] px-4 py-6 text-slate-900 sm:px-6 lg:px-10">
      <div className="mx-auto flex max-w-7xl flex-col gap-6 lg:grid lg:grid-cols-[280px_minmax(0,1fr)]">
        <aside className="rounded-[28px] border border-white/70 bg-white/80 p-6 shadow-[0_24px_80px_rgba(15,23,42,0.08)] backdrop-blur">
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-teal-700">
            Cleaner onboarding
          </p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
            Apply to join Clara
          </h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">
            Finish this application once. We will log you in immediately so you
            can track review status, and verified cleaners move into one last
            onboarding step before the full profile opens.
          </p>

          <div className="mt-8 space-y-3">
            {steps.map((step, index) => {
              const isCurrent = index === currentStepIndex;
              const isComplete = index < currentStepIndex;
              return (
                <button
                  key={step.key}
                  type="button"
                  onClick={() => setCurrentStepIndex(index)}
                  className={`flex w-full items-start gap-3 rounded-2xl border px-4 py-4 text-left transition ${
                    isCurrent
                      ? "border-teal-500 bg-teal-50 shadow-sm"
                      : isComplete
                        ? "border-teal-200 bg-white"
                        : "border-transparent bg-stone-100/80 hover:border-stone-200"
                  }`}
                >
                  <span
                    className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${
                      isCurrent
                        ? "bg-teal-600 text-white"
                        : isComplete
                          ? "bg-teal-100 text-teal-700"
                          : "bg-white text-slate-500"
                    }`}
                  >
                    {index + 1}
                  </span>
                  <span>
                    <span className="block text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                      {step.eyebrow}
                    </span>
                    <span className="mt-1 block text-sm font-semibold text-slate-900">
                      {step.title}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mt-8 rounded-3xl bg-slate-950 px-5 py-6 text-sm text-slate-200">
            <p className="font-semibold text-white">What happens next</p>
            <ol className="mt-4 space-y-3 leading-6">
              <li>
                1. We review your identity details and uploaded documents.
              </li>
              <li>
                2. If review is still pending, your application stays visible in
                the status screen.
              </li>
              <li>
                3. Once verified, Clara collects your hourly rate and payout
                setup before opening the profile.
              </li>
            </ol>
          </div>
        </aside>

        <section className="rounded-[32px] border border-white/80 bg-white/85 shadow-[0_28px_90px_rgba(15,23,42,0.1)] backdrop-blur">
          <div className="border-b border-stone-200 px-6 py-6 sm:px-8">
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-amber-700">
              {currentStep.eyebrow}
            </p>
            <div className="mt-3 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
              <div>
                <h2 className="text-3xl font-semibold tracking-tight text-slate-950">
                  {currentStep.title}
                </h2>
                <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
                  {currentStep.description}
                </p>
              </div>
              <div className="rounded-full bg-stone-100 px-4 py-2 text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                {currentStepIndex + 1} / {steps.length}
              </div>
            </div>
          </div>

          <div className="px-6 py-6 sm:px-8 sm:py-8">
            {currentStep.key === "account" ? (
              <div className="grid gap-5 md:grid-cols-2">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    First name
                  </span>
                  <input
                    value={form.firstName}
                    onChange={(event) =>
                      setValue("firstName", event.target.value)
                    }
                    className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                  <FieldError message={fieldErrors.firstName} />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    Last name
                  </span>
                  <input
                    value={form.lastName}
                    onChange={(event) =>
                      setValue("lastName", event.target.value)
                    }
                    className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                  <FieldError message={fieldErrors.lastName} />
                </label>
                <label className="block md:col-span-2">
                  <span className="text-sm font-medium text-slate-700">
                    Email address
                  </span>
                  <input
                    type="email"
                    value={form.email}
                    onChange={(event) => setValue("email", event.target.value)}
                    className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                  <FieldError message={fieldErrors.email} />
                </label>
                <label className="block md:col-span-2">
                  <span className="text-sm font-medium text-slate-700">
                    Phone number
                  </span>
                  <input
                    value={form.phoneNumber}
                    onChange={(event) =>
                      setValue("phoneNumber", event.target.value)
                    }
                    className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                  <FieldError message={fieldErrors.phoneNumber} />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    Password
                  </span>
                  <input
                    type="password"
                    value={form.password}
                    onChange={(event) =>
                      setValue("password", event.target.value)
                    }
                    className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                  <FieldError message={fieldErrors.password} />
                </label>
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    Confirm password
                  </span>
                  <input
                    type="password"
                    value={form.passwordConfirmation}
                    onChange={(event) =>
                      setValue("passwordConfirmation", event.target.value)
                    }
                    className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                  <FieldError message={fieldErrors.passwordConfirmation} />
                </label>
              </div>
            ) : null}

            {currentStep.key === "identity" ? (
              <div className="space-y-5">
                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    Identity document number
                  </span>
                  <input
                    value={form.identityDocumentNumber}
                    onChange={(event) =>
                      setValue("identityDocumentNumber", event.target.value)
                    }
                    className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50 px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                  <FieldError message={fieldErrors.identityDocumentNumber} />
                </label>

                <label className="block rounded-[28px] border border-dashed border-stone-300 bg-stone-50 px-5 py-6">
                  <span className="text-sm font-semibold text-slate-800">
                    Upload identity document
                  </span>
                  <p className="mt-1 text-sm text-slate-500">
                    Accepted formats: JPG, PNG, or WebP up to 8 MB.
                  </p>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) =>
                      setImageFile(
                        "identityDocumentPicture",
                        event.target.files?.[0] ?? null,
                      )
                    }
                    className="mt-4 block w-full text-sm text-slate-600 file:mr-4 file:rounded-full file:border-0 file:bg-teal-600 file:px-4 file:py-2 file:font-semibold file:text-white hover:file:bg-teal-700"
                  />
                  <p className="mt-3 text-sm text-slate-700">
                    {form.identityDocumentPicture
                      ? `Selected: ${form.identityDocumentPicture.name}`
                      : "No file selected yet."}
                  </p>
                  <FieldError message={fieldErrors.identityDocumentPicture} />
                </label>

                <label className="flex items-start gap-3 rounded-3xl border border-stone-200 bg-white px-5 py-4">
                  <input
                    type="checkbox"
                    checked={form.backgroundCheckConsent}
                    onChange={(event) =>
                      setValue("backgroundCheckConsent", event.target.checked)
                    }
                    className="mt-1 h-4 w-4 rounded border-stone-300 text-teal-600 focus:ring-teal-500"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-slate-800">
                      I consent to manual verification and background review
                    </span>
                    <span className="mt-1 block text-sm leading-6 text-slate-500">
                      Clara uses this information to decide whether your cleaner
                      account can be approved.
                    </span>
                    <FieldError message={fieldErrors.backgroundCheckConsent} />
                  </span>
                </label>
              </div>
            ) : null}

            {currentStep.key === "profile" ? (
              <div className="space-y-5">
                <label className="block rounded-[28px] border border-dashed border-stone-300 bg-stone-50 px-5 py-6">
                  <span className="text-sm font-semibold text-slate-800">
                    Optional profile photo
                  </span>
                  <p className="mt-1 text-sm text-slate-500">
                    Add a clear headshot if you want your review to include a
                    ready-to-use profile image. Maximum size: 5 MB.
                  </p>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(event) =>
                      setImageFile(
                        "profilePicture",
                        event.target.files?.[0] ?? null,
                      )
                    }
                    className="mt-4 block w-full text-sm text-slate-600 file:mr-4 file:rounded-full file:border-0 file:bg-slate-900 file:px-4 file:py-2 file:font-semibold file:text-white hover:file:bg-slate-800"
                  />
                  <p className="mt-3 text-sm text-slate-700">
                    {form.profilePicture
                      ? `Selected: ${form.profilePicture.name}`
                      : "No profile photo selected."}
                  </p>
                  <FieldError message={fieldErrors.profilePicture} />
                </label>

                <label className="block">
                  <span className="text-sm font-medium text-slate-700">
                    Short bio
                  </span>
                  <textarea
                    value={form.bio}
                    onChange={(event) => setValue("bio", event.target.value)}
                    rows={6}
                    placeholder="Tell the review team a little about your experience, reliability, or specialties."
                    className="mt-2 block w-full rounded-[28px] border border-stone-200 bg-stone-50 px-4 py-4 text-sm leading-6 text-slate-900 outline-none transition focus:border-teal-400 focus:bg-white"
                  />
                </label>
              </div>
            ) : null}

            {currentStep.key === "review" ? (
              <div className="space-y-6">
                <div className="rounded-[30px] border border-stone-200 bg-stone-50 p-6">
                  <p className="text-sm font-semibold uppercase tracking-[0.2em] text-slate-500">
                    Application summary
                  </p>
                  <dl className="mt-5 grid gap-4 md:grid-cols-2">
                    {reviewRows.map((row) => (
                      <div
                        key={row.label}
                        className="rounded-2xl bg-white px-4 py-4"
                      >
                        <dt className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
                          {row.label}
                        </dt>
                        <dd className="mt-2 text-sm leading-6 text-slate-800">
                          {row.value}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>

                <div className="rounded-[30px] bg-slate-950 px-6 py-6 text-sm leading-6 text-slate-200">
                  <p className="font-semibold text-white">After submission</p>
                  <p className="mt-2">
                    You will be logged in immediately. If review is still
                    pending, Clara keeps you on the application status screen.
                    Verified cleaners move into the payout and hourly-rate
                    onboarding step next.
                  </p>
                </div>
              </div>
            ) : null}

            {errorMessage ? (
              <div className="mt-6">
                <ErrorMessage message={errorMessage} />
              </div>
            ) : null}
          </div>

          <div className="flex flex-col gap-4 border-t border-stone-200 px-6 py-5 sm:flex-row sm:items-center sm:justify-between sm:px-8">
            <div className="text-sm text-slate-500">
              Already have an account?{" "}
              <Link
                href="/login"
                className="font-semibold text-teal-700 transition hover:text-teal-800"
              >
                Log in
              </Link>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              {currentStepIndex > 0 ? (
                <button
                  type="button"
                  onClick={goToPreviousStep}
                  className="rounded-full border border-stone-300 px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                >
                  Back
                </button>
              ) : null}
              {currentStep.key === "review" ? (
                <button
                  type="button"
                  onClick={() => void handleSubmit()}
                  disabled={isSubmitting}
                  className="rounded-full bg-teal-600 px-6 py-3 text-sm font-semibold text-white transition hover:bg-teal-700 disabled:cursor-not-allowed disabled:bg-slate-300"
                >
                  {isSubmitting
                    ? "Submitting application..."
                    : "Submit application"}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={goToNextStep}
                  className="rounded-full bg-slate-950 px-6 py-3 text-sm font-semibold text-white transition hover:bg-slate-800"
                >
                  Continue
                </button>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
