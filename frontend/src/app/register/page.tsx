import Link from "next/link";

import RegisterForm from "@/features/auth/RegisterForm";

export default function RegisterPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center py-2">
      <main className="flex w-full flex-1 flex-col items-center justify-center px-20 text-center">
        <RegisterForm />
        <div className="mt-6">
          <Link
            href="/"
            className="text-sm font-medium text-indigo-600 hover:text-indigo-500 dark:text-indigo-400 dark:hover:text-indigo-300"
          >
            ← Back to Home
          </Link>
        </div>
        <div className="mt-3">
          <Link
            href="/cleaners/apply"
            className="text-sm font-medium text-teal-700 hover:text-teal-800"
          >
            Apply as a cleaner
          </Link>
        </div>
      </main>
    </div>
  );
}
