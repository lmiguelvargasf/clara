import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import {
  isMicrophoneStreamingSupported,
  startPcm16Recorder,
  warmMicPermission,
} from "@/features/onboarding/audioRecorder";
import type { ServerAccountCreatedMessage } from "@/features/onboarding/types";
import { useOnboardingLive } from "@/features/onboarding/useOnboardingLive";

vi.mock("@/features/onboarding/audioRecorder", () => ({
  isMicrophoneStreamingSupported: vi.fn(() => false),
  startPcm16Recorder: vi.fn(),
  warmMicPermission: vi.fn().mockResolvedValue(undefined),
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

class MockAudioBuffer {
  static instances: MockAudioBuffer[] = [];

  readonly length: number;
  readonly sampleRate: number;
  channels: Array<Float32Array>;

  constructor({
    length,
    sampleRate,
    numberOfChannels,
  }: {
    length: number;
    sampleRate: number;
    numberOfChannels: number;
  }) {
    this.length = length;
    this.sampleRate = sampleRate;
    this.channels = Array.from({ length: numberOfChannels }, () => {
      return new Float32Array(length);
    });
    MockAudioBuffer.instances.push(this);
  }

  get duration() {
    return this.length / this.sampleRate;
  }

  getChannelData(channelNumber: number) {
    return this.channels[channelNumber] ?? new Float32Array();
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
      <span data-testid="voice-starting">
        {state.isStartingVoice ? "yes" : "no"}
      </span>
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
  MockAudioBuffer.instances = [];
  MockAudioBufferSource.instances = [];
  MockAudioContext.instances = [];
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(false);
  vi.stubGlobal("WebSocket", MockWebSocket as unknown as typeof WebSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("does not warm microphone permission on mount", async () => {
  render(<HookHarness onAccountCreated={vi.fn()} />);

  await act(async () => {
    await Promise.resolve();
  });

  expect(warmMicPermission).not.toHaveBeenCalled();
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
  const sentMessages = ws.sent.map((entry) => JSON.parse(entry));
  expect(sentMessages).not.toContainEqual({ type: "onboarding.begin" });
});

test("requests Clara's spoken intro only after voice starts", async () => {
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
  vi.mocked(startPcm16Recorder).mockResolvedValue({ stop: vi.fn() });

  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  expect(ws.sent.map((entry) => JSON.parse(entry))).toEqual([
    { type: "session.start" },
  ]);

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });

  expect(ws.sent.map((entry) => JSON.parse(entry))).toContainEqual({
    type: "onboarding.begin",
  });
});

test("waits for microphone startup before requesting Clara's spoken intro", async () => {
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
  let resolveRecorder: ((value: { stop: () => void }) => void) | null = null;
  vi.mocked(startPcm16Recorder).mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveRecorder = resolve;
      }),
  );

  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });

  const sentMessages = ws.sent.map((entry) => JSON.parse(entry));
  expect(sentMessages).not.toContainEqual({ type: "onboarding.begin" });
  expect(screen.getByTestId("voice-starting")).toHaveTextContent("yes");
  expect(screen.getByTestId("voice-active")).toHaveTextContent("no");

  await act(async () => {
    resolveRecorder?.({ stop: vi.fn() });
    await Promise.resolve();
  });

  expect(ws.sent.map((entry) => JSON.parse(entry))).toContainEqual({
    type: "onboarding.begin",
  });
  expect(screen.getByTestId("voice-starting")).toHaveTextContent("no");
  expect(screen.getByTestId("voice-active")).toHaveTextContent("yes");
});

test("stops the recorder if onboarding unmounts during microphone startup", async () => {
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
  const stopRecorder = vi.fn();
  let resolveRecorder: ((value: { stop: () => void }) => void) | null = null;
  vi.mocked(startPcm16Recorder).mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveRecorder = resolve;
      }),
  );

  const { unmount } = render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });

  expect(screen.getByTestId("voice-starting")).toHaveTextContent("yes");

  unmount();

  await act(async () => {
    resolveRecorder?.({ stop: stopRecorder });
    await Promise.resolve();
  });

  expect(stopRecorder).toHaveBeenCalledTimes(1);
  expect(ws.sent.map((entry) => JSON.parse(entry))).not.toContainEqual({
    type: "onboarding.begin",
  });
});

test("recovers from stalled microphone startup after strict-mode remounts", async () => {
  vi.useFakeTimers();
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
  vi.mocked(startPcm16Recorder).mockImplementation(() => new Promise(() => {}));

  render(
    <StrictMode>
      <HookHarness onAccountCreated={vi.fn()} />
    </StrictMode>,
  );
  const ws = MockWebSocket.instances.at(-1);
  if (!ws) {
    throw new Error("Expected onboarding websocket to be created.");
  }

  act(() => {
    ws.open();
  });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });

  expect(screen.getByTestId("voice-starting")).toHaveTextContent("yes");

  act(() => {
    vi.advanceTimersByTime(8_000);
  });

  expect(screen.getByTestId("voice-starting")).toHaveTextContent("no");
  expect(screen.getByTestId("voice-active")).toHaveTextContent("no");
  expect(screen.getByTestId("error")).toHaveTextContent(
    /taking longer than expected/i,
  );
});

