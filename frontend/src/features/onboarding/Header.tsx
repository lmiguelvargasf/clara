export default function Header() {
  return (
    <header className="z-20 flex h-16 shrink-0 items-center border-b border-slate-200 bg-white px-6">
      <div className="flex items-center gap-3">
        <div className="grid h-9 w-9 place-content-center rounded-lg bg-teal-50 text-teal-700">
          <svg
            viewBox="0 0 24 24"
            role="img"
            aria-label="Clara logo"
            className="h-5 w-5 fill-current"
          >
            <title>Clara logo</title>
            <path d="M12 2.5C9.4 2.5 7.3 4.6 7.3 7.2c0 1.9 1 3.5 2.6 4.3-.1.5-.4 1.3-1 2-1 1.3-2.3 2-3.9 2.3-.4.1-.7.4-.7.9 0 .4.3.8.7.9 1 .2 1.8.6 2.4 1.2.9.9 1.2 2 1.2 3.5 0 1.1.9 2 2 2s2-.9 2-2c0-1.9.5-3.3 1.6-4.5.8-.8 1.8-1.4 2.9-1.8 2.1-.8 3.6-2.8 3.6-5.2 0-3-2.4-5.4-5.4-5.4-1 0-1.9.3-2.7.7-.6-1.9-2.3-3.3-4.3-3.3Zm0 1.8c1.4 0 2.5 1.1 2.5 2.5v.2c0 .4.2.8.6.9.2.1.5 0 .7-.1.6-.4 1.2-.6 1.9-.6 2 0 3.6 1.6 3.6 3.6 0 1.6-1 3-2.5 3.5-1.4.5-2.6 1.2-3.6 2.2-1.4 1.4-2.1 3.2-2.1 5.7 0 .1-.1.2-.2.2s-.2-.1-.2-.2c0-1.9-.5-3.5-1.7-4.7-.5-.5-1-.8-1.6-1.1 1-.5 1.9-1.2 2.6-2.2 1-1.3 1.3-2.7 1.3-3.4 0-.4-.2-.7-.6-.9-1.3-.5-2.1-1.8-2.1-3.2 0-1.6 1.3-2.9 2.9-2.9Z" />
          </svg>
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
