import Link from "next/link";

import AuthShell from "@/features/auth/AuthShell";
import LoginForm from "@/features/auth/LoginForm";

export default function CustomerLoginPage() {
  return (
    <AuthShell
      eyebrow="Customer login"
      title="Welcome back to Clara."
      description="Sign in to keep your account current, review the details Clara already knows, and move into your booking space."
      highlights={[
        "Customer login leads straight into the Clara booking placeholder.",
        "Profile details stay editable so the account never feels unfinished.",
        "Cleaner access remains separate to keep the paths obvious.",
      ]}
    >
      <LoginForm
        eyebrow="Customer access"
        title="Continue as a customer"
        description="Use the customer account you created with Clara on the home page. After login, you will land in your Clara booking space."
        submitLabel="Login as customer"
        footer={
          <>
            <Link
              href="/#experience"
              className="block text-sm font-medium text-slate-700 transition hover:text-slate-950"
            >
              Need an account? Start the Clara onboarding on the home page.
            </Link>
            <Link
              href="/login/cleaner"
              className="block text-sm font-medium text-teal-700 transition hover:text-teal-800"
            >
              Looking for cleaner access? Use cleaner login instead.
            </Link>
          </>
        }
      />
    </AuthShell>
  );
}
