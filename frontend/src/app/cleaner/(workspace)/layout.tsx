import type { ReactNode } from "react";

import CleanerWorkspaceShell from "@/features/cleaner-workspace/CleanerWorkspaceShell.client";

export default function CleanerWorkspaceLayout({
  children,
}: {
  children: ReactNode;
}) {
  return <CleanerWorkspaceShell>{children}</CleanerWorkspaceShell>;
}
