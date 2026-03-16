"use client";

type Props = {
  name?: string | null;
};

export default function AccountTransitionOverlay({ name }: Props) {
  return (
    <div
      className="flex min-h-screen flex-col items-center justify-center gap-6 bg-background text-foreground"
      aria-live="polite"
    >
      <span
        aria-hidden="true"
        className="h-10 w-10 rounded-full border-2 border-teal border-t-transparent animate-spin"
      />
      <p className="font-display text-2xl font-semibold tracking-tight text-foreground">
        {`Almost ready${name ? `, ${name}` : ""}.`}
      </p>
    </div>
  );
}
