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
  description: string;
  eyebrow: string;
  footer?: ReactNode;
  submitLabel: string;
  title: string;
};

export default function LoginForm({
  description,
  eyebrow,
  footer,
  submitLabel,
  title,
}: LoginFormProps) {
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
    <div className="mx-auto w-full max-w-xl space-y-6">
      <div className="space-y-3">
        <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
          {eyebrow}
        </p>
        <h2 className="font-display text-4xl font-semibold tracking-tight text-slate-950">
          {title}
        </h2>
        <p className="max-w-lg text-sm leading-6 text-slate-600 sm:text-base">
          {description}
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="space-y-5 rounded-[30px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)]"
      >
        <div>
          <label
            htmlFor="email"
            className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"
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
            className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none transition focus:border-teal-600 focus:bg-white"
          />
        </div>
        <div>
          <label
            htmlFor="password"
            className="block text-xs font-semibold uppercase tracking-[0.16em] text-slate-500"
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
            className="mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none transition focus:border-teal-600 focus:bg-white"
          />
        </div>
        {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
        <button
          type="submit"
          disabled={loading}
          className="flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {loading ? "Logging in..." : submitLabel}
        </button>
      </form>

      {footer ? <div className="space-y-3">{footer}</div> : null}
    </div>
  );
}
