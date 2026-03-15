"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { navItems } from "./CleanerSidebar";

export default function CleanerBottomBar() {
  const pathname = usePathname();

  return (
    <nav className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-surface/80 backdrop-blur-xl lg:hidden">
      <div className="mx-auto flex max-w-lg items-stretch">
        {navItems.map((item) => {
          const isActive = pathname === item.href;
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-1 flex-col items-center gap-0.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-2 text-[10px] font-semibold transition ${
                isActive
                  ? "text-teal dark:text-teal-bright"
                  : "text-muted hover:text-foreground"
              }`}
            >
              <span
                className={
                  isActive
                    ? "text-teal dark:text-teal-bright"
                    : "text-muted-foreground"
                }
              >
                {item.icon}
              </span>
              {item.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
