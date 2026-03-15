import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useBookingAssistantLive } from "@/features/bookings/useBookingAssistantLive";
import {
  isMicrophoneStreamingSupported,
  startPcm16Recorder,
} from "@/features/onboarding/audioRecorder";

vi.mock("@/features/onboarding/audioRecorder", () => ({
  isMicrophoneStreamingSupported: vi.fn(() => true),
  startPcm16Recorder: vi.fn(),
}));

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    getStoredAuthToken: vi.fn(() => "jwt-token"),
  };
});

class MockWebSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  static instances: MockWebSocket[] = [];

  readonly url: string;
  readyState = MockWebSocket.CONNECTING;
  sent: string[] = [];
  private readonly listeners = new Map<string, Array<() => void>>();

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  addEventListener(type: string, listener: () => void) {
    const existing = this.listeners.get(type) ?? [];
    existing.push(listener);
    this.listeners.set(type, existing);
  }

  removeEventListener(type: string, listener: () => void) {
    const existing = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      existing.filter((item) => item !== listener),
    );
  }

  send(data: string) {
    this.sent.push(data);
  }

  open() {
    this.readyState = MockWebSocket.OPEN;
    this.emit("open");
  }

  error() {
    this.emit("error");
  }

  close() {
    this.readyState = MockWebSocket.CLOSED;
    this.emit("close");
  }

  private emit(type: string) {
    const callbacks = this.listeners.get(type) ?? [];
    callbacks.forEach((callback) => {
      callback();
    });
  }
}

function HookHarness() {
  const state = useBookingAssistantLive();

  return (
    <div>
      <span data-testid="status">{state.status}</span>
      <span data-testid="error">{state.errorMessage ?? ""}</span>
      <span data-testid="voice-active">
        {state.isVoiceActive ? "yes" : "no"}
      </span>
      <button type="button" onClick={() => state.toggleVoice()}>
        Toggle voice
      </button>
    </div>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  MockWebSocket.instances = [];
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("stops voice capture when the booking websocket errors during recording", async () => {
  const stopRecorder = vi.fn();
  vi.mocked(startPcm16Recorder).mockResolvedValue({
    stop: stopRecorder,
  });

  render(<HookHarness />);

  const socket = MockWebSocket.instances[0];
  expect(socket).toBeDefined();

  act(() => {
    socket.open();
  });

  fireEvent.click(screen.getByRole("button", { name: "Toggle voice" }));

  await waitFor(() => {
    expect(screen.getByTestId("voice-active")).toHaveTextContent("yes");
  });

  act(() => {
    socket.error();
  });

  await waitFor(() => {
    expect(screen.getByTestId("voice-active")).toHaveTextContent("no");
  });

  expect(stopRecorder).toHaveBeenCalledTimes(1);
  expect(screen.getByTestId("error")).toHaveTextContent(
    "WebSocket error while communicating with Clara.",
  );
});
