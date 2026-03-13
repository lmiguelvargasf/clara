"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import ChatInterface from "@/features/onboarding/ChatInterface";
import Header from "@/features/onboarding/Header";
import ProfileSidebar from "@/features/onboarding/ProfileSidebar";
import { useOnboardingLive } from "@/features/onboarding/useOnboardingLive";
import {
  getPostAuthRedirect,
  getStoredUserType,
  restGetMe,
} from "@/lib/restClient";

type MobileTab = "chat" | "profile";

const heroCards = [
  {
    eyebrow: "Account first",
    title: "Clara sets up the account in conversation",
    description:
      "Customers can start naturally, and Clara turns that exchange into the account details needed to get them into the product.",
  },
  {
    eyebrow: "Next step ready",
    title: "Cleaning details come after sign-up",
    description:
      "Once the account is created, Clara can continue into scheduling, priorities, and the rest of the booking flow.",
  },
] as const;

const processSteps = [
  {
    step: "01",
    title: "Share the basics Clara needs for the account",
    description:
      "Use voice or chat to give Clara the contact details needed to prepare the account.",
  },
  {
    step: "02",
    title: "Review the account details and set the password",
    description:
      "Clara fills the fields on the right so customers can confirm them and finish secure account creation.",
  },
  {
    step: "03",
    title: "Continue into the cleaning request",
    description:
      "After sign-up, the next step moves into the actual service requirements and booking details.",
  },
] as const;

