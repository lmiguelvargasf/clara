import type { RestUserType } from "@/lib/restClient";

export type SessionLink = {
  href: string;
  label: string;
};

export function getPrimarySessionLink(userType: RestUserType): SessionLink {
  if (userType === "cleaner") {
    return { href: "/cleaner/application-status", label: "Application status" };
  }
  return { href: "/bookings/new", label: "Book a cleaning" };
}

export function getRoleLabel(userType: RestUserType): string {
  if (userType === "cleaner") {
    return "Cleaner account";
  }
  if (userType === "admin") {
    return "Admin account";
  }
  return "Customer account";
}
