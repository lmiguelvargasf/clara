import Link from "next/link";

import AuthShell from "@/features/auth/AuthShell";
import LoginForm from "@/features/auth/LoginForm";

export default function CleanerLoginPage() {
  return (
    <AuthShell
      eyebrow="Cleaner login"
      title="Access your cleaner account."
      description="Use the credentials from your cleaner application to check review status, set your hourly rate, connect payouts, and move straight into the cleaner workspace once approval is complete."
      highlights={[
        "Cleaner login stays separate from customer booking access.",
        "Pending applications can keep setup moving after sign-in.",
        "Cleaner profile details can be updated without touching identity documents.",
      ]}
    >
      <LoginForm
        eyebrow="Cleaner access"
        title="Continue as a cleaner"
        description="Applied already? Use the email and password from your cleaner application. Clara will open your cleaner profile first so you can finish hourly rate and payout setup while review continues."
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
