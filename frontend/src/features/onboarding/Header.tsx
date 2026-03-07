import Image from "next/image";
import Link from "next/link";

export default function Header() {
  return (
    <header className="z-20 flex h-16 shrink-0 items-center border-b border-slate-200 bg-white px-6">
      <div className="flex items-center gap-3">
        <div className="h-9 w-9 overflow-hidden rounded-lg">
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
          <p className="text-lg font-semibold tracking-tight text-slate-900">
            Clara
          </p>
        </div>
      </div>
      <nav className="ml-auto flex items-center gap-3">
        <Link
          href="/cleaners/apply"
          className="rounded-full border border-teal-200 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-700 transition hover:border-teal-300 hover:bg-teal-100"
        >
          Apply as Cleaner
        </Link>
        <Link
          href="/login"
          className="text-sm font-medium text-slate-600 transition hover:text-slate-900"
        >
          Login
        </Link>
      </nav>
    </header>
  );
}
