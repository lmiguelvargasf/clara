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

test("highlights the closest upcoming booking first", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBookings.mockResolvedValue([
    {
      id: 56,
      status: "confirmed",
      service_date: "2099-03-18",
      start_hour: 15,
      end_hour: 17,
      duration_hours: 2,
      currency: "USD",
      quoted_hourly_rate_cents: 4500,
      gross_amount_cents: 9000,
      platform_fee_cents: 1800,
      cleaner_payout_cents: 7200,
      notes: null,
      mission_brief: null,
      cleaning_estimate: null,
      has_private_photo: false,
      address: {
        address_line1: "1000 Baylor Street",
        address_line2: null,
        city: "Austin",
        state: "TX",
        postal_code: "78703",
        country_code: "US",
        formatted: null,
        address_instructions: null,
      },
      cleaner: {
        cleaner_id: 8,
        first_name: "Victor",
        last_name: "Abarca",
        profile_picture_url: null,
      },
      payment_status: "succeeded",
      payout_status: null,
    },
    {
      id: 57,
      status: "confirmed",
      service_date: "2099-03-17",
      start_hour: 9,
      end_hour: 12,
      duration_hours: 3,
      currency: "USD",
      quoted_hourly_rate_cents: 3500,
      gross_amount_cents: 10500,
      platform_fee_cents: 2100,
      cleaner_payout_cents: 8400,
      notes: null,
      mission_brief: null,
      cleaning_estimate: null,
      has_private_photo: false,
      address: {
        address_line1: "1000 Baylor Street",
        address_line2: null,
        city: "Austin",
        state: "TX",
        postal_code: "78703",
        country_code: "US",
        formatted: null,
        address_instructions: null,
      },
      cleaner: {
        cleaner_id: 9,
        first_name: "Nanci",
        last_name: "Abarca",
        profile_picture_url: null,
      },
      payment_status: "succeeded",
      payout_status: null,
    },
  ]);

  render(<BookingsHomePage />);

  await waitFor(() => {
    expect(
      screen.getByRole("heading", { name: "Nanci Abarca" }),
    ).toBeInTheDocument();
  });

  expect(screen.getByText("Victor Abarca")).toBeInTheDocument();
  expect(
    screen.queryByRole("heading", { name: "Victor Abarca" }),
  ).not.toBeInTheDocument();
  expect(screen.getByText("Upcoming (1 more)")).toBeInTheDocument();
});
