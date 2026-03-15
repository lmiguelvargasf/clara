import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import BookingDetailPage from "@/app/(customer)/bookings/[bookingId]/page";
import type { RestBookingSummary } from "@/lib/restClient";
import {
  restGetMyBooking,
  restGetMyBookingPhoto,
  storeAuthSession,
} from "@/lib/restClient";

const { checkoutState, pushMock } = vi.hoisted(() => ({
  checkoutState: { value: "success" as string | null },
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ bookingId: "55" }),
  useSearchParams: () => ({
    get: (key: string) => (key === "checkout" ? checkoutState.value : null),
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

function buildBooking(
  overrides: Partial<RestBookingSummary> = {},
): RestBookingSummary {
  return {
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
    ...overrides,
  };
}

beforeEach(() => {
  pushMock.mockReset();
  checkoutState.value = "success";
  sessionStorage.clear();
  localStorage.clear();
  mockedRestGetMyBooking.mockReset();
  mockedRestGetMyBookingPhoto.mockReset();
});

test("renders a confirmed booking detail with the new summary rail", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBooking.mockResolvedValue(buildBooking());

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
  expect(
    screen.getByRole("heading", { name: "Your booking" }),
  ).toBeInTheDocument();
  expect(screen.getByText("Casey Cleaner")).toBeInTheDocument();
  expect(
    screen.getByText("Where your cleaner will arrive"),
  ).toBeInTheDocument();
  expect(screen.getByText("$150.00")).toBeInTheDocument();
  expect(
    screen.getByText("123 Main St, San Francisco, CA 94110"),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("link", { name: "Book another cleaning" }),
  ).toBeInTheDocument();
}, 10000);

test("reveals estimate and operational disclosures for a pending booking", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBooking.mockResolvedValue(
    buildBooking({
      status: "pending_payment",
      payment_status: "pending",
      payout_status: null,
      mission_brief: null,
      cleaning_estimate: {
        analysis: {
          room_type: "kitchen",
          room_size: "medium",
          dirt_severity: 2,
          clutter_multiplier: 1.2,
          identified_obstacles: ["crowded_countertops"],
        },
        analyses: [
          {
            room_type: "kitchen",
            room_size: "medium",
            dirt_severity: 2,
            clutter_multiplier: 1.2,
            identified_obstacles: ["crowded_countertops", "dishes_in_sink"],
          },
          {
            room_type: "living_room",
            room_size: "medium",
            dirt_severity: 2,
            clutter_multiplier: 1,
            identified_obstacles: ["scattered_clothing"],
          },
        ],
        estimation: {
          estimated_time_minutes: 120,
          special_equipment_needed: [
            "heavy_duty_degreaser",
            "microfiber_cloths",
          ],
        },
      },
    }),
  );

  render(<BookingDetailPage />);

  await waitFor(() => {
    expect(
      screen.getByRole("heading", {
        level: 1,
        name: "Payment is still pending.",
      }),
    ).toBeInTheDocument();
  });

  expect(screen.getByText("Checkout returned")).toBeInTheDocument();
  expect(screen.getByText("Payment pending")).toBeInTheDocument();

  const estimateSummary = screen.getByText("Estimate details");
  const estimateDisclosure = estimateSummary.closest("details");
  expect(estimateDisclosure).not.toHaveAttribute("open");
  expect(screen.queryByText("Heavy duty degreaser")).not.toBeInTheDocument();

  fireEvent.click(estimateSummary.closest("summary") ?? estimateSummary);

  expect(estimateDisclosure).toHaveAttribute("open");
  expect(await screen.findByText("Heavy duty degreaser")).toBeInTheDocument();
  expect(await screen.findByText("Microfiber cloths")).toBeInTheDocument();
  expect(await screen.findByText("Crowded countertops")).toBeInTheDocument();
  expect(await screen.findByText("Moderate")).toBeInTheDocument();

  const operationalSummary = screen.getByText("Operational details");
  const operationalDisclosure = operationalSummary.closest("details");
  expect(operationalDisclosure).not.toHaveAttribute("open");
  expect(screen.queryByText("Not started")).not.toBeInTheDocument();

  fireEvent.click(operationalSummary.closest("summary") ?? operationalSummary);

  expect(operationalDisclosure).toHaveAttribute("open");
  expect(await screen.findByText("Pending")).toBeInTheDocument();
  expect(await screen.findByText("Not started")).toBeInTheDocument();
});

test("shows a photo error state when the private booking photo fetch fails", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMyBooking.mockResolvedValue(
    buildBooking({
      has_private_photo: true,
    }),
  );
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
