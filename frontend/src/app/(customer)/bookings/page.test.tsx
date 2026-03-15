import { render, screen, waitFor } from "@testing-library/react";

import BookingsHomePage from "@/app/(customer)/bookings/page";
import { restGetMyBookings, storeAuthSession } from "@/lib/restClient";

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    restGetMyBookings: vi.fn(),
  };
});

const mockedRestGetMyBookings = vi.mocked(restGetMyBookings);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetMyBookings.mockReset();
});

test("shows the welcome empty state when there are no bookings", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBookings.mockResolvedValue([]);

  render(<BookingsHomePage />);

  expect(
    await screen.findByRole("heading", { name: "Welcome to Clara" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Book your first cleaning" }),
  ).toHaveAttribute("href", "/bookings/new");
});

test("shows the next cleaning hero card when bookings exist", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBookings.mockResolvedValue([
    {
      id: 55,
      status: "confirmed",
      service_date: "2026-03-20",
      start_hour: 9,
      end_hour: 12,
      duration_hours: 3,
      currency: "USD",
      quoted_hourly_rate_cents: 5000,
      gross_amount_cents: 15000,
      platform_fee_cents: 3000,
      cleaner_payout_cents: 12000,
      notes: null,
      mission_brief: null,
      cleaning_estimate: null,
      has_private_photo: false,
      address: {
        address_line1: "123 Main St",
        address_line2: null,
        city: "San Francisco",
        state: "CA",
        postal_code: "94110",
        country_code: "US",
        formatted: null,
        address_instructions: null,
      },
      cleaner: {
        cleaner_id: 7,
        first_name: "Casey",
        last_name: "Cleaner",
        profile_picture_url: null,
      },
      payment_status: "succeeded",
      payout_status: null,
    },
  ]);

  render(<BookingsHomePage />);

  await waitFor(() => {
    expect(screen.getByText("Casey Cleaner")).toBeInTheDocument();
  });
  expect(screen.getByText("Next cleaning")).toBeInTheDocument();
});
