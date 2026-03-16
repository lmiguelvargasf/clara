import { render, screen, waitFor } from "@testing-library/react";

import AssignedBookingDetailPage from "@/app/cleaner/(workspace)/bookings/assigned/[bookingId]/page";
import { restGetAssignedBooking, storeAuthSession } from "@/lib/restClient";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ bookingId: "55" }),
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
    restGetAssignedBooking: vi.fn(),
  };
});

const mockedRestGetAssignedBooking = vi.mocked(restGetAssignedBooking);

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetAssignedBooking.mockReset();
});

test("renders the cleaner booking detail with notes and entry instructions", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "7",
    userType: "cleaner",
  });
  mockedRestGetAssignedBooking.mockResolvedValue({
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
    notes: "Please focus on the kitchen and mop the entry.",
    mission_brief: "Visible obstacles: entry rug. Suggested equipment: mop.",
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
    customer: {
      customer_id: 42,
      first_name: "Jane",
      last_name: "Doe",
      email: "jane@example.com",
      profile_picture_url: null,
    },
    payment_status: "succeeded",
    payout_status: null,
  });

  render(<AssignedBookingDetailPage />);

  await waitFor(() => {
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Visit confirmed.",
      }),
    ).toBeInTheDocument();
  });

  expect(screen.getByText("Jane Doe")).toBeInTheDocument();
  expect(screen.getByText("jane@example.com")).toBeInTheDocument();
  expect(screen.getByText("Gate code 1234")).toBeInTheDocument();
  expect(
    screen.getByText("Please focus on the kitchen and mop the entry."),
  ).toBeInTheDocument();
  expect(screen.getByText("$120.00")).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Back to bookings" }),
  ).toHaveAttribute("href", "/cleaner/bookings");
}, 10000);
