import {
  act,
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
  restEstimateCleaning,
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
    restEstimateCleaning: vi.fn(),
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
const mockedRestEstimateCleaning = vi.mocked(restEstimateCleaning);
const mockedRestGetAvailabilityDisplay = vi.mocked(restGetAvailabilityDisplay);
const mockedRestGetBookableCleaners = vi.mocked(restGetBookableCleaners);
const mockedRestGetMe = vi.mocked(restGetMe);
const mockedRestGetMySavedAddresses = vi.mocked(restGetMySavedAddresses);

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  static instances: MockWebSocket[] = [];

  readonly url: string;
  readonly protocols: string[];
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  private readonly listeners = new Map<
    string,
    Array<(event: MockWebSocketEvent) => void>
  >();

  constructor(url: string, protocols?: string | string[]) {
    this.url = url;
    this.protocols = Array.isArray(protocols)
      ? protocols
      : protocols
        ? [protocols]
        : [];
    MockWebSocket.instances.push(this);
  }

  addEventListener(
    type: string,
    listener: (event: MockWebSocketEvent) => void,
  ) {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  removeEventListener(
    type: string,
    listener: (event: MockWebSocketEvent) => void,
  ) {
    const existing = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      existing.filter((item) => item !== listener),
    );
  }

  send(data: string) {
    this.sent.push(data);
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.emit("close", {});
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.emit("open", {});
  }

  message(payload: unknown) {
    this.emit("message", { data: JSON.stringify(payload) });
  }

  private emit(type: string, event: MockWebSocketEvent) {
    const callbacks = this.listeners.get(type) ?? [];
    callbacks.forEach((callback) => {
      callback(event);
    });
  }
}

type MockWebSocketEvent = Record<string, never> | { data: string };

function openAssistantSocket(): MockWebSocket {
  const ws = MockWebSocket.instances[0];
  if (!ws) {
    throw new Error("Expected booking assistant websocket to be created.");
  }
  act(() => {
    ws.open();
  });
  return ws;
}

async function switchToManualFormTab() {
  const manualFormTab = await screen.findByRole("tab", {
    name: "Manual form",
  });
  fireEvent.click(manualFormTab);
  await waitFor(() => {
    expect(manualFormTab).toHaveAttribute("aria-selected", "true");
  });
}

beforeEach(() => {
  pushMock.mockReset();
  sessionStorage.clear();
  localStorage.clear();
  MockWebSocket.instances = [];
  mockedRedirectToUrl.mockReset();
  mockedRestCreateCheckoutSession.mockReset();
  mockedRestEstimateCleaning.mockReset();
  mockedRestGetAvailabilityDisplay.mockReset();
  mockedRestGetBookableCleaners.mockReset();
  mockedRestGetMe.mockReset();
  mockedRestGetMySavedAddresses.mockReset();
  mockedRestGetMySavedAddresses.mockResolvedValue([]);
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
  window.HTMLElement.prototype.scrollIntoView = vi.fn();
});

afterEach(() => {
  vi.unstubAllGlobals();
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
      average_rating: null,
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
  openAssistantSocket();

  const assistantTab = await screen.findByRole("tab", {
    name: "Assistant",
  });
  expect(assistantTab).toHaveAttribute("aria-selected", "true");
  expect(
    await screen.findByRole("heading", {
      level: 2,
      name: "Clara can help narrow the booking.",
    }),
  ).toBeInTheDocument();
  expect(screen.getByText("Add a room photo for Clara")).toBeInTheDocument();
  expect(screen.getByText("Conversation off")).toBeInTheDocument();

  await switchToManualFormTab();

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
      photos: [],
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
      average_rating: null,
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
  openAssistantSocket();

  await switchToManualFormTab();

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
      photos: [],
    });
  });
});

