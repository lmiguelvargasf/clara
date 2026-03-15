import type { ReactNode } from "react";

import CustomerWorkspaceShell from "@/features/customer-workspace/CustomerWorkspaceShell.client";

export default function CustomerLayout({ children }: { children: ReactNode }) {
  return <CustomerWorkspaceShell>{children}</CustomerWorkspaceShell>;
}
