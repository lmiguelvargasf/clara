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
