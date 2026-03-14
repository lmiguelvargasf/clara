"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";

import { ErrorMessage } from "@/components/ui";
import {
  getPostAuthRedirect,
  restLogin,
  storeAuthSession,
} from "@/lib/restClient";

type LoginFormProps = {
  footer?: ReactNode;
  submitLabel: string;
};

export default function LoginForm({ footer, submitLabel }: LoginFormProps) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setErrorMessage(null);
    try {
      const result = await restLogin({ email, password });
      storeAuthSession({
        token: result.token,
        userId: String(result.user.id),
        userType: result.user.user_type,
      });
      if (result.reactivated) {
        sessionStorage.setItem("toastMessage", "Account has been reactivated.");
      }
      router.replace(getPostAuthRedirect(result.user));
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : "Login failed.";
      setErrorMessage(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="email"
            className="block text-[13px] font-medium text-muted"
          >
            Email
          </label>
          <input
            id="email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            autoComplete="email"
            placeholder="you@example.com"
            className="mt-1.5 block w-full rounded-xl border border-border bg-surface-alt/80 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground outline-none transition duration-200 focus:border-teal-light focus:bg-surface focus:ring-2 focus:ring-teal-light/20"
          />
        </div>
        <div>
          <label
            htmlFor="password"
            className="block text-[13px] font-medium text-muted"
          >
            Password
          </label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            autoComplete="current-password"
            className="mt-1.5 block w-full rounded-xl border border-border bg-surface-alt/80 px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground outline-none transition duration-200 focus:border-teal-light focus:bg-surface focus:ring-2 focus:ring-teal-light/20"
          />
        </div>
        {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
        <button
          type="submit"
          disabled={loading}
          className="mt-2 flex w-full justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-2.5 text-sm font-semibold text-white shadow-[0_4px_12px_rgba(15,118,110,0.3)] transition duration-200 hover:shadow-[0_8px_24px_rgba(15,118,110,0.35)] hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Signing in..." : submitLabel}
        </button>
      </form>
      {footer ? <div className="mt-6">{footer}</div> : null}
    </>
  );
}
