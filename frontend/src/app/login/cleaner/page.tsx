import Link from "next/link";

import AuthShell from "@/features/auth/AuthShell";
import LoginForm from "@/features/auth/LoginForm";

export default function CleanerLoginPage() {
  return (
    <AuthShell
      eyebrow="Cleaner login"
      title="Access your cleaner account."
      description="Use the credentials from your cleaner application to check review status. Once Clara verifies the cleaner profile, you will finish hourly rate and payout onboarding before the full profile opens."
      highlights={[
        "Cleaner login stays separate from customer booking access.",
        "Pending applications still stay visible after sign-in.",
        "Cleaner profile details can be updated without touching identity documents.",
      ]}
    >
      <LoginForm
        eyebrow="Cleaner access"
        title="Continue as a cleaner"
        description="Applied already? Use the email and password from your cleaner application. Pending accounts open the status page, and verified accounts move through the final setup flow before profile access."
        submitLabel="Login as cleaner"
        footer={
          <>
            <Link
              href="/cleaners/apply"
              className="block text-sm font-medium text-slate-700 transition hover:text-slate-950"
            >
              Need a cleaner account? Start the cleaner application.
            </Link>
            <Link
              href="/login/customer"
              className="block text-sm font-medium text-teal-700 transition hover:text-teal-800"
            >
              Looking for customer booking access? Use customer login instead.
            </Link>
          </>
        }
      />
    </AuthShell>
  );
}