test("recovers when microphone startup hangs", async () => {
  vi.useFakeTimers();
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
  const stopRecorder = vi.fn();
  let resolveRecorder: ((value: { stop: () => void }) => void) | null = null;
  vi.mocked(startPcm16Recorder).mockImplementation(
    () =>
      new Promise((resolve) => {
        resolveRecorder = resolve;
      }),
  );

  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });

  expect(screen.getByTestId("voice-starting")).toHaveTextContent("yes");

  act(() => {
    vi.advanceTimersByTime(8_000);
  });

  expect(screen.getByTestId("voice-starting")).toHaveTextContent("no");
  expect(screen.getByTestId("voice-active")).toHaveTextContent("no");
  expect(screen.getByTestId("error")).toHaveTextContent(
    /taking longer than expected/i,
  );
  expect(ws.sent.map((entry) => JSON.parse(entry))).not.toContainEqual({
    type: "onboarding.begin",
  });

  await act(async () => {
    resolveRecorder?.({ stop: stopRecorder });
    await Promise.resolve();
  });

  expect(stopRecorder).toHaveBeenCalledTimes(1);
});

test("allows retry after microphone startup times out", async () => {
  vi.useFakeTimers();
  vi.mocked(isMicrophoneStreamingSupported).mockReturnValue(true);
  const firstStopRecorder = vi.fn();
  let firstResolveRecorder: ((value: { stop: () => void }) => void) | null =
    null;
  let startCallCount = 0;
  vi.mocked(startPcm16Recorder).mockImplementation(() => {
    startCallCount += 1;
    if (startCallCount === 1) {
      return new Promise((resolve) => {
        firstResolveRecorder = resolve;
      });
    }
    return Promise.resolve({ stop: vi.fn() });
  });

  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });

  act(() => {
    vi.advanceTimersByTime(8_000);
  });

  expect(screen.getByTestId("error")).toHaveTextContent(
    /taking longer than expected/i,
  );
  expect(screen.getByTestId("voice-active")).toHaveTextContent("no");

  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Voice" }));
    await Promise.resolve();
  });

  expect(screen.getByTestId("error")).toHaveTextContent("");
  expect(screen.getByTestId("voice-active")).toHaveTextContent("yes");
  expect(ws.sent.map((entry) => JSON.parse(entry))).toContainEqual({
    type: "onboarding.begin",
  });

  await act(async () => {
    firstResolveRecorder?.({ stop: firstStopRecorder });
    await Promise.resolve();
  });

  expect(firstStopRecorder).toHaveBeenCalledTimes(1);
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

test("clears queued assistant audio when Gemini interrupts playback", async () => {
  vi.stubGlobal(
    "AudioContext",
    MockAudioContext as unknown as typeof AudioContext,
  );

  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  const audioChunk = {
    type: "assistant.audio.chunk",
    data: "AAAAAA==",
    mime_type: "audio/pcm;rate=24000",
  };

  await act(async () => {
    ws.message(audioChunk);
    await Promise.resolve();
  });

  await act(async () => {
    ws.message(audioChunk);
    await Promise.resolve();
  });

  expect(MockAudioBufferSource.instances).toHaveLength(2);

  act(() => {
    ws.message({ type: "assistant.interrupted" });
  });

  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });

  expect(MockAudioBufferSource.instances[0]?.stop).toHaveBeenCalledTimes(1);
  expect(MockAudioBufferSource.instances[1]?.stop).toHaveBeenCalledTimes(1);
  expect(MockAudioContext.instances[0]?.close).toHaveBeenCalledTimes(1);
  expect(MockAudioBufferSource.instances).toHaveLength(2);
});

test("schedules assistant audio chunks against a rolling next start time", async () => {
  vi.stubGlobal(
    "AudioContext",
    MockAudioContext as unknown as typeof AudioContext,
  );

  render(<HookHarness onAccountCreated={vi.fn()} />);
  const ws = MockWebSocket.instances[0];

  act(() => {
    ws.open();
  });

  const pcmBytes = Uint8Array.from([255, 127, 0, 128, 0, 64, 0, 192]);

  await act(async () => {
    ws.message({
      type: "assistant.audio.chunk",
      data: Buffer.from(pcmBytes).toString("base64"),
      mime_type: "audio/pcm;rate=48000",
    });
    await Promise.resolve();
  });

  await act(async () => {
    ws.message({
      type: "assistant.audio.chunk",
      data: Buffer.from(pcmBytes).toString("base64"),
      mime_type: "audio/pcm;rate=48000",
    });
    await Promise.resolve();
  });

  expect(MockAudioContext.instances[0]?.sampleRate).toBe(48_000);
  expect(MockAudioBuffer.instances[0]?.sampleRate).toBe(48_000);
  expect(MockAudioBuffer.instances[1]?.sampleRate).toBe(48_000);
  expect(MockAudioBufferSource.instances[0]?.start).toHaveBeenCalledWith(0.05);
  expect(MockAudioBufferSource.instances[1]?.start).toHaveBeenCalledWith(
    0.05 + (MockAudioBuffer.instances[0]?.duration ?? 0),
  );
  expect(
    Array.from(MockAudioBuffer.instances[0]?.getChannelData(0) ?? []),
  ).toEqual([32767 / 32768, -1, 0.5, -0.5]);
});
