"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import ChatInterface from "@/features/onboarding/ChatInterface";
import Header from "@/features/onboarding/Header";
import ProfileSidebar from "@/features/onboarding/ProfileSidebar";
import { useOnboardingLive } from "@/features/onboarding/useOnboardingLive";
import { getStoredUserType } from "@/lib/restClient";

type MobileTab = "chat" | "profile";

export default function OnboardingHome() {
  const router = useRouter();
  const [mobileTab, setMobileTab] = useState<MobileTab>("chat");
  const [redirectingCleaner, setRedirectingCleaner] = useState(false);

  useEffect(() => {
    if (getStoredUserType() !== "cleaner") {
      return;
    }
    setRedirectingCleaner(true);
    router.replace("/cleaner/application-status");
  }, [router]);

  const handleAccountCreated = useCallback(() => {
    router.push("/bookings/new");
  }, [router]);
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

  const shouldShowProfileDot = useMemo(
    () => mobileTab !== "profile" && status !== "connecting",
    [mobileTab, status],
  );

  if (redirectingCleaner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-600">
        Redirecting to your cleaner application...
      </div>
    );
  }

  return (
    <div className="flex h-dvh min-h-0 flex-col overflow-hidden bg-white text-slate-900">
      <Header />

      <div className="border-b border-slate-200 bg-white lg:hidden">
        <div className="grid grid-cols-2">
          <button
            type="button"
            onClick={() => setMobileTab("chat")}
            className={`relative px-4 py-3 text-sm font-medium ${
              mobileTab === "chat"
                ? "border-b-2 border-teal-600 text-teal-700"
                : "text-slate-500"
            }`}
          >
            Chat
          </button>
          <button
            type="button"
            onClick={() => setMobileTab("profile")}
            className={`relative px-4 py-3 text-sm font-medium ${
              mobileTab === "profile"
                ? "border-b-2 border-teal-600 text-teal-700"
                : "text-slate-500"
            }`}
          >
            Profile
            {shouldShowProfileDot ? (
              <span className="absolute right-4 top-3 inline-block h-2 w-2 rounded-full bg-rose-500" />
            ) : null}
          </button>
        </div>
      </div>

      {errorMessage ? (
        <div className="px-4 py-3">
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
          Voice streaming is unavailable in this browser. Text chat remains
          fully supported.
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <main
          className={`min-h-0 min-w-0 flex-1 overflow-hidden ${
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
          className={`min-h-0 w-full border-l border-slate-200 lg:w-[420px] xl:w-[480px] ${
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
  );
}
