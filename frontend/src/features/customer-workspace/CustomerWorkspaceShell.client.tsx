"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";

import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import {
  restGetMe,
  restGetMySavedAddresses,
  type User,
} from "@/lib/restClient";

import CustomerMobileDrawer from "./CustomerMobileDrawer";
import CustomerMobileHeader from "./CustomerMobileHeader";
import CustomerSidebar from "./CustomerSidebar";

type CustomerWorkspaceShellProps = {
  children: ReactNode;
};

export default function CustomerWorkspaceShell({
  children,
}: CustomerWorkspaceShellProps) {
  const router = useRouter();
  const { isReady, userId, userType } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);

  useEffect(() => {
    if (!isReady) return;

    if (!userId || userType !== "customer") {
      router.replace(userId ? "/" : "/login");
      return;
    }

    let active = true;
    setLoading(true);

    Promise.all([restGetMe(), restGetMySavedAddresses()])
      .then(([me, addresses]) => {
        if (!active) return;

        if (addresses.length === 0) {
          router.replace("/onboarding/customer");
          return;
        }

        setUser(me);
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

  const closeDrawer = useCallback(() => setDrawerOpen(false), []);

  if (!isReady || loading || !user) {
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
    <div className="min-h-screen bg-background text-foreground">
      <CustomerSidebar displayName={displayName} avatarUrl={avatarUrl} />

      <CustomerMobileHeader onMenuOpen={() => setDrawerOpen(true)} />
      <CustomerMobileDrawer open={drawerOpen} onClose={closeDrawer} />

      <main className="lg:pl-72">
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </div>
      </main>
    </div>
  );
}
