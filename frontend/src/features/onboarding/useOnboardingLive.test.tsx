import { act, fireEvent, render, screen } from "@testing-library/react";
import {
  isMicrophoneStreamingSupported,
  startPcm16Recorder,
} from "@/features/onboarding/audioRecorder";
import type { ServerAccountCreatedMessage } from "@/features/onboarding/types";
import { useOnboardingLive } from "@/features/onboarding/useOnboardingLive";

vi.mock("@/features/onboarding/audioRecorder", () => ({
  isMicrophoneStreamingSupported: vi.fn(() => false),
  startPcm16Recorder: vi.fn(),
}));

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  static instances: MockWebSocket[] = [];

  readonly url: string;
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  private readonly listeners = new Map<
    string,
    Array<(event: MockWebSocketEvent) => void>
  >();

  constructor(url: string) {
    this.url = url;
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

function HookHarness({
  onAccountCreated,
}: {
  onAccountCreated: (message: ServerAccountCreatedMessage) => void;
}) {
  const state = useOnboardingLive({ onAccountCreated });
  return (
    <div>
      <span data-testid="first-name">{state.profile.first_name ?? ""}</span>
      <span data-testid="status">{state.status}</span>
      <span data-testid="error">{state.errorMessage ?? ""}</span>
      <span data-testid="voice-active">
        {state.isVoiceActive ? "yes" : "no"}
      </span>
      <button
        type="button"
        onClick={() => state.submitAccount("Password123!", "Password123!")}
      >
        Submit
      </button>
      <button
        type="button"
        onClick={() =>
          state.submitAccount("Password123!", "Password123!", {
            first_name: "Manual",
            last_name: "Doe",
            email: "manual@example.com",
            phone: "+15555550150",
          })
        }
      >
        Submit edited
      </button>
      <button type="button" onClick={() => state.toggleVoice()}>
        Voice
      </button>
    </div>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  MockWebSocket.instances = [];
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(false);
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("applies profile patches and sends submit.account when required fields exist", () => {
  render(<HookHarness onAccountCreated={vi.fn()} />);

  const ws = MockWebSocket.instances[0];
  expect(ws).toBeDefined();

  act(() => {
    ws.open();
  });

  act(() => {
    ws.message({
      type: "profile.patch",
      profile: {
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        phone: "+15555550123",
      },
    });
  });

  expect(screen.getByTestId("first-name")).toHaveTextContent("Jane");

  fireEvent.click(screen.getByRole("button", { name: "Submit" }));

  const sentMessages = ws.sent.map((entry) => JSON.parse(entry));
  expect(sentMessages).toContainEqual(
    expect.objectContaining({
      type: "submit.account",
      password: "Password123!",
      password_confirmation: "Password123!",
    }),
  );
});

test("sends manual profile edits with submit.account", () => {
  render(<HookHarness onAccountCreated={vi.fn()} />);

  const ws = MockWebSocket.instances[0];
  expect(ws).toBeDefined();

  act(() => {
    ws.open();
  });

  fireEvent.click(screen.getByRole("button", { name: "Submit edited" }));

  const sentMessages = ws.sent.map((entry) => JSON.parse(entry));
  expect(sentMessages).toContainEqual(
    expect.objectContaining({
      type: "submit.account",
      profile: {
        first_name: "Manual",
        last_name: "Doe",
        email: "manual@example.com",
        phone: "+15555550150",
      },
    }),
  );
});

test("stores auth payload and calls onAccountCreated on account.created", () => {
  const onAccountCreated = vi.fn();
  render(<HookHarness onAccountCreated={onAccountCreated} />);

  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  act(() => {
    ws.message({
      type: "account.created",
      token: "jwt-token",
      user: {
        id: 42,
        email: "jane@example.com",
        first_name: "Jane",
        last_name: "Doe",
      },
    });
  });

  expect(sessionStorage.getItem("token")).toBe("jwt-token");
  expect(sessionStorage.getItem("userId")).toBe("42");
  expect(onAccountCreated).toHaveBeenCalledTimes(1);
});

test("sets error status when account creation fails", () => {
  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  act(() => {
    ws.message({
      type: "account.error",
      detail: "User already exists.",
    });
  });

  expect(screen.getByTestId("status")).toHaveTextContent("error");
  expect(screen.getByTestId("error")).toHaveTextContent("User already exists.");
});

test("shows microphone fallback error when voice is toggled without support", () => {
  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];
  act(() => {
    ws.open();
  });

  fireEvent.click(screen.getByRole("button", { name: "Voice" }));
  expect(screen.getByTestId("error")).toHaveTextContent(
    /Microphone is not supported/i,
  );
});

test("clears websocket error after a successful connection opens", () => {
  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    (ws as unknown as { emit: (type: string, event: unknown) => void }).emit(
      "error",
      {},
    );
  });
  expect(screen.getByTestId("error")).toHaveTextContent(
    /WebSocket error while communicating/i,
  );

  act(() => {
    ws.open();
  });
  expect(screen.getByTestId("error")).toHaveTextContent("");
});

