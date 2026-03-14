import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";

import NewBookingPage from "@/app/bookings/new/page";
import { redirectToUrl } from "@/lib/browserRedirect";
import {
  restCreateCheckoutSession,
  restGetAvailabilityDisplay,
  restGetBookableCleaners,
  restGetMe,
  restGetMySavedAddresses,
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
    restGetMySavedAddresses: vi.fn(),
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
const mockedRestGetMySavedAddresses = vi.mocked(restGetMySavedAddresses);

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  mockedRedirectToUrl.mockReset();
  mockedRestCreateCheckoutSession.mockReset();
  mockedRestGetAvailabilityDisplay.mockReset();
  mockedRestGetBookableCleaners.mockReset();
  mockedRestGetMe.mockReset();
  mockedRestGetMySavedAddresses.mockReset();
  mockedRestGetMySavedAddresses.mockResolvedValue([]);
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

test("uses the default saved address when the customer has one on file", async () => {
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
  mockedRestGetMySavedAddresses.mockResolvedValue([
    {
      assignment_id: 10,
      label: "home",
      is_default: true,
      address_line1: "123 Main St",
      address_line2: "Apt 5B",
      city: "San Francisco",
      state: "CA",
      postal_code: "94110",
      country_code: "US",
      formatted: null,
      address_instructions: "Gate code 1234",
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
    booking_id: 56,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<NewBookingPage />);

  await screen.findByRole("heading", {
    level: 2,
    name: "Choose your cleaner",
  });
  expect(await screen.findByText("Gate code 1234")).toBeInTheDocument();

  const endTimeSelect = await screen.findByLabelText("End time");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });
  fireEvent.change(endTimeSelect, {
    target: { value: "12" },
  });
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("12");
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
      addressLine2: "Apt 5B",
      city: "San Francisco",
      state: "CA",
      postalCode: "94110",
      countryCode: "US",
      addressInstructions: "Gate code 1234",
      notes: "Please focus on the kitchen.",
    });
  });
});

test("lets the customer switch from a saved address to a new one", async () => {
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
  mockedRestGetMySavedAddresses.mockResolvedValue([
    {
      assignment_id: 10,
      label: "home",
      is_default: true,
      address_line1: "123 Main St",
      address_line2: null,
      city: "San Francisco",
      state: "CA",
      postal_code: "94110",
      country_code: "US",
      formatted: null,
      address_instructions: null,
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
    booking_id: 57,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<NewBookingPage />);

  await screen.findByRole("heading", {
    level: 2,
    name: "Choose your cleaner",
  });
  const addressSectionHeading = await screen.findByRole("heading", {
    level: 2,
    name: "Choose the service address",
  });
  const addressSection = addressSectionHeading.closest("section");
  if (!addressSection) {
    throw new Error("Expected the service address section to render.");
  }
  const [, newAddressRadio] = within(addressSection).getAllByRole("radio");

  fireEvent.click(newAddressRadio);
  await waitFor(() => {
    expect(newAddressRadio).toBeChecked();
  });

  const endTimeSelect = await screen.findByLabelText("End time");
  fireEvent.change(endTimeSelect, {
    target: { value: "12" },
  });
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("12");
  });
  fireEvent.change(screen.getByLabelText("Address line 1"), {
    target: { value: "456 New St" },
  });
  fireEvent.change(screen.getByLabelText("City"), {
    target: { value: "Oakland" },
  });
  fireEvent.change(screen.getByLabelText("State"), {
    target: { value: "CA" },
  });
  fireEvent.change(screen.getByLabelText("Postal code"), {
    target: { value: "94607" },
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
      addressLine1: "456 New St",
      city: "Oakland",
      state: "CA",
      postalCode: "94607",
      countryCode: "US",
    });
  });
});

test("skips saved address loading for non-customer sessions", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "77",
    userType: "cleaner",
  });
  mockedRestGetMe.mockResolvedValue({
    id: 77,
    email: "cleaner@example.com",
    first_name: "Casey",
    last_name: "Cleaner",
    user_type: "cleaner",
    phone_number: "+15555550124",
    profile_picture_url: null,
    bio: "Reliable and detail-oriented.",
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

  render(<NewBookingPage />);

  await screen.findByRole("heading", {
    level: 2,
    name: "Booking is only available to customers",
  });

  expect(mockedRestGetMySavedAddresses).not.toHaveBeenCalled();
  expect(
    screen.getByText(
      "Cleaner accounts manage rates, Stripe onboarding, availability, and assigned jobs from the profile area instead.",
    ),
  ).toBeInTheDocument();
});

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
