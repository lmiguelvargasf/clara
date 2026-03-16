import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  waitForElementToBeRemoved,
} from "@testing-library/react";

import BookingFlow from "@/features/bookings/BookingFlow.client";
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

const { pushMock, replaceMock, routerMock } = vi.hoisted(() => {
  const push = vi.fn();
  const replace = vi.fn();
  return {
    pushMock: push,
    replaceMock: replace,
    routerMock: {
      push,
      replace,
    },
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => routerMock,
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
    for (const callback of callbacks) {
      callback(event);
    }
  }
}

type MockWebSocketEvent = Record<string, never> | { data: string };

class MockAudioBuffer {
  static instances: MockAudioBuffer[] = [];

  readonly duration: number;
  private readonly channels: Float32Array[];

  constructor({
    length,
    numberOfChannels,
    sampleRate,
  }: {
    length: number;
    numberOfChannels: number;
    sampleRate: number;
  }) {
    this.duration = sampleRate > 0 ? length / sampleRate : 0;
    this.channels = Array.from(
      { length: numberOfChannels },
      () => new Float32Array(length),
    );
    MockAudioBuffer.instances.push(this);
  }

  getChannelData(channel: number) {
    return this.channels[channel] ?? new Float32Array(0);
  }
}

class MockAudioBufferSource {
  static instances: MockAudioBufferSource[] = [];

  buffer: MockAudioBuffer | null = null;
  onended: (() => void) | null = null;
  readonly start = vi.fn();
  readonly stop = vi.fn(() => {
    this.onended?.();
  });
  readonly connect = vi.fn();
  readonly disconnect = vi.fn();

  constructor() {
    MockAudioBufferSource.instances.push(this);
  }
}

class MockAudioContext {
  static instances: MockAudioContext[] = [];

  readonly destination = {};
  readonly sampleRate: number;
  currentTime = 0;
  readonly close = vi.fn(async () => {});

  constructor(options?: { sampleRate?: number }) {
    this.sampleRate = options?.sampleRate ?? 24_000;
    MockAudioContext.instances.push(this);
  }

  createBuffer(numberOfChannels: number, length: number, sampleRate: number) {
    return new MockAudioBuffer({ length, sampleRate, numberOfChannels });
  }

  createBufferSource() {
    return new MockAudioBufferSource();
  }
}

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

function getSentMessages(ws: MockWebSocket): Record<string, unknown>[] {
  return ws.sent.map(
    (payload) => JSON.parse(payload) as Record<string, unknown>,
  );
}

function createDeferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => {};
  let reject: (reason?: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, reject, resolve };
}

async function switchToManualForm() {
  const manualLink = await screen.findByRole("button", {
    name: "Prefer to book manually?",
  });
  fireEvent.click(manualLink);
  await screen.findByRole("heading", {
    level: 2,
    name: "Choose your cleaner",
  });
}

const customerUser = {
  id: 42,
  email: "jane@example.com",
  first_name: "Jane",
  last_name: "Doe",
  user_type: "customer" as const,
  phone_number: "+15555550123",
  profile_picture_url: null,
  bio: null,
  cleaner_profile: null,
};

const singleCleaner = [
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
];

const defaultSchedule = {
  cleaner_id: 7,
  schedule: [
    {
      date: "2026-03-20",
      day_name: "Friday",
      is_working: true,
      source: "weekly" as const,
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
};

const defaultSavedAddress = {
  assignment_id: 10,
  label: "home" as const,
  is_default: true,
  address_line1: "123 Main St",
  address_line2: "Apt 5B",
  city: "San Francisco",
  state: "CA",
  postal_code: "94110",
  country_code: "US",
  formatted: null,
  address_instructions: "Gate code 1234",
};

beforeEach(() => {
  pushMock.mockReset();
  replaceMock.mockReset();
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
  MockAudioBuffer.instances = [];
  MockAudioBufferSource.instances = [];
  MockAudioContext.instances = [];
  mockedRestGetMySavedAddresses.mockResolvedValue([defaultSavedAddress]);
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
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(defaultSchedule);
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 55,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<BookingFlow />);
  openAssistantSocket();

  await switchToManualForm();

  await waitFor(() => {
    expect(mockedRestGetAvailabilityDisplay).toHaveBeenCalled();
  });
  const endTimeSelect = await screen.findByLabelText("End");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });

  fireEvent.change(endTimeSelect, { target: { value: "12" } });
  const addNewAddressInput = await screen.findByLabelText("Add a new address");
  fireEvent.click(addNewAddressInput);
  fireEvent.change(screen.getByLabelText("Address line 1"), {
    target: { value: "999 New St" },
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
    target: { value: "Ring bell" },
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
      addressLine1: "999 New St",
      city: "San Francisco",
      state: "CA",
      postalCode: "94110",
      countryCode: "US",
      addressInstructions: "Ring bell",
      notes: "Please focus on the kitchen.",
      photos: [],
    });
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://checkout.stripe.com/test-session",
  );
}, 15000);

