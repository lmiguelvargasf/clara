import { Suspense } from "react";

import CustomerAddressOnboarding from "@/features/customer-onboarding/CustomerAddressOnboarding.client";
import AccountTransitionOverlay from "@/features/onboarding/AccountTransitionOverlay";

export default function CustomerOnboardingPage() {
  return (
    <Suspense fallback={<AccountTransitionOverlay />}>
      <CustomerAddressOnboarding />
    </Suspense>
  );
}
