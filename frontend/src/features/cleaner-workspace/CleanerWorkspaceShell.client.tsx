"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";

import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import ThemeToggle from "@/features/onboarding/ThemeToggle";
import {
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

        if (
          response.cleaner_profile?.background_check_status === "verified" &&
          !hasUnlockedCleanerProfile(response)
        ) {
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
            <div className="h-8 w-8 overflow-hidden rounded-lg ring-1 ring-border">
              <Image
                src="/favicon.svg"
                alt=""
                aria-hidden="true"
                width={32}
                height={32}
                className="h-full w-full"
              />
            </div>
            <span className="font-display text-base font-semibold text-foreground">
              Clara
            </span>
          </Link>
          <ThemeToggle />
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
