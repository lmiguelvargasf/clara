"use client";

import confetti from "canvas-confetti";
import { motion } from "motion/react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import ThemeToggle from "@/features/onboarding/ThemeToggle";
import { fadeUp } from "@/lib/motionVariants";
import {
  type RestAddressLabel,
  restCreateMySavedAddress,
} from "@/lib/restClient";

const INPUT =
  "mt-2 block w-full rounded-xl border border-border bg-surface-alt/80 px-4 py-3 text-sm text-foreground outline-none transition focus:border-teal/60 focus:ring-1 focus:ring-teal/30 focus:shadow-[0_0_0_4px_rgba(20,100,93,0.08)] dark:focus:shadow-[0_0_0_4px_rgba(45,212,191,0.08)]";
const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";

type FormState = {
  addressInstructions: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  isDefault: boolean;
  label: RestAddressLabel;
  postalCode: string;
  state: string;
};

const initialFormState: FormState = {
  addressInstructions: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  isDefault: true,
  label: "home",
  postalCode: "",
  state: "",
};

export default function CustomerAddressOnboarding() {
  const router = useRouter();
  const { isReady, userId, userType } = useAuthSession();
  const [formState, setFormState] = useState<FormState>(initialFormState);
  const [saving, setSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady) return;
    if (!userId) {
      router.replace("/login");
      return;
    }
    if (userType !== "customer") {
      router.replace("/");
    }
  }, [isReady, userId, userType, router]);

  const handleChange =
    (field: keyof FormState) =>
    (
      e: ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      if (field === "isDefault") {
        setFormState((c) => ({
          ...c,
          isDefault: (e.target as HTMLInputElement).checked,
        }));
      } else {
        setFormState((c) => ({ ...c, [field]: e.target.value }));
      }
      setErrorMessage(null);
    };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (
      !formState.addressLine1.trim() ||
      !formState.city.trim() ||
      !formState.state.trim() ||
      !formState.postalCode.trim()
    ) {
      setErrorMessage("Fill in the required address fields before continuing.");
      return;
    }

    setSaving(true);
    setErrorMessage(null);

    try {
      await restCreateMySavedAddress({
        label: formState.label,
        addressLine1: formState.addressLine1.trim(),
        ...(formState.addressLine2.trim()
          ? { addressLine2: formState.addressLine2.trim() }
          : {}),
        city: formState.city.trim(),
        state: formState.state.trim(),
        postalCode: formState.postalCode.trim(),
        countryCode: "US",
        isDefault: formState.isDefault,
        ...(formState.addressInstructions.trim()
          ? { addressInstructions: formState.addressInstructions.trim() }
          : {}),
      });

      confetti({
        particleCount: 80,
        spread: 60,
        origin: { y: 0.7 },
        colors: ["#0f766e", "#1d8f84", "#14b8a6", "#5eead4"],
      });

      await new Promise((r) => setTimeout(r, 600));
      router.replace("/bookings");
    } catch (err: unknown) {
      setErrorMessage(
        err instanceof Error ? err.message : "Unable to save address.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (!isReady || !userId || userType !== "customer") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
          </span>
          <p className="text-sm text-muted">Loading&hellip;</p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex min-h-screen flex-col bg-[image:var(--hero-gradient)] text-foreground">
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden"
      >
        <div className="absolute -top-32 left-1/4 h-72 w-72 rounded-full bg-teal-glow opacity-30 blur-[120px] animate-[float_8s_ease-in-out_infinite]" />
        <div className="absolute -bottom-20 right-1/3 h-56 w-56 rounded-full bg-teal-glow opacity-20 blur-[100px] animate-[float_10s_ease-in-out_1.5s_infinite]" />
      </div>

      <div className="relative z-10 flex items-center justify-between px-4 pt-4 sm:px-6 sm:pt-6">
        <Link href="/" className="flex items-center gap-2">
          <div className="h-9 w-9 shrink-0 overflow-hidden rounded-xl ring-1 ring-border">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              unoptimized
              className="h-full w-full object-contain"
            />
          </div>
          <span className="font-display text-lg font-semibold tracking-tight text-foreground">
            Clara
          </span>
        </Link>
        <ThemeToggle />
      </div>

      <motion.div
        className="relative z-10 mx-auto flex w-full max-w-lg flex-1 flex-col justify-center px-4 py-12 sm:px-6"
        variants={fadeUp}
        initial="hidden"
        animate="visible"
        transition={{ duration: 0.5, ease: "easeOut" }}
      >
        <div className="mb-6 flex justify-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-surface/60 px-4 py-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted backdrop-blur">
            <span className="relative flex h-1.5 w-1.5">
              <span className="absolute inset-0 animate-ping rounded-full bg-teal opacity-50 dark:bg-teal-bright" />
              <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-teal dark:bg-teal-bright" />
            </span>
            Quick setup
          </span>
        </div>
        <div className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Welcome to Clara
          </p>
          <h1 className="mt-3 font-display text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
            Where should we clean?
          </h1>
          <p className="mt-3 text-sm leading-6 text-muted">
            Add your home address so Clara can match you with nearby cleaners
            and pre-fill bookings.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="mt-8">
          <div className="rounded-2xl border border-border bg-surface/60 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur-xl sm:p-6 dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]">
            <div className="flex items-center gap-4">
              <label className="block flex-1">
                <span className={LABEL}>Address label</span>
                <select
                  value={formState.label}
                  onChange={handleChange("label")}
                  className={INPUT}
                >
                  <option value="home">Home</option>
                  <option value="work">Work</option>
                  <option value="other">Other</option>
                </select>
              </label>
              <label className="mt-6 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={formState.isDefault}
                  onChange={handleChange("isDefault")}
                  className="h-4 w-4 rounded border-border text-teal focus:ring-teal/30"
                />
                <span className="text-xs font-medium text-muted">
                  Make this the default booking address
                </span>
              </label>
            </div>

            <label className="mt-4 block">
              <span className={LABEL}>Address line 1 *</span>
              <input
                type="text"
                autoComplete="address-line1"
                value={formState.addressLine1}
                onChange={handleChange("addressLine1")}
                className={INPUT}
              />
            </label>

            <label className="mt-4 block">
              <span className={LABEL}>Address line 2</span>
              <input
                type="text"
                autoComplete="address-line2"
                value={formState.addressLine2}
                onChange={handleChange("addressLine2")}
                className={INPUT}
              />
            </label>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className={LABEL}>City *</span>
                <input
                  type="text"
                  autoComplete="address-level2"
                  value={formState.city}
                  onChange={handleChange("city")}
                  className={INPUT}
                />
              </label>
              <label className="block">
                <span className={LABEL}>State *</span>
                <input
                  type="text"
                  autoComplete="address-level1"
                  value={formState.state}
                  onChange={handleChange("state")}
                  className={INPUT}
                />
              </label>
            </div>

            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              <label className="block">
                <span className={LABEL}>Postal code *</span>
                <input
                  type="text"
                  autoComplete="postal-code"
                  value={formState.postalCode}
                  onChange={handleChange("postalCode")}
                  className={INPUT}
                />
              </label>
              <label className="block">
                <span className={LABEL}>Country</span>
                <input
                  type="text"
                  value="United States"
                  readOnly
                  className={`${INPUT} cursor-not-allowed opacity-60`}
                />
              </label>
            </div>

            <label className="mt-4 block">
              <span className={LABEL}>Entry or parking notes</span>
              <textarea
                value={formState.addressInstructions}
                onChange={handleChange("addressInstructions")}
                rows={2}
                className={INPUT}
              />
            </label>

            {errorMessage ? (
              <div className="mt-5">
                <ErrorMessage message={errorMessage} />
              </div>
            ) : null}
          </div>

          <button
            type="submit"
            disabled={saving}
            className="mt-6 inline-flex w-full justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3.5 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? "Saving..." : "Save and start booking"}
          </button>
          <p className="mt-3 text-center text-xs text-muted">
            You can add more addresses later from your profile.
          </p>
        </form>
      </motion.div>
    </div>
  );
}