export default function OnboardingHome() {
  const router = useRouter();
  const [mobileTab, setMobileTab] = useState<MobileTab>("chat");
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

  const handleAccountCreated = () => {
    router.push("/bookings/new");
  };
  const {
    messages,
    profile,
    status,
    errorMessage,
    isVoiceActive,
    isSubmitting,
    microphoneSupported,
    sendText,
    submitAccount,
    toggleVoice,
    clearError,
  } = useOnboardingLive({
    onAccountCreated: handleAccountCreated,
  });

  const shouldShowProfileDot =
    mobileTab !== "profile" && status !== "connecting";

  if (redirectingCleaner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-stone-50 text-sm text-slate-600">
        Redirecting to your cleaner application...
      </div>
    );
  }

  return (
    <div className="relative min-h-screen overflow-x-hidden text-slate-900">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[34rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.18),_transparent_44%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.14),_transparent_34%)]"
      />
      <div
        aria-hidden="true"
        className="absolute right-0 top-[32rem] h-72 w-72 rounded-full bg-teal-100/50 blur-3xl"
      />
      <Header />

      <main className="relative">
        <section className="px-4 pb-16 pt-8 sm:px-6 lg:px-8 lg:pb-20 lg:pt-12">
          <div className="mx-auto max-w-7xl">
            <div className="max-w-4xl space-y-8">
              <div className="space-y-5">
                <p className="text-sm font-semibold text-teal-800">
                  Understanding comes first
                </p>
                <h1 className="font-display text-5xl font-semibold leading-[0.95] tracking-tight text-slate-950 sm:text-6xl xl:text-7xl">
                  A better clean starts with understanding the home.
                </h1>
                <p className="max-w-2xl text-lg leading-8 text-slate-700 sm:text-xl">
                  Clara uses the first conversation to create the customer
                  account naturally. Customers can speak or type, Clara fills
                  the account details live, and the service requirements come
                  after sign-up.
                </p>
              </div>

              <div className="flex flex-wrap gap-3">
                <Link
                  href="/#experience"
                  className="inline-flex items-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-6 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.28)] transition hover:-translate-y-0.5 hover:brightness-105"
                >
                  Start onboarding
                </Link>
                <Link
                  href="/cleaners/apply"
                  className="inline-flex items-center rounded-full border border-stone-300 bg-white/90 px-6 py-3 text-sm font-semibold text-slate-800 transition hover:border-stone-400 hover:bg-white"
                >
                  Apply as Cleaner
                </Link>
              </div>
            </div>

            <div className="mt-10 grid gap-3 sm:grid-cols-2">
              {heroCards.map((heroCard) => (
                <article
                  key={heroCard.title}
                  className="rounded-[28px] border border-white/80 bg-white/78 p-5 shadow-[0_20px_50px_rgba(15,34,39,0.07)] backdrop-blur"
                >
                  <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-teal-800">
                    {heroCard.eyebrow}
                  </p>
                  <h2 className="mt-3 text-lg font-semibold tracking-tight text-slate-950">
                    {heroCard.title}
                  </h2>
                  <p className="mt-2 text-sm leading-6 text-slate-600">
                    {heroCard.description}
                  </p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section
          id="experience"
          className="px-4 pb-16 pt-2 sm:px-6 lg:px-8 lg:pb-20"
        >
          <div className="mx-auto max-w-7xl space-y-6">
            <div className="max-w-3xl">
              <p className="text-sm font-semibold text-teal-800">
                Customer onboarding
              </p>
              <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
                Start by creating the account.
              </h2>
              <p className="mt-4 text-lg leading-8 text-slate-600">
                Voice is the fastest path, because Clara can fill the account
                details while the customer speaks. Cleaning requirements and
                scheduling come in the next step after the account exists.
              </p>
            </div>

            <div className="overflow-hidden rounded-[36px] border border-white/90 bg-white/94 shadow-[0_26px_80px_rgba(15,34,39,0.1)]">
              <div className="border-b border-stone-200 bg-[rgba(248,244,238,0.78)] px-5 py-4 sm:px-6">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                  Account setup first
                </p>
                <p className="mt-1 max-w-2xl text-sm leading-6 text-slate-600">
                  This first exchange prepares the account on the right.
                  Cleaning requirements and booking details come immediately
                  after sign-up.
                </p>
              </div>

              <div className="border-b border-stone-200/80 bg-stone-50/80 px-4 py-4 lg:hidden">
                <div className="grid grid-cols-2 rounded-full border border-stone-200 bg-white p-1">
                  <button
                    type="button"
                    onClick={() => setMobileTab("chat")}
                    className={`relative rounded-full px-4 py-3 text-sm font-medium transition ${
                      mobileTab === "chat"
                        ? "bg-teal-700 text-white shadow-sm"
                        : "text-slate-500"
                    }`}
                  >
                    Chat
                  </button>
                  <button
                    type="button"
                    onClick={() => setMobileTab("profile")}
                    className={`relative rounded-full px-4 py-3 text-sm font-medium transition ${
                      mobileTab === "profile"
                        ? "bg-teal-700 text-white shadow-sm"
                        : "text-slate-500"
                    }`}
                  >
                    Profile
                    {shouldShowProfileDot ? (
                      <span className="absolute right-4 top-3 inline-block h-2 w-2 rounded-full bg-amber-400" />
                    ) : null}
                  </button>
                </div>
              </div>

              {errorMessage ? (
                <div className="border-b border-rose-200 bg-rose-50 px-4 py-3">
                  <ErrorMessage message={errorMessage} />
                  <button
                    type="button"
                    onClick={clearError}
                    className={[
                      "mt-2 text-xs font-semibold uppercase tracking-[0.12em]",
                      "text-slate-500 hover:text-slate-700",
                    ].join(" ")}
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}

              {!microphoneSupported ? (
                <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs text-amber-700">
                  Voice streaming is unavailable in this browser. Text chat
                  remains fully supported.
                </div>
              ) : null}

              <div className="flex min-h-[44rem] flex-col lg:min-h-[50rem] lg:flex-row">
                <main
                  className={`min-h-[32rem] min-w-0 flex-1 overflow-hidden ${
                    mobileTab === "chat" ? "block" : "hidden lg:block"
                  }`}
                >
                  <ChatInterface
                    messages={messages}
                    status={status}
                    isVoiceActive={isVoiceActive}
                    onSendText={sendText}
                    onToggleVoice={toggleVoice}
                  />
                </main>

                <div
                  className={`min-h-0 w-full border-t border-stone-200 lg:w-[420px] lg:border-l lg:border-t-0 xl:w-[480px] ${
                    mobileTab === "profile" ? "block" : "hidden lg:block"
                  }`}
                >
                  <ProfileSidebar
                    profile={profile}
                    isSubmitting={isSubmitting}
                    onSubmitAccount={submitAccount}
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        <section
          id="how-it-works"
          className="px-4 pb-24 pt-10 sm:px-6 lg:px-8 lg:pt-14"
        >
          <div className="mx-auto grid max-w-7xl gap-6 xl:grid-cols-[0.7fr_0.3fr]">
            <div className="rounded-[38px] border border-stone-200 bg-[rgba(255,252,247,0.88)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.07)] sm:p-8 lg:p-10">
              <div className="max-w-3xl">
                <p className="text-sm font-semibold uppercase tracking-[0.3em] text-teal-800">
                  How it works
                </p>
                <h2 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
                  Booking begins with context, not intake.
                </h2>
                <p className="mt-4 text-lg leading-8 text-slate-600">
                  Customers create the account without a rigid sign-up form,
                  then continue directly into the actual cleaning request in the
                  same flow.
                </p>
              </div>

              <div className="mt-10 grid gap-4 lg:grid-cols-3">
                {processSteps.map((processStep) => (
                  <article
                    key={processStep.step}
                    className="rounded-[28px] border border-stone-200 bg-white p-6"
                  >
                    <p className="text-sm font-semibold tracking-[0.24em] text-teal-800">
                      {processStep.step}
                    </p>
                    <h3 className="mt-4 text-2xl font-semibold tracking-tight text-slate-950">
                      {processStep.title}
                    </h3>
                    <p className="mt-3 text-sm leading-6 text-slate-600">
                      {processStep.description}
                    </p>
                  </article>
                ))}
              </div>
            </div>

            <article className="rounded-[34px] border border-stone-200 bg-[#102a2f] p-8 text-white shadow-[0_24px_60px_rgba(16,42,47,0.18)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-100">
                For cleaners
              </p>
              <h2 className="mt-4 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Cleaner applications remain easy to find.
              </h2>
              <p className="mt-4 text-base leading-7 text-slate-200">
                The customer path leads the page, while the cleaner application
                route stays available in the header and here for anyone ready to
                apply.
              </p>
              <Link
                href="/cleaners/apply"
                className="mt-6 inline-flex items-center rounded-full bg-white px-5 py-3 text-sm font-semibold text-slate-950 transition hover:bg-stone-100"
              >
                Apply as Cleaner
              </Link>
            </article>
          </div>
        </section>
      </main>
    </div>
  );
}
