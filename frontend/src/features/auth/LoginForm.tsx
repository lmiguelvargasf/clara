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
      <form onSubmit={handleSubmit} className="space-y-5">
        <div>
          <label
            htmlFor="email"
            className="block text-xs font-semibold uppercase tracking-[0.16em] text-muted"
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
            className="mt-2 block w-full rounded-2xl border border-border bg-surface-alt px-4 py-3 text-sm text-foreground outline-none transition focus:border-teal-light focus:bg-surface focus:ring-1 focus:ring-teal-light/30"
          />
        </div>
        <div>
          <label
            htmlFor="password"
            className="block text-xs font-semibold uppercase tracking-[0.16em] text-muted"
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
            className="mt-2 block w-full rounded-2xl border border-border bg-surface-alt px-4 py-3 text-sm text-foreground outline-none transition focus:border-teal-light focus:bg-surface focus:ring-1 focus:ring-teal-light/30"
          />
        </div>
        {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
        <button
          type="submit"
          disabled={loading}
          className="flex w-full justify-center rounded-full bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Signing in..." : submitLabel}
        </button>
      </form>
      {footer ? <div className="mt-6">{footer}</div> : null}
    </>
  );
}
