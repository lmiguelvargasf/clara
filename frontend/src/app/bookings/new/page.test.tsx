import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import NewBookingPage from "@/app/bookings/new/page";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  restCreateCheckoutSession,
  restGetAvailabilityDisplay,
  restGetBookableCleaners,
  restGetMe,
  storeAuthSession,
} from "@/lib/restClient";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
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
    restCreateCheckoutSession: vi.fn(),
    restGetAvailabilityDisplay: vi.fn(),
    restGetBookableCleaners: vi.fn(),
    restGetMe: vi.fn(),
  };
});

vi.mock("@/lib/browserRedirect", () => ({
  redirectToUrl: vi.fn(),
}));

const mockedRedirectToUrl = vi.mocked(redirectToUrl);
const mockedRestCreateCheckoutSession = vi.mocked(restCreateCheckoutSession);
const mockedRestGetAvailabilityDisplay = vi.mocked(restGetAvailabilityDisplay);
const mockedRestGetBookableCleaners = vi.mocked(restGetBookableCleaners);
const mockedRestGetMe = vi.mocked(restGetMe);

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRedirectToUrl.mockReset();
  mockedRestCreateCheckoutSession.mockReset();
  mockedRestGetAvailabilityDisplay.mockReset();
  mockedRestGetBookableCleaners.mockReset();
  mockedRestGetMe.mockReset();
});

test("renders the customer booking flow and redirects to Stripe Checkout", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "jane@example.com",
    first_name: "Jane",
    last_name: "Doe",
    user_type: "customer",
    phone_number: "+15555550123",
    profile_picture_url: null,
    bio: null,
    cleaner_profile: null,
  });
  mockedRestGetBookableCleaners.mockResolvedValue([
    {
      cleaner_id: 7,
      first_name: "Casey",
      last_name: "Cleaner",
      bio: "Reliable and detail-oriented.",
      profile_picture_url: null,
      hourly_rate_cents: 5000,
      currency: "USD",
    },
  ]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [
      {
        date: "2026-03-20",
        day_name: "Friday",
        is_working: true,
        source: "weekly",
        start_hour: 9,
        end_hour: 13,
        slots: [
          { hour: 9, label: "9:00 AM" },
          { hour: 10, label: "10:00 AM" },
          { hour: 11, label: "11:00 AM" },
          { hour: 12, label: "12:00 PM" },
        ],
      },
    ],
  });
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 55,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<NewBookingPage />);

  await screen.findByRole("heading", {
    level: 2,
    name: "Choose your cleaner",
  });
  expect(
    screen.getByRole("heading", { level: 3, name: "Casey Cleaner" }),
  ).toBeInTheDocument();

  await waitFor(() => {
    expect(mockedRestGetAvailabilityDisplay).toHaveBeenCalledWith(7, {
      endDate: expect.any(String),
      startDate: expect.any(String),
    });
  });
  const endTimeSelect = await screen.findByLabelText("End time");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });

  fireEvent.change(endTimeSelect, { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("Address line 1"), {
    target: { value: "123 Main St" },
  });
  fireEvent.change(screen.getByLabelText("City"), {
    target: { value: "San Francisco" },
  });
  fireEvent.change(screen.getByLabelText("State"), {
    target: { value: "CA" },
  });
  fireEvent.change(screen.getByLabelText("Postal code"), {
    target: { value: "94110" },
  });
  fireEvent.change(screen.getByLabelText("Entry or parking notes"), {
    target: { value: "Gate code 1234" },
  });
  fireEvent.change(screen.getByLabelText("Booking notes"), {
    target: { value: "Please focus on the kitchen." },
  });

  fireEvent.click(
    screen.getByRole("button", { name: "Continue to secure checkout" }),
  );

  await waitFor(() => {
    expect(mockedRestCreateCheckoutSession).toHaveBeenCalledWith({
      cleanerId: 7,
      serviceDate: "2026-03-20",
      startHour: 9,
      endHour: 12,
      addressLine1: "123 Main St",
      city: "San Francisco",
      state: "CA",
      postalCode: "94110",
      countryCode: "US",
      addressInstructions: "Gate code 1234",
      notes: "Please focus on the kitchen.",
    });
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://checkout.stripe.com/test-session",
  );
}, 10000);

test("re-enables checkout if redirect to Stripe fails", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue({
    id: 42,
    email: "jane@example.com",
    first_name: "Jane",
    last_name: "Doe",
    user_type: "customer",
    phone_number: "+15555550123",
    profile_picture_url: null,
    bio: null,
    cleaner_profile: null,
  });
  mockedRestGetBookableCleaners.mockResolvedValue([
    {
      cleaner_id: 7,
      first_name: "Casey",
      last_name: "Cleaner",
      bio: "Reliable and detail-oriented.",
      profile_picture_url: null,
      hourly_rate_cents: 5000,
      currency: "USD",
    },
  ]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [
      {
        date: "2026-03-20",
        day_name: "Friday",
        is_working: true,
        source: "weekly",
        start_hour: 9,
        end_hour: 13,
        slots: [
          { hour: 9, label: "9:00 AM" },
          { hour: 10, label: "10:00 AM" },
          { hour: 11, label: "11:00 AM" },
          { hour: 12, label: "12:00 PM" },
        ],
      },
    ],
  });
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 55,
    checkout_url: "https://checkout.stripe.com/test-session",
  });
  mockedRedirectToUrl.mockImplementation(() => {
    throw new Error("Navigation blocked");
  });

  render(<NewBookingPage />);

  const endTimeSelect2 = await screen.findByLabelText("End time");
  await waitFor(() => {
    expect(endTimeSelect2).toHaveValue("10");
  });

  fireEvent.change(endTimeSelect2, { target: { value: "12" } });
  fireEvent.change(screen.getByLabelText("Address line 1"), {
    target: { value: "123 Main St" },
  });
  fireEvent.change(screen.getByLabelText("City"), {
    target: { value: "San Francisco" },
  });
  fireEvent.change(screen.getByLabelText("State"), {
    target: { value: "CA" },
  });
  fireEvent.change(screen.getByLabelText("Postal code"), {
    target: { value: "94110" },
  });

  const submitButton = screen.getByRole("button", {
    name: "Continue to secure checkout",
  });
  fireEvent.click(submitButton);

  await screen.findByText(/Navigation blocked/);
  await waitFor(() => {
    expect(submitButton).not.toBeDisabled();
  });
});
