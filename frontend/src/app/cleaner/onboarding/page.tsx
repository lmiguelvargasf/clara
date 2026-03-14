import { Suspense } from "react";

import CleanerSetupOnboarding from "@/features/cleaner-onboarding/CleanerSetupOnboarding.client";

function CleanerOnboardingFallback() {
  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <main className="relative mx-auto max-w-5xl">
        <section className="rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]">
          <p className="text-sm text-slate-600">
            Loading cleaner onboarding...
          </p>
        </section>
      </main>
    </div>
  );
}

export default function CleanerOnboardingPage() {
  return (
    <Suspense fallback={<CleanerOnboardingFallback />}>
      <CleanerSetupOnboarding />
    </Suspense>
  );
}