test("uses the default saved address when the customer has one on file", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(defaultSchedule);
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 56,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<BookingFlow />);
  openAssistantSocket();

  await switchToManualForm();

  expect(await screen.findByText("Gate code 1234")).toBeInTheDocument();

  const endTimeSelect = await screen.findByLabelText("End");
  await waitFor(() => {
    expect(endTimeSelect).toHaveValue("10");
  });
  fireEvent.change(endTimeSelect, { target: { value: "12" } });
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
}, 15000);

test("redirects customers without saved addresses to onboarding", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetMySavedAddresses.mockResolvedValue([]);

  render(<BookingFlow />);

  await waitFor(() => {
    expect(replaceMock).toHaveBeenCalledWith("/onboarding/customer");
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
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(defaultSchedule);

  render(<BookingFlow />);

  await screen.findByText("Booking is only available to customers");
  expect(mockedRestGetMySavedAddresses).not.toHaveBeenCalled();
});

test("uploads photos, calls restEstimateCleaning, and reveals estimate results", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [],
  });
  const analysisEntry = {
    room_type: "kitchen",
    room_size: "medium" as const,
    dirt_severity: 2 as const,
    clutter_multiplier: 1.2 as const,
    identified_obstacles: ["grease buildup"],
  };
  mockedRestEstimateCleaning.mockResolvedValue({
    estimate: {
      analysis: analysisEntry,
      analyses: [analysisEntry],
      estimation: {
        estimated_time_minutes: 45,
        special_equipment_needed: ["degreaser"],
      },
    },
    debug: { backendStatusCode: 200, geminiStatusCode: 200 },
  });

  render(<BookingFlow />);
  openAssistantSocket();

  await screen.findByText("Room photos");

  const fileInput = document.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;
  expect(fileInput).not.toBeNull();

  const testFile = new File(["img"], "kitchen.jpg", { type: "image/jpeg" });
  fireEvent.change(fileInput, { target: { files: [testFile] } });

  await waitFor(() => {
    expect(mockedRestEstimateCleaning).toHaveBeenCalledWith({
      images: [testFile],
    });
  });

  expect(await screen.findByText("45 min")).toBeInTheDocument();
  expect(screen.getByText("degreaser")).toBeInTheDocument();
  expect(await screen.findByText("Service address")).toBeInTheDocument();
  expect(screen.queryByText("Cleaner")).not.toBeInTheDocument();
  expect(screen.queryByText("Visit window")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Clear" }));

  await waitForElementToBeRemoved(() => screen.queryByText("45 min"));
  await waitFor(() => {
    expect(screen.queryByText("Service address")).not.toBeInTheDocument();
  });
}, 15000);

test("clears the previous photo estimate from the assistant draft while a replacement analysis is pending", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(defaultSchedule);
  const firstEstimate = {
    estimate: {
      analysis: {
        room_type: "kitchen",
        room_size: "medium" as const,
        dirt_severity: 2 as const,
        clutter_multiplier: 1.2 as const,
        identified_obstacles: ["grease buildup"],
      },
      analyses: [
        {
          room_type: "kitchen",
          room_size: "medium" as const,
          dirt_severity: 2 as const,
          clutter_multiplier: 1.2 as const,
          identified_obstacles: ["grease buildup"],
        },
      ],
      estimation: {
        estimated_time_minutes: 45,
        special_equipment_needed: ["degreaser"],
      },
    },
    debug: { backendStatusCode: 200, geminiStatusCode: 200 },
    estimateReceipt: "signed-receipt-token",
  };
  const secondEstimate = createDeferred<typeof firstEstimate>();
  mockedRestEstimateCleaning
    .mockResolvedValueOnce(firstEstimate)
    .mockImplementationOnce(() => secondEstimate.promise);

  render(<BookingFlow />);
  const ws = openAssistantSocket();

  await screen.findByText("Room photos");
  const fileInput = document.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;
  const firstFile = new File(["img"], "kitchen-1.jpg", { type: "image/jpeg" });
  fireEvent.change(fileInput, { target: { files: [firstFile] } });

  expect(await screen.findByText("45 min")).toBeInTheDocument();

  ws.sent = [];

  const secondFile = new File(["img"], "kitchen-2.jpg", { type: "image/jpeg" });
  fireEvent.change(fileInput, { target: { files: [secondFile] } });

  await waitFor(() => {
    expect(mockedRestEstimateCleaning).toHaveBeenCalledTimes(2);
  });
  await waitFor(() => {
    expect(screen.queryByText("45 min")).not.toBeInTheDocument();
  });
  await waitFor(() => {
    const pendingPatch = [...getSentMessages(ws)].reverse().find((message) => {
      if (message.type !== "draft.patch") {
        return false;
      }
      const draft = message.draft;
      return (
        typeof draft === "object" &&
        draft !== null &&
        "photo_analysis_pending" in draft
      );
    });
    expect(pendingPatch).toEqual({
      type: "draft.patch",
      draft: expect.objectContaining({
        photo_analysis_pending: true,
        estimated_time_minutes: null,
        identified_obstacles: [],
        special_equipment_needed: [],
      }),
    });
  });

  secondEstimate.resolve(firstEstimate);
  expect(await screen.findByText("45 min")).toBeInTheDocument();
}, 15000);

