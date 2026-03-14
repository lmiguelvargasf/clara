import Image from "next/image";
import Link from "next/link";

import HeaderAuthActions from "@/features/auth/HeaderAuthActions.client";
import ThemeToggle from "@/features/onboarding/ThemeToggle";

const navLinks = [
  { href: "/#experience", label: "Experience" },
  { href: "/#how-it-works", label: "How it works" },
] as const;

export default function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex min-h-16 w-full max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="h-9 w-9 overflow-hidden rounded-xl ring-1 ring-border">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={36}
              height={36}
              className="h-full w-full"
            />
          </div>
          <div>
            <p className="font-display text-xl font-semibold leading-none tracking-tight text-foreground">
              Clara
            </p>
            <p className="text-[11px] font-medium tracking-wide text-muted">
              Every home has context
            </p>
          </div>
        </Link>

        <nav className="ml-auto hidden items-center gap-5 lg:flex">
          {navLinks.map((navLink) => (
            <Link
              key={navLink.href}
              href={navLink.href}
              className="text-sm font-medium text-muted transition hover:text-foreground"
            >
              {navLink.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-2 lg:ml-0">
          <ThemeToggle />
          <HeaderAuthActions />
        </div>
      </div>
    </header>
  );
}
