"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import { restGetMe, type User } from "@/lib/restClient";

type ProfileField = {
  isMissing?: boolean;
  label: string;
  value: string;
};

function getDisplayName(user: User | null): string {
  return `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();
}

function getMonogram(user: User | null): string {
  const displayName = getDisplayName(user);
  if (displayName) {
    return displayName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }

  return user?.email?.[0]?.toUpperCase() ?? "C";
}

function getProfileFields(user: User): ProfileField[] {
  return [
    {
      label: "Email",
      value: user.email,
    },
    {
      isMissing: !user.phone_number?.trim(),
      label: "Phone number",
      value: user.phone_number?.trim() || "Add your phone number",
    },
  ];
}

function getRecommendedItems(user: User | null): string[] {
  if (!user) {
    return [];
  }

  const items: string[] = [];
  if (!user.phone_number?.trim()) {
    items.push("a phone number");
  }
  if (!user.profile_picture_url) {
    items.push("a profile photo");
  }
  return items;
}

function formatList(items: string[]): string {
  if (items.length <= 1) {
    return items[0] ?? "";
  }
  if (items.length === 2) {
    return `${items[0]} and ${items[1]}`;
  }
  return `${items.slice(0, -1).join(", ")}, and ${items.at(-1)}`;
}

export default function NewBookingPage() {
  const { isReady, userId, userType } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || !userId) {
      if (isReady && !userId) {
        setUser(null);
        setLoading(false);
        setErrorMessage(null);
      }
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
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load your booking space.";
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

  const displayName = getDisplayName(user);
  const headingName = user?.first_name?.trim() || displayName || "there";
  const recommendedItems = getRecommendedItems(user);
  const { imageUrl: profilePictureSrc } = useProfilePicture({
    enabled: Boolean(user?.profile_picture_url && userId),
    refreshKey: 0,
  });

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-7xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Booking
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            {user
              ? `Welcome back, ${headingName}.`
              : "Your Clara booking space is waiting."}
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Booking lands here next. Until that workflow is wired up, Clara
            keeps the signed-in customer path focused on one clear next step and
            one clear place for profile details.
          </p>
        </section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            {!isReady || loading ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <p className="text-sm text-slate-600">
                  Loading your booking space...
                </p>
              </section>
            ) : null}

            {errorMessage ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <ErrorMessage message={errorMessage} />
              </section>
            ) : null}

            {isReady && !userId ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Sign in to reach booking
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Booking is tied to the customer account so Clara can keep the
                  profile, context, and next-step actions together.
                </p>
              </section>
            ) : null}

            {isReady && userType === "cleaner" ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Booking is not available here yet
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Clara keeps this area focused on the booking flow, so the
                  cleaner path stays anchored in profile and application status.
                </p>
              </section>
            ) : null}

            {isReady && user && user.user_type === "customer" ? (
              <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Next step
                </p>
                <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                  Book a cleaning
                </h2>
                <p className="mt-4 max-w-2xl text-sm leading-6 text-slate-600">
                  The real booking flow lands next. For now, this page keeps the
                  customer journey intentional after login and gives Clara one
                  focused handoff instead of a dead end.
                </p>

                <div className="mt-6 flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={true}
                    className="inline-flex cursor-not-allowed items-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white opacity-70"
                  >
                    Book a cleaning
                  </button>
                  <Link
                    href="/profile"
                    className="inline-flex items-center rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                  >
                    Open profile
                  </Link>
                </div>

                <p className="mt-6 text-sm leading-6 text-slate-500">
                  This button stays inactive until the real booking flow is
                  added in the next task.
                </p>
              </section>
            ) : null}
          </div>

          <aside className="space-y-6">
            {user ? (
              <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <div className="flex items-start gap-4">
                  {profilePictureSrc ? (
                    <Image
                      src={profilePictureSrc}
                      alt={`${displayName || user.email} profile`}
                      width={64}
                      height={64}
                      unoptimized={true}
                      className="h-16 w-16 rounded-[24px] object-cover shadow-[0_18px_40px_rgba(15,118,110,0.18)]"
                    />
                  ) : (
                    <div className="flex h-16 w-16 items-center justify-center rounded-[24px] bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-lg font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)]">
                      {getMonogram(user)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                      Your profile
                    </p>
                    <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {displayName || user.email}
                    </h2>
                    <p className="mt-2 truncate text-sm text-slate-600">
                      {user.email}
                    </p>
                  </div>
                </div>

                <div className="mt-6 space-y-3">
                  {getProfileFields(user).map((field) => (
                    <div
                      key={field.label}
                      className="rounded-[22px] border border-stone-200 bg-white px-4 py-4"
                    >
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                        {field.label}
                      </p>
                      <p
                        className={`mt-2 text-sm leading-6 ${
                          field.isMissing ? "text-amber-700" : "text-slate-700"
                        }`}
                      >
                        {field.value}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            {user && recommendedItems.length > 0 ? (
              <section className="rounded-[30px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">
                  Nice to add
                </p>
                <p className="mt-3 text-lg font-semibold tracking-tight text-slate-950">
                  Add {formatList(recommendedItems)}.
                </p>
                <p className="mt-3 text-sm leading-6 text-slate-600">
                  These details help Clara keep the booking handoff clean once
                  the scheduling flow is live.
                </p>
                <Link
                  href="/profile"
                  className="mt-5 inline-flex items-center rounded-full border border-amber-300 bg-white px-4 py-2 text-sm font-semibold text-slate-900 transition hover:bg-amber-50"
                >
                  Update profile
                </Link>
              </section>
            ) : null}

            <AccountActionCluster
              description={null}
              isReadyOverride={Boolean(user) || isReady}
              logoutRedirectHref="/"
              showPrimaryLink={false}
              showProfileLink={!user}
              title="Shortcuts"
              userTypeOverride={user?.user_type ?? null}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
