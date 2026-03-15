import { render, screen, waitFor } from "@testing-library/react";

import BookingDetailPage from "@/app/(customer)/bookings/[bookingId]/page";
import {
  restGetMyBooking,
  restGetMyBookingPhoto,
  storeAuthSession,
} from "@/lib/restClient";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ bookingId: "55" }),
  useSearchParams: () => ({
    get: (key: string) => (key === "checkout" ? "success" : null),
  }),
  useRouter: () => ({
    push: pushMock,
  }),
}));

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    restGetMyBooking: vi.fn(),
    restGetMyBookingPhoto: vi.fn(),
  };
});

const mockedRestGetMyBooking = vi.mocked(restGetMyBooking);
const mockedRestGetMyBookingPhoto = vi.mocked(restGetMyBookingPhoto);

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetMyBooking.mockReset();
  mockedRestGetMyBookingPhoto.mockReset();
});

test("renders a confirmed booking detail after checkout", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBooking.mockResolvedValue({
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
    mission_brief: "Estimated cleaning time: 150 minutes.",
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
  });

  render(<BookingDetailPage />);

  await waitFor(() => {
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Booking confirmed.",
      }),
    ).toBeInTheDocument();
  });

  expect(screen.getByText("Checkout returned")).toBeInTheDocument();
  expect(screen.getByText("Casey Cleaner")).toBeInTheDocument();
  expect(screen.getByText("$150.00")).toBeInTheDocument();
  expect(
    screen.getByText("123 Main St, San Francisco, CA 94110"),
  ).toBeInTheDocument();
}, 10000);

test("shows a photo error state when the private booking photo fetch fails", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBooking.mockResolvedValue({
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
    mission_brief: "Estimated cleaning time: 150 minutes.",
    cleaning_estimate: null,
    has_private_photo: true,
    address: {
      address_line1: "123 Main St",
      address_line2: null,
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
  });
  mockedRestGetMyBookingPhoto.mockRejectedValue(new Error("not found"));

  render(<BookingDetailPage />);

  await waitFor(() => {
    expect(
      screen.getByText("Error: Unable to load the private booking photo."),
    ).toBeInTheDocument();
  });

  expect(
    screen.queryByText("Loading the private booking photo..."),
  ).not.toBeInTheDocument();
});
