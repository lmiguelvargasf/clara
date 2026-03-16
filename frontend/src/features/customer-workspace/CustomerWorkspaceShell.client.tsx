"use client";

import { motion } from "motion/react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useCallback, useEffect, useState } from "react";

import { useAuthSession } from "@/features/auth/useAuthSession";
import { useProfilePicture } from "@/features/auth/useProfilePicture";
import { fadeIn } from "@/lib/motionVariants";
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

function ShellSkeleton() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <aside className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-20 lg:flex lg:w-[250px] lg:flex-col lg:border-r lg:border-border lg:bg-surface">
        <div className="flex h-full flex-col px-5 py-5">
          <div className="flex items-center gap-2.5 px-2">
            <div className="skeleton h-9 w-9 rounded-xl" />
            <div className="skeleton h-5 w-16" />
          </div>
          <nav className="mt-8 flex flex-1 flex-col gap-2">
            <div className="skeleton h-10 w-full rounded-xl" />
            <div className="skeleton h-10 w-full rounded-xl" />
            <div className="skeleton h-10 w-full rounded-xl" />
          </nav>
          <div className="border-t border-border pt-4">
            <div className="flex items-center gap-3 px-2">
              <div className="skeleton h-9 w-9 rounded-xl" />
              <div className="skeleton h-4 w-24" />
            </div>
          </div>
        </div>
      </aside>

      <header className="flex items-center justify-between border-b border-border bg-surface/80 px-4 py-3 backdrop-blur-xl lg:hidden">
        <div className="skeleton h-9 w-9 rounded-full" />
        <div className="flex items-center gap-2">
          <div className="skeleton h-8 w-8 rounded-lg" />
          <div className="skeleton h-5 w-12" />
        </div>
        <div className="flex items-center gap-1.5">
          <div className="skeleton h-9 w-9 rounded-full" />
          <div className="skeleton h-9 w-9 rounded-full" />
        </div>
      </header>

      <main className="lg:pl-[250px]">
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          <div className="space-y-6">
            <div className="space-y-3">
              <div className="skeleton h-3 w-24" />
              <div className="skeleton h-8 w-56" />
              <div className="skeleton h-4 w-80" />
            </div>
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="skeleton h-24 rounded-2xl" />
              <div className="skeleton h-24 rounded-2xl" />
              <div className="skeleton h-24 rounded-2xl" />
            </div>
            <div className="skeleton h-64 rounded-2xl" />
          </div>
        </div>
      </main>
    </div>
  );
}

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
      router.replace(
        !userId
          ? "/login"
          : userType === "cleaner"
            ? "/cleaner/dashboard"
            : "/",
      );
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
    return <ShellSkeleton />;
  }

  return (
    <div className="min-h-screen bg-background text-foreground">
      <CustomerSidebar displayName={displayName} avatarUrl={avatarUrl} />

      <CustomerMobileHeader onMenuOpen={() => setDrawerOpen(true)} />
      <CustomerMobileDrawer open={drawerOpen} onClose={closeDrawer} />

      <motion.main
        className="lg:pl-[250px]"
        variants={fadeIn}
        initial="hidden"
        animate="visible"
        transition={{ duration: 0.3, ease: "easeOut" }}
      >
        <div className="mx-auto max-w-5xl px-4 py-6 sm:px-6 sm:py-8 lg:px-8">
          {children}
        </div>
      </motion.main>
    </div>
  );
}
