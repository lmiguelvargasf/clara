import Image from "next/image";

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
    </header>
  );
}