test("lets the assistant flow switch between saved addresses and reflect confirmation", async () => {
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
      average_rating: null,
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
    {
      assignment_id: 11,
      label: "work",
      is_default: false,
      address_line1: "456 Market St",
      address_line2: "Suite 900",
      city: "San Francisco",
      state: "CA",
      postal_code: "94104",
      country_code: "US",
      formatted: null,
      address_instructions: "Front desk will buzz you in.",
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
  const ws = openAssistantSocket();

  expect(
    await screen.findByRole("heading", {
      level: 2,
      name: "Clara can help narrow the booking.",
    }),
  ).toBeInTheDocument();

  const officeAddressButton = await screen.findByRole("button", {
    name: "Use Work address",
  });
  fireEvent.click(officeAddressButton);

  await waitFor(() => {
    expect(officeAddressButton).toHaveAttribute("aria-pressed", "true");
  });
  expect(
    screen.getByText(
      "Clara still needs you to confirm this is the correct address before checkout.",
    ),
  ).toBeInTheDocument();

  act(() => {
    ws.message({
      type: "draft.patch",
      draft: {
        selected_saved_address_id: 11,
        service_address_confirmed: true,
      },
    });
  });

  expect(
    await screen.findByText(
      "Clara has a confirmed service address for checkout.",
    ),
  ).toBeInTheDocument();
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
      average_rating: null,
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
  openAssistantSocket();

  await switchToManualFormTab();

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
      photos: [],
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
      average_rating: null,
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
  openAssistantSocket();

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
      average_rating: null,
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
  openAssistantSocket();

  await switchToManualFormTab();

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

test("uploads a private photo and applies a recommended match", async () => {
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
      average_rating: 4.7,
    },
    {
      cleaner_id: 9,
      first_name: "Jordan",
      last_name: "Sparkle",
      bio: "Deep cleaning specialist.",
      profile_picture_url: null,
      hourly_rate_cents: 6000,
      currency: "USD",
      average_rating: 4.9,
    },
  ]);
  mockedRestGetAvailabilityDisplay.mockImplementation(async (cleanerId) => ({
    cleaner_id: cleanerId,
    schedule: [
      {
        date: cleanerId === 9 ? "2026-03-21" : "2026-03-20",
        day_name: "Friday",
        is_working: true,
        source: "weekly",
        start_hour: cleanerId === 9 ? 10 : 9,
        end_hour: 13,
        slots: [
          {
            hour: cleanerId === 9 ? 10 : 9,
            label: cleanerId === 9 ? "10:00 AM" : "9:00 AM",
          },
          {
            hour: cleanerId === 9 ? 11 : 10,
            label: cleanerId === 9 ? "11:00 AM" : "10:00 AM",
          },
          {
            hour: cleanerId === 9 ? 12 : 11,
            label: cleanerId === 9 ? "12:00 PM" : "11:00 AM",
          },
        ],
      },
    ],
  }));
  mockedRestEstimateCleaning.mockResolvedValue({
    estimate: {
      analysis: {
        room_type: "kitchen",
        room_size: "large",
        dirt_severity: 3,
        clutter_multiplier: 1.5,
        identified_obstacles: ["grease buildup"],
      },
      analyses: [
        {
          room_type: "kitchen",
          room_size: "large",
          dirt_severity: 3,
          clutter_multiplier: 1.5,
          identified_obstacles: ["grease buildup"],
        },
        {
          room_type: "office",
          room_size: "medium",
          dirt_severity: 2,
          clutter_multiplier: 1.2,
          identified_obstacles: ["paper stacks"],
        },
      ],
      estimation: {
        estimated_time_minutes: 180,
        special_equipment_needed: ["degreaser", "vacuum"],
      },
    },
    debug: {
      backendStatusCode: 200,
      geminiStatusCode: 200,
    },
  });

  render(<NewBookingPage />);
  const ws = openAssistantSocket();
  const expectedPhotoNotes =
    "Photo analysis suggests 2 cleaning areas: large kitchen, medium office. Estimated time: 180 minutes. Obstacles: grease buildup, paper stacks. Equipment: degreaser, vacuum.";
  expect(
    await screen.findByRole("heading", {
      level: 2,
      name: "Clara can help narrow the booking.",
    }),
  ).toBeInTheDocument();

  const roomPhoto = new File(["image"], "kitchen.jpg", {
    type: "image/jpeg",
  });
  const officePhoto = new File(["office"], "office.jpg", {
    type: "image/jpeg",
  });
  const photoInput = document.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement | null;
  if (!photoInput) {
    throw new Error("Expected the booking assistant photo input to render.");
  }
  fireEvent.change(photoInput, {
    target: { files: [roomPhoto, officePhoto] },
  });

  await waitFor(() => {
    expect(mockedRestEstimateCleaning).toHaveBeenCalledWith({
      images: [roomPhoto, officePhoto],
    });
  });
  expect(await screen.findByText("180 minutes")).toBeInTheDocument();
  expect(
    screen.getByText(
      "Clara will ask whether this duration looks right or should be adjusted.",
    ),
  ).toBeInTheDocument();
  await waitFor(() => {
    const outboundMessages = ws.sent.map((item) => JSON.parse(item));
    const photoEstimatePatch = outboundMessages.find(
      (message) =>
        message.type === "draft.patch" &&
        message.draft?.estimated_time_minutes === 180,
    );
    expect(photoEstimatePatch).toBeDefined();
    expect(photoEstimatePatch?.draft).toMatchObject({
      estimated_time_minutes: 180,
      notes: expectedPhotoNotes,
    });
    expect(photoEstimatePatch?.draft.start_hour).toBeUndefined();
    expect(photoEstimatePatch?.draft.end_hour).toBeUndefined();
    expect(photoEstimatePatch?.draft.service_date).toBeUndefined();
    expect(outboundMessages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          type: "draft.patch",
          draft: expect.objectContaining({
            estimated_time_minutes: 180,
            notes: expectedPhotoNotes,
            context_summary: expect.stringContaining("2 cleaning areas"),
          }),
        }),
        expect.objectContaining({
          type: "user.text",
          text: expect.stringContaining("accept the estimated time"),
        }),
      ]),
    );
  });

  act(() => {
    ws.message({
      type: "recommendations.updated",
      recommendations: [
        {
          label: "best_fit",
          cleaner_id: 9,
          cleaner_first_name: "Jordan",
          cleaner_last_name: "Sparkle",
          average_rating: 4.9,
          bio: "Deep cleaning specialist.",
          service_date: "2026-03-21",
          start_hour: 10,
          end_hour: 13,
          duration_hours: 3,
          total_amount_cents: 18000,
          hourly_rate_cents: 6000,
          currency: "USD",
          rationale: "Best fit for the requested cleaning details.",
        },
      ],
    });
  });

  const recommendationSection = screen
    .getByText("Recommended matches")
    .closest("section");
  if (!recommendationSection) {
    throw new Error("Expected the recommendations section to render.");
  }
  fireEvent.click(
    within(recommendationSection).getByRole("button", {
      name: /Jordan Sparkle/i,
    }),
  );

  await waitFor(() => {
    expect(mockedRestGetAvailabilityDisplay).toHaveBeenCalledWith(9, {
      endDate: expect.any(String),
      startDate: expect.any(String),
    });
  });
  await switchToManualFormTab();
  await waitFor(() => {
    expect(screen.getByLabelText("Start time")).toHaveValue("10");
  });
  await waitFor(() => {
    expect(screen.getByLabelText("End time")).toHaveValue("13");
  });
  expect(screen.getByLabelText("Booking notes")).toHaveValue(
    expectedPhotoNotes,
  );
});

