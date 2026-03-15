import { render, screen, waitFor } from "@testing-library/react";

import CustomerBookingsSection from "@/features/bookings/CustomerBookingsSection.client";
import { restGetMyBookings } from "@/lib/restClient";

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
  mockedRestGetMyBookings.mockReset();
});

test("loads customer bookings and links to booking details", async () => {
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
      notes: "Please focus on the kitchen.",
      mission_brief: null,
      cleaning_estimate: null,
      has_private_photo: false,
      address: {
        address_line1: "123 Main St",
        address_line2: "Apt 5B",
        city: "San Francisco",
        state: "CA",
        postal_code: "94110",
        country_code: "US",
        formatted: null,
        address_instructions: "Gate code 1234",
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

  render(<CustomerBookingsSection />);

  expect(await screen.findByText("Booking #55")).toBeInTheDocument();
  expect(screen.getByText("Casey Cleaner")).toBeInTheDocument();
  expect(screen.queryByText("Payment pending")).not.toBeInTheDocument();
  expect(screen.getByText("Status: succeeded")).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "View details" })).toHaveAttribute(
    "href",
    "/bookings/55",
  );
});

test("shows a compact empty state and booking actions when there are no bookings", async () => {
  mockedRestGetMyBookings.mockResolvedValue([]);

  render(<CustomerBookingsSection limit={3} showViewAllLink={true} />);

  expect(
    await screen.findByText(/do not have any bookings yet/i),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Book a cleaning" })).toHaveAttribute(
    "href",
    "/bookings/new",
  );
  expect(
    screen.getByRole("link", { name: "View all bookings" }),
  ).toHaveAttribute("href", "/bookings");
});

test("limits the number of bookings rendered when requested", async () => {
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
    {
      id: 54,
      status: "completed",
      service_date: "2026-03-18",
      start_hour: 10,
      end_hour: 12,
      duration_hours: 2,
      currency: "USD",
      quoted_hourly_rate_cents: 5000,
      gross_amount_cents: 10000,
      platform_fee_cents: 2000,
      cleaner_payout_cents: 8000,
      notes: null,
      mission_brief: null,
      cleaning_estimate: null,
      has_private_photo: false,
      address: {
        address_line1: "456 Pine St",
        address_line2: null,
        city: "San Francisco",
        state: "CA",
        postal_code: "94109",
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
      payout_status: "succeeded",
    },
  ]);

  render(<CustomerBookingsSection limit={1} />);

  await waitFor(() => {
    expect(screen.getByText("Booking #55")).toBeInTheDocument();
  });
  expect(screen.queryByText("Booking #54")).not.toBeInTheDocument();
});