test("sends keepalive messages while websocket stays open", () => {
  vi.useFakeTimers();
  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  act(() => {
    vi.advanceTimersByTime(20_000);
  });

  const sentMessages = ws.sent.map((entry) => JSON.parse(entry));
  expect(sentMessages).toContainEqual(
    expect.objectContaining({ type: "session.keepalive" }),
  );
});

test("reconnects and retries submit.account after an unexpected close", () => {
  vi.useFakeTimers();
  render(<HookHarness onAccountCreated={vi.fn()} />);

  const ws = MockWebSocket.instances[0];
  act(() => {
    ws.open();
  });
  act(() => {
    ws.message({
      type: "profile.patch",
      profile: {
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        phone: "+15555550123",
      },
    });
  });

  act(() => {
    ws.close();
  });
  fireEvent.click(screen.getByRole("button", { name: "Submit" }));

  act(() => {
    vi.advanceTimersByTime(1_000);
  });

  const reconnectedSocket = MockWebSocket.instances[1];
  expect(reconnectedSocket).toBeDefined();
  if (!reconnectedSocket) {
    throw new Error("Expected websocket reconnect to create a second socket.");
  }
  act(() => {
    reconnectedSocket.open();
  });

  const sentMessages = reconnectedSocket.sent.map((entry) => JSON.parse(entry));
  const sessionStartMessage = sentMessages.find(
    (message) => message.type === "session.start",
  );
  expect(sessionStartMessage).toEqual(
    expect.objectContaining({
      type: "session.start",
      profile: {
        first_name: "Jane",
        last_name: "Doe",
        email: "jane@example.com",
        phone: "+15555550123",
      },
    }),
  );
  expect(sentMessages).toContainEqual(
    expect.objectContaining({
      type: "submit.account",
      password: "Password123!",
      password_confirmation: "Password123!",
    }),
  );
});

test("keeps voice active while reconnecting after socket loss", async () => {
  vi.useFakeTimers();
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
  const stopRecorder = vi.fn();
  vi.mocked(startPcm16Recorder).mockResolvedValue({ stop: stopRecorder });

  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });
  expect(screen.getByTestId("voice-active")).toHaveTextContent("yes");

  act(() => {
    ws.close();
  });

  act(() => {
    vi.advanceTimersByTime(1_000);
  });

  const reconnectedSocket = MockWebSocket.instances[1];
  expect(reconnectedSocket).toBeDefined();
  if (!reconnectedSocket) {
    throw new Error("Expected websocket reconnect to create a second socket.");
  }
  act(() => {
    reconnectedSocket.open();
  });

  expect(screen.getByTestId("voice-active")).toHaveTextContent("yes");
  expect(startPcm16Recorder).toHaveBeenCalledTimes(1);
  expect(stopRecorder).not.toHaveBeenCalled();
});
