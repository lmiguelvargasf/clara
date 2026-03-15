"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { startTransition, useEffect, useState } from "react";

import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import ThemeToggle from "@/features/onboarding/ThemeToggle";
import {
  clearStoredAuth,
  hasUnlockedCleanerProfile,
  restGetMe,
  type User,
} from "@/lib/restClient";

import CleanerBottomBar from "./CleanerBottomBar";
import CleanerSidebar from "./CleanerSidebar";

type CleanerWorkspaceShellProps = {
  children: ReactNode;
};

export default function CleanerWorkspaceShell({
  children,
}: CleanerWorkspaceShellProps) {
  const router = useRouter();
  const { isReady, userId, userType } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isReady) return;

    if (!userId || userType !== "cleaner") {
      router.replace(userId ? "/profile" : "/login");
      return;
    }

    let active = true;
    setLoading(true);

    restGetMe()
      .then((response) => {
        if (!active) return;

        const status = response.cleaner_profile?.background_check_status;

        if (status !== "verified") {
          router.replace("/cleaner/application-status");
          return;
        }

        if (!hasUnlockedCleanerProfile(response)) {
          router.replace("/cleaner/onboarding");
          return;
        }

        setUser(response);
      })
      .catch(() => {
        if (!active) return;
        router.replace("/login");
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [isReady, userId, userType, router]);

  const { imageUrl: avatarUrl } = useProfilePicture({
    enabled: Boolean(user?.profile_picture_url && userId),
    refreshKey: 0,
  });

  const displayName = user
    ? [user.first_name, user.last_name].filter(Boolean).join(" ") || null
    : null;

  if (!isReady || loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background text-foreground">
        <div className="flex items-center gap-3">
          <span className="relative flex h-2.5 w-2.5">
            <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
          </span>
          <p className="text-sm text-muted">Loading your workspace&hellip;</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <CleanerSidebar displayName={displayName} avatarUrl={avatarUrl} />

      <div className="lg:hidden">
        <header className="flex items-center justify-between border-b border-border bg-surface/80 px-4 py-3 backdrop-blur-xl">
          <Link href="/cleaner/dashboard" className="flex items-center gap-2">
            <div className="h-8 w-8 shrink-0 overflow-hidden rounded-lg ring-1 ring-border">
              <Image
                src="/favicon.svg"
                alt=""
                aria-hidden="true"
                width={32}
                height={32}
                unoptimized
                className="h-full w-full object-contain"
              />
            </div>
            <span className="font-display text-base font-semibold text-foreground">
              Clara
            </span>
          </Link>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <button
              type="button"
              onClick={() => {
                clearStoredAuth();
                startTransition(() => {
                  router.push("/");
                });
              }}
              aria-label="Log out"
              className="relative flex h-9 w-9 items-center justify-center rounded-full border border-border bg-surface/80 text-muted transition hover:border-rose-300 hover:text-rose-500 dark:hover:border-rose-500/40 dark:hover:text-rose-400"
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="h-4 w-4"
              >
                <path d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4" />
                <polyline points="16 17 21 12 16 7" />
                <line x1="21" y1="12" x2="9" y2="12" />
              </svg>
            </button>
          </div>
        </header>
      </div>

      <main className="pb-20 lg:pl-64 lg:pb-0">
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </div>
      </main>

      <CleanerBottomBar />
    </div>
  );
}

export type { User };