test("uses assistant checkout requests with the same checkout helper", async () => {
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
      average_rating: null,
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
    booking_id: 58,
    checkout_url: "https://checkout.stripe.com/assistant-session",
  });

  render(<NewBookingPage />);
  const ws = openAssistantSocket();

  await switchToManualFormTab();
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

  act(() => {
    ws.message({
      type: "checkout.requested",
      draft: {
        selected_cleaner_id: 7,
        service_date: "2026-03-20",
        start_hour: 9,
        end_hour: 12,
        notes: "Assistant confirmed the fastest match.",
      },
    });
  });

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
      notes: "Assistant confirmed the fastest match.",
      photos: [],
    });
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://checkout.stripe.com/assistant-session",
  );
});

test("does not fall back to the auto-selected date for assistant checkout", async () => {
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
      average_rating: null,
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
  const ws = openAssistantSocket();

  await switchToManualFormTab();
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

  act(() => {
    ws.message({
      type: "checkout.requested",
      draft: {
        selected_cleaner_id: 7,
        start_hour: 9,
        end_hour: 12,
        notes: "Assistant tried to confirm a booking without a date.",
      },
    });
  });

  await waitFor(() => {
    expect(mockedRestCreateCheckoutSession).not.toHaveBeenCalled();
  });
  expect(mockedRedirectToUrl).not.toHaveBeenCalled();
});