test("reuses the signed photo estimate when assistant checkout starts", async () => {
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [],
  });
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 57,
    checkout_url: "https://checkout.stripe.com/test-session",
  });
  const analysisEntry = {
    room_type: "kitchen",
    room_size: "medium" as const,
    dirt_severity: 2 as const,
    clutter_multiplier: 1.2 as const,
    identified_obstacles: ["grease buildup"],
  };
  mockedRestEstimateCleaning.mockResolvedValue({
    estimate: {
      analysis: analysisEntry,
      analyses: [analysisEntry],
      estimation: {
        estimated_time_minutes: 45,
        special_equipment_needed: ["degreaser"],
      },
    },
    debug: { backendStatusCode: 200, geminiStatusCode: 200 },
    estimateReceipt: "signed-receipt-token",
  });

  render(<BookingFlow />);
  const ws = openAssistantSocket();

  await screen.findByText("Room photos");
  const fileInput = document.querySelector(
    'input[type="file"]',
  ) as HTMLInputElement;
  const testFile = new File(["img"], "kitchen.jpg", { type: "image/jpeg" });
  fireEvent.change(fileInput, { target: { files: [testFile] } });

  await screen.findByText("45 min");

  act(() => {
    ws.message({
      type: "recommendations.updated",
      recommendations: [
        {
          label: "best_fit",
          cleaner_id: 7,
          cleaner_first_name: "Casey",
          cleaner_last_name: "Cleaner",
          average_rating: null,
          bio: "Reliable and detail-oriented.",
          service_date: "2026-03-20",
          start_hour: 9,
          end_hour: 12,
          duration_hours: 3,
          total_amount_cents: 15000,
          hourly_rate_cents: 5000,
          currency: "USD",
          rationale: "Best match for the estimated job.",
        },
      ],
    });
  });

  fireEvent.click(screen.getByRole("button", { name: "Home" }));
  fireEvent.click(screen.getByRole("button", { name: /casey cleaner/i }));
  fireEvent.click(screen.getByRole("button", { name: "Continue to checkout" }));

  await waitFor(() => {
    expect(mockedRestCreateCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({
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
        photos: [testFile],
        cleaningEstimateReceipt: "signed-receipt-token",
      }),
    );
  });
  expect(mockedRedirectToUrl).toHaveBeenCalledWith(
    "https://checkout.stripe.com/test-session",
  );
}, 15000);

test("waits for Clara to finish speaking before redirecting assistant checkout", async () => {
  vi.stubGlobal(
    "AudioContext",
    MockAudioContext as unknown as typeof AudioContext,
  );
  storeAuthSession({
    token: "jwt-token",
    userId: "42",
    userType: "customer",
  });
  mockedRestGetMe.mockResolvedValue(customerUser);
  mockedRestGetBookableCleaners.mockResolvedValue(singleCleaner);
  mockedRestGetAvailabilityDisplay.mockResolvedValue({
    cleaner_id: 7,
    schedule: [],
  });
  mockedRestCreateCheckoutSession.mockResolvedValue({
    booking_id: 58,
    checkout_url: "https://checkout.stripe.com/test-session",
  });

  render(<BookingFlow />);
  const ws = openAssistantSocket();

  await screen.findByText("Room photos");

  await act(async () => {
    ws.message({
      type: "draft.patch",
      draft: {
        selected_cleaner_id: 7,
        service_date: "2026-03-20",
        start_hour: 9,
        end_hour: 12,
        selected_saved_address_id: 10,
        notes: "Please focus on the kitchen.",
      },
    });
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
  });

  await act(async () => {
    ws.message({
      type: "assistant.audio.chunk",
      data: "AAAAAA==",
      mime_type: "audio/pcm;rate=24000",
    });
    await Promise.resolve();
  });

  await act(async () => {
    ws.message({ type: "checkout.requested" });
    await Promise.resolve();
  });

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
  expect(mockedRedirectToUrl).not.toHaveBeenCalled();

  act(() => {
    MockAudioBufferSource.instances[0]?.stop();
  });

  await waitFor(() => {
    expect(mockedRedirectToUrl).toHaveBeenCalledWith(
      "https://checkout.stripe.com/test-session",
    );
  });
}, 15000);
