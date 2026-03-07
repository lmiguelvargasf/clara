import Image from "next/image";
import Link from "next/link";

const navLinks = [
  { href: "/#experience", label: "Start here" },
  { href: "/#how-it-works", label: "How it works" },
] as const;

export default function Header() {
  return (
    <header className="sticky top-0 z-30 border-b border-stone-200/70 bg-[rgba(250,246,239,0.82)] backdrop-blur-xl">
      <div className="mx-auto flex min-h-20 w-full max-w-7xl items-center gap-4 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="flex items-center gap-3">
          <div className="h-11 w-11 overflow-hidden rounded-2xl ring-1 ring-stone-200">
            <Image
              src="/favicon.svg"
              alt=""
              aria-hidden="true"
              width={44}
              height={44}
              className="h-full w-full"
            />
          </div>
          <div>
            <p className="font-display text-2xl font-semibold tracking-tight text-slate-950">
              Clara
            </p>
            <p className="text-sm font-medium text-slate-600">
              Every home has context.
            </p>
          </div>
        </Link>

        <nav className="ml-auto hidden items-center gap-6 lg:flex">
          {navLinks.map((navLink) => (
            <Link
              key={navLink.href}
              href={navLink.href}
              className="text-sm font-medium text-slate-600 transition hover:text-slate-950"
            >
              {navLink.label}
            </Link>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3 lg:ml-0">
          <Link
            href="/cleaners/apply"
            className="inline-flex items-center rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 transition hover:border-teal-300 hover:bg-teal-100"
          >
            Apply as Cleaner
          </Link>
          <Link
            href="/login"
            className="rounded-full border border-transparent px-2 py-2 text-sm font-medium text-slate-600 transition hover:text-slate-950"
          >
            Login
          </Link>
        </div>
      </div>
    </header>
  );
}
