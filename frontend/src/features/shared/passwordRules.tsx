"use client";

export type PasswordRule = {
  key: string;
  label: string;
  test: (password: string) => boolean;
};

export const PASSWORD_RULES: readonly PasswordRule[] = [
  {
    key: "length",
    label: "At least 8 characters",
    test: (p: string) => p.length >= 8,
  },
  {
    key: "uppercase",
    label: "One uppercase letter",
    test: (p: string) => /[A-Z]/.test(p),
  },
  {
    key: "lowercase",
    label: "One lowercase letter",
    test: (p: string) => /[a-z]/.test(p),
  },
  {
    key: "number",
    label: "One number",
    test: (p: string) => /[0-9]/.test(p),
  },
  {
    key: "special",
    label: "One special character",
    test: (p: string) => /[^A-Za-z0-9]/.test(p),
  },
] as const;

export function PasswordChecklist({ password }: { password: string }) {
  if (!password) return null;
  return (
    <ul className="mt-3 space-y-1.5">
      {PASSWORD_RULES.map((rule) => {
        const passed = rule.test(password);
        return (
          <li key={rule.key} className="flex items-center gap-2 text-xs">
            <span
              className={`inline-block h-1.5 w-1.5 rounded-full transition-colors duration-200 ${
                passed
                  ? "bg-teal dark:bg-teal-bright"
                  : "bg-muted-foreground/40"
              }`}
            />
            <span
              className={`transition-colors duration-200 ${
                passed ? "text-foreground" : "text-muted-foreground"
              }`}
            >
              {rule.label}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
