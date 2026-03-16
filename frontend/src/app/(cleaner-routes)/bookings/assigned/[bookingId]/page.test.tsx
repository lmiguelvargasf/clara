import { redirect } from "next/navigation";

import LegacyCleanerAssignedBookingPage from "@/app/(cleaner-routes)/bookings/assigned/[bookingId]/page";

vi.mock("next/navigation", () => ({
  redirect: vi.fn(),
}));

test("redirects the legacy cleaner booking detail route to the workspace route", async () => {
  await LegacyCleanerAssignedBookingPage({
    params: Promise.resolve({ bookingId: "55" }),
  });

  expect(redirect).toHaveBeenCalledWith("/cleaner/bookings/assigned/55");
});
