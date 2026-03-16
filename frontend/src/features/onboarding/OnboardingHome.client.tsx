"use client";

import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import ChatInterface from "@/features/onboarding/ChatInterface";
import Header from "@/features/onboarding/Header";
import ProfileSidebar from "@/features/onboarding/ProfileSidebar";
import type { ServerAccountCreatedMessage } from "@/features/onboarding/types";
import { useOnboardingLive } from "@/features/onboarding/useOnboardingLive";
import VoiceOrb from "@/features/onboarding/VoiceOrb";
import {
  getPostAuthRedirect,
  getStoredUserType,
  restGetMe,
} from "@/lib/restClient";

const trustSignals = [
  {
    title: "Background-checked cleaners",
    description: "Every cleaner is vetted and verified before joining Clara.",
    icon: ShieldIcon,
  },
  {
    title: "Secure payments",
    description: "Pay by card with encrypted, PCI-compliant checkout.",
    icon: LockIcon,
  },
  {
    title: "Easy reschedule",
    description: "Change or cancel bookings anytime — no fees, no hassle.",
    icon: CalendarIcon,
  },
  {
    title: "Book in minutes",
    description: "From first message to confirmed booking in under 5 minutes.",
    icon: ClockIcon,
  },
] as const;

export default function OnboardingHome() {
  const router = useRouter();
  const [redirectingCleaner, setRedirectingCleaner] = useState(false);
  const [isFinalizingAccount, setIsFinalizingAccount] = useState(false);
  const [createdAccountFirstName, setCreatedAccountFirstName] = useState<
    string | null
  >(null);
  const [hasStarted, setHasStarted] = useState(false);
  const experienceRef = useRef<HTMLDivElement>(null);
  const accountRedirectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  useEffect(() => {
    return () => {
      if (accountRedirectTimerRef.current !== null) {
        clearTimeout(accountRedirectTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (getStoredUserType() !== "cleaner") {
      return;
    }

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

  const handleAccountCreated = (message: ServerAccountCreatedMessage) => {
    setCreatedAccountFirstName(message.user.first_name);
    setIsFinalizingAccount(true);
    accountRedirectTimerRef.current = setTimeout(() => {
      router.push("/onboarding/customer");
    }, 1200);
  };

  const {
    messages,
    profile,
    status,
    errorMessage,
    isStartingVoice,
    isVoiceActive,
    isSubmitting,
    microphoneSupported,
    submitAccount,
    toggleVoice,
    clearError,
  } = useOnboardingLive({
    onAccountCreated: handleAccountCreated,
  });

  const handleVoiceToggle = useCallback(() => {
    if (!isVoiceActive) {
      setHasStarted(true);
    }
    toggleVoice();
  }, [isVoiceActive, toggleVoice]);

  const handleHeroVoiceClick = useCallback(() => {
    handleVoiceToggle();
    if (!hasStarted) {
      setTimeout(() => {
        experienceRef.current?.scrollIntoView({ behavior: "smooth" });
      }, 300);
    }
  }, [handleVoiceToggle, hasStarted]);

  const hasAssistantStarted = messages.some(
    (message) => message.sender === "assistant",
  );
  const shouldShowGuidedField = hasStarted || hasAssistantStarted;

  if (redirectingCleaner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-sm text-muted">
        Checking your cleaner access...
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden text-foreground">
      <Header />

      <main className="relative">
        {/* ── Hero: Voice-first CTA ── */}
        <section className="relative flex min-h-[calc(100dvh-4rem)] flex-col items-center justify-center px-4 sm:px-6">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 overflow-hidden"
          >
            <div className="absolute left-1/2 top-1/2 h-[600px] w-[600px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-teal-glow/30 blur-[120px]" />
            <div className="absolute right-[15%] top-[20%] h-40 w-40 rounded-full bg-teal/10 blur-[80px]" />
            <div className="absolute bottom-[20%] left-[10%] h-32 w-32 rounded-full bg-amber-500/5 blur-[60px] dark:bg-amber-500/10" />
          </div>

          <motion.div
            className="relative z-10 flex flex-col items-center gap-8 text-center"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: "easeOut" }}
          >
            <motion.p
              className="text-sm font-semibold tracking-[0.2em] uppercase text-teal dark:text-teal-bright"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.3 }}
            >
              AI-powered home cleaning
            </motion.p>

            <h1 className="max-w-3xl font-display text-5xl font-semibold leading-[0.95] tracking-tight sm:text-6xl lg:text-7xl">
              Book a home cleaner{" "}
              <span className="bg-gradient-to-r from-teal-light to-teal-bright bg-clip-text text-transparent">
                by&nbsp;just&nbsp;talking
              </span>
            </h1>

            <p className="max-w-xl text-lg leading-relaxed text-muted sm:text-xl">
              Tell Clara about your home and she'll set everything up — no
              forms, no phone calls. Just a conversation and a clean home.
            </p>

            <motion.div
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ delay: 0.5, type: "spring", stiffness: 200 }}
            >
              <VoiceOrb
                isActive={isVoiceActive}
                isPending={isStartingVoice}
                onClick={handleHeroVoiceClick}
              />
            </motion.div>

            <motion.p
              className="text-sm font-medium text-muted-foreground"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.8 }}
            >
              {isStartingVoice
                ? "Preparing microphone..."
                : isVoiceActive
                  ? "Listening..."
                  : "Tap the orb to start talking"}
            </motion.p>
          </motion.div>

          <motion.div
            className="absolute bottom-8 flex flex-col items-center gap-1 text-muted-foreground"
            animate={{ y: [0, 6, 0] }}
            transition={{ duration: 2, repeat: Number.POSITIVE_INFINITY }}
          >
            <span className="text-xs tracking-wide">Scroll to explore</span>
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="currentColor"
              className="h-4 w-4"
            >
              <path
                fillRule="evenodd"
                d="M5.293 7.293a1 1 0 011.414 0L10 10.586l3.293-3.293a1 1 0 111.414 1.414l-4 4a1 1 0 01-1.414 0l-4-4a1 1 0 010-1.414z"
                clipRule="evenodd"
              />
            </svg>
          </motion.div>
        </section>

        {/* ── Interactive Experience ── */}
        <section
          id="experience"
          ref={experienceRef}
          className="px-4 pb-16 pt-8 sm:px-6 lg:px-8 lg:pb-20"
        >
          <div className="mx-auto max-w-2xl space-y-6">
            <motion.div
              className="max-w-3xl"
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-100px" }}
              transition={{ duration: 0.6 }}
            >
              <p className="text-sm font-semibold tracking-[0.2em] uppercase text-teal dark:text-teal-bright">
                Create your account
              </p>
              <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Just speak. Clara does the rest.
              </h2>
              <p className="mt-3 text-base leading-7 text-muted">
                Share a few details out loud and Clara builds your account in
                real time. Review it, add a password, and start booking.
              </p>
            </motion.div>

            <motion.div
              className="overflow-hidden rounded-3xl border border-border bg-surface/80 shadow-[0_20px_60px_rgba(0,0,0,0.08)] backdrop-blur dark:shadow-[0_20px_60px_rgba(0,0,0,0.3)]"
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-50px" }}
              transition={{ duration: 0.7, delay: 0.1 }}
            >
              <div className="border-b border-border bg-surface-alt/80 px-5 py-3 sm:px-6">
                <div className="flex items-center gap-2">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      status === "connecting"
                        ? "bg-amber-400 animate-pulse"
                        : "bg-teal"
                    }`}
                  />
                  <p className="text-sm font-semibold text-foreground">Clara</p>
                </div>
              </div>

              {isFinalizingAccount ? (
                <motion.div
                  className="flex flex-col"
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: "easeOut" }}
                >
                  <section className="bg-surface-alt px-4 py-10 sm:px-6 sm:py-12">
                    <div className="mx-auto flex max-w-md flex-col items-center gap-5 text-center">
                      <div className="flex h-16 w-16 items-center justify-center rounded-full border border-teal/20 bg-teal/8 shadow-sm">
                        <span
                          aria-hidden="true"
                          className="h-7 w-7 animate-spin rounded-full border-2 border-teal border-t-transparent"
                        />
                      </div>
                      <div className="max-w-md rounded-2xl border border-border bg-surface/80 px-5 py-4 text-center text-sm leading-relaxed text-foreground shadow-sm backdrop-blur">
                        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal dark:text-teal-bright">
                          Finalizing setup
                        </p>
                        <h3 className="mt-3 font-display text-2xl font-semibold tracking-tight sm:text-3xl">
                          You're almost ready
                          {createdAccountFirstName
                            ? `, ${createdAccountFirstName}`
                            : ""}
                          .
                        </h3>
                        <p className="mt-3 text-sm leading-7 text-muted">
                          Clara has your account. Now it is opening the next
                          step and carrying your details forward so you can keep
                          moving without filling everything in again.
                        </p>
                      </div>
                    </div>
                  </section>

                  <section className="border-t border-border bg-surface px-5 py-5 sm:px-6">
                    <div className="rounded-2xl border border-border bg-surface-alt/70 p-4 shadow-sm">
                      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                        What happens next
                      </p>
                      <div className="mt-4 space-y-3">
                        <div className="flex items-start gap-3">
                          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-teal" />
                          <div>
                            <p className="text-sm font-medium text-foreground">
                              Your customer workspace is being prepared
                            </p>
                            <p className="mt-1 text-xs leading-6 text-muted">
                              Clara is saving the account context you just
                              created.
                            </p>
                          </div>
                        </div>
                        <div className="flex items-start gap-3">
                          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-teal/70" />
                          <div>
                            <p className="text-sm font-medium text-foreground">
                              Your onboarding details will carry forward
                            </p>
                            <p className="mt-1 text-xs leading-6 text-muted">
                              The next step will pick up from here instead of
                              starting over.
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>
                </motion.div>
              ) : (
                <>
                  {errorMessage ? (
                    <div className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-3">
                      <ErrorMessage message={errorMessage} />
                      <button
                        type="button"
                        onClick={clearError}
                        className="mt-2 text-xs font-semibold uppercase tracking-[0.12em] text-muted hover:text-foreground"
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : null}

                  {!microphoneSupported ? (
                    <div className="border-b border-amber-500/20 bg-amber-500/10 px-4 py-2 text-xs text-amber-700 dark:text-amber-400">
                      Voice streaming is unavailable in this browser. You can
                      still fill in your profile manually below.
                    </div>
                  ) : null}

                  <div className="flex flex-col">
                    <ChatInterface
                      messages={messages}
                      status={status}
                      isVoiceStarting={isStartingVoice}
                      isVoiceActive={isVoiceActive}
                      onToggleVoice={handleVoiceToggle}
                    />

                    <div className="border-t border-border">
                      <ProfileSidebar
                        profile={profile}
                        isSubmitting={isSubmitting}
                        onSubmitAccount={submitAccount}
                        showGuidedField={shouldShowGuidedField}
                      />
                    </div>
                  </div>
                </>
              )}
            </motion.div>
          </div>
        </section>

        {/* ── Trust band ── */}
        <section id="why-clara" className="px-4 pb-24 pt-8 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-5xl">
            <motion.div
              className="text-center"
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.6 }}
            >
              <p className="text-sm font-semibold tracking-[0.2em] uppercase text-teal dark:text-teal-bright">
                Why Clara
              </p>
              <h2 className="mt-3 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Book with confidence
              </h2>
            </motion.div>

            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {trustSignals.map((signal, i) => (
                <motion.div
                  key={signal.title}
                  className="flex items-start gap-4 rounded-2xl border border-border bg-surface/60 p-5 backdrop-blur transition hover:border-teal/30"
                  initial={{ opacity: 0, y: 16 }}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true }}
                  transition={{ duration: 0.4, delay: i * 0.1 }}
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal/10 text-teal dark:text-teal-bright">
                    <signal.icon />
                  </div>
                  <div>
                    <h3 className="text-sm font-semibold tracking-tight">
                      {signal.title}
                    </h3>
                    <p className="mt-1 text-xs leading-relaxed text-muted">
                      {signal.description}
                    </p>
                  </div>
                </motion.div>
              ))}
            </div>
          </div>
        </section>
      </main>
    </div>
  );
}

function ShieldIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-5 w-5"
    >
      <path
        fillRule="evenodd"
        d="M10 1.944A11.954 11.954 0 012.166 5C2.056 5.649 2 6.319 2 7c0 5.225 3.34 9.67 8 11.317C14.66 16.67 18 12.225 18 7c0-.682-.057-1.35-.166-2.001A11.954 11.954 0 0110 1.944zM13.707 8.707a1 1 0 00-1.414-1.414L9 10.586 7.707 9.293a1 1 0 00-1.414 1.414l2 2a1 1 0 001.414 0l4-4z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function LockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-5 w-5"
    >
      <path
        fillRule="evenodd"
        d="M5 9V7a5 5 0 0110 0v2a2 2 0 012 2v5a2 2 0 01-2 2H5a2 2 0 01-2-2v-5a2 2 0 012-2zm8-2v2H7V7a3 3 0 016 0zm-3 5a1.5 1.5 0 100 3 1.5 1.5 0 000-3z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function CalendarIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-5 w-5"
    >
      <path
        fillRule="evenodd"
        d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z"
        clipRule="evenodd"
      />
    </svg>
  );
}

function ClockIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 20 20"
      fill="currentColor"
      className="h-5 w-5"
    >
      <path
        fillRule="evenodd"
        d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12a1 1 0 10-2 0v4a1 1 0 00.293.707l2.828 2.829a1 1 0 101.415-1.415L11 9.586V6z"
        clipRule="evenodd"
      />
    </svg>
  );
}
