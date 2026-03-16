"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  type AudioRecorderSession,
  isMicrophoneStreamingSupported,
  startPcm16Recorder,
} from "@/features/onboarding/audioRecorder";
import type {
  ChatMessage,
  ClientMessage,
  OnboardingProfile,
  ServerAccountCreatedMessage,
  ServerMessage,
} from "@/features/onboarding/types";
import { storeAuthSession } from "@/lib/restClient";

type UseOnboardingLiveOptions = {
  onAccountCreated?: (message: ServerAccountCreatedMessage) => void;
};

type UseOnboardingLiveResult = {
  messages: ChatMessage[];
  profile: OnboardingProfile;
  status: string;
  errorMessage: string | null;
  isConnected: boolean;
  isStartingVoice: boolean;
  isVoiceActive: boolean;
  isSubmitting: boolean;
  microphoneSupported: boolean;
  sendText: (text: string) => void;
  submitAccount: (
    password: string,
    passwordConfirmation: string,
    profilePatch?: OnboardingProfile,
  ) => void;
  toggleVoice: () => void;
  clearError: () => void;
};

type SendMessageOptions = {
  suppressError?: boolean;
};

type SubmitAccountMessage = Extract<ClientMessage, { type: "submit.account" }>;

const restEndpoint =
  process.env.NEXT_PUBLIC_REST_ENDPOINT ?? "http://localhost:8000/api";

const requiredProfileFields: Array<keyof OnboardingProfile> = [
  "first_name",
  "last_name",
  "email",
  "phone",
];
const reconnectDelayMs = 1_000;
const keepaliveIntervalMs = 20_000;
const voiceStartTimeoutMs = 8_000;
const voiceStartTimeoutMessage =
  "Microphone setup is taking longer than expected. Try again or fill your details manually.";

function buildWebSocketEndpoint(): string {
  const normalizedRestEndpoint = restEndpoint.replace(/\/+$/, "");
  return `${normalizedRestEndpoint.replace(/^http/i, "ws")}/onboarding/live`;
}

function parseServerMessage(payload: unknown): ServerMessage | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const candidate = payload as Partial<ServerMessage> & { type?: string };
  if (!candidate.type || typeof candidate.type !== "string") {
    return null;
  }
  switch (candidate.type) {
    case "assistant.text":
    case "assistant.audio.chunk":
    case "assistant.interrupted":
    case "profile.patch":
    case "status":
    case "account.created":
    case "account.error":
      return candidate as ServerMessage;
    default:
      return null;
  }
}

function createMessageId(prefix: "assistant" | "user"): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
}

function buildUserMessage(text: string): ChatMessage {
  return {
    id: createMessageId("user"),
    sender: "user",
    text,
  };
}

function buildAssistantMessage(text: string): ChatMessage {
  return {
    id: createMessageId("assistant"),
    sender: "assistant",
    text,
  };
}

function base64ToBytes(base64Data: string): Uint8Array {
  const binary = atob(base64Data);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function pcm16ToFloat32(pcm16Bytes: Uint8Array): Float32Array {
  const view = new DataView(
    pcm16Bytes.buffer,
    pcm16Bytes.byteOffset,
    pcm16Bytes.byteLength,
  );
  const samples = new Float32Array(Math.floor(pcm16Bytes.byteLength / 2));
  for (let i = 0; i < samples.length; i += 1) {
    const value = view.getInt16(i * 2, true);
    samples[i] = value / 32768;
  }
  return samples;
}

function readSampleRate(mimeType: string | undefined): number {
  if (!mimeType) {
    return 24000;
  }
  const match = mimeType.match(/rate=(\d+)/i);
  if (!match) {
    return 24000;
  }
  return Number(match[1]) || 24000;
}

function closeAudioContext(audioContext: AudioContext | null): void {
  if (!audioContext) {
    return;
  }
  audioContext.close().catch(() => {});
}

export function useOnboardingLive(
  options?: UseOnboardingLiveOptions,
): UseOnboardingLiveResult {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [profile, setProfile] = useState<OnboardingProfile>({});
  const [status, setStatus] = useState("connecting");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isStartingVoice, setIsStartingVoice] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [socketGeneration, setSocketGeneration] = useState(0);
  const socketRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<AudioRecorderSession | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const scheduledPlaybackSourcesRef = useRef<Set<AudioBufferSourceNode>>(
    new Set(),
  );
  const reconnectTimeoutRef = useRef<number | null>(null);
  const keepaliveIntervalRef = useRef<number | null>(null);
  const shouldReconnectRef = useRef(true);
  const pendingSubmitRef = useRef<SubmitAccountMessage | null>(null);
  const pendingOpeningPromptRef = useRef(false);
  const hasRequestedOpeningPromptRef = useRef(false);
  const profileRef = useRef<OnboardingProfile>({});
  const isActiveRef = useRef(true);
  const voiceStartAttemptRef = useRef(0);
  const playbackQueueRef = useRef<Promise<void>>(Promise.resolve());
  const playbackGenerationRef = useRef(0);
  const nextStartTimeRef = useRef(0);
  const onAccountCreated = options?.onAccountCreated;
  const onAccountCreatedRef = useRef(onAccountCreated);

  useEffect(() => {
    onAccountCreatedRef.current = onAccountCreated;
  }, [onAccountCreated]);

  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);

  useEffect(() => {
    isActiveRef.current = true;
    return () => {
      isActiveRef.current = false;
    };
  }, []);

  // Keep SSR and the first client render identical, then detect support after mount.
  const [microphoneSupported, setMicrophoneSupported] = useState(true);

  useEffect(() => {
    setMicrophoneSupported(isMicrophoneStreamingSupported());
  }, []);

  const clearReconnectTimeout = useCallback(() => {
    const reconnectTimeout = reconnectTimeoutRef.current;
    if (reconnectTimeout === null) {
      return;
    }
    window.clearTimeout(reconnectTimeout);
    reconnectTimeoutRef.current = null;
  }, []);

  const clearKeepaliveInterval = useCallback(() => {
    const keepaliveInterval = keepaliveIntervalRef.current;
    if (keepaliveInterval === null) {
      return;
    }
    window.clearInterval(keepaliveInterval);
    keepaliveIntervalRef.current = null;
  }, []);

  const scheduleReconnect = useCallback(() => {
    if (!shouldReconnectRef.current || reconnectTimeoutRef.current !== null) {
      return;
    }
    setIsConnected(false);
    setStatus("reconnecting");
    reconnectTimeoutRef.current = window.setTimeout(() => {
      reconnectTimeoutRef.current = null;
      if (!shouldReconnectRef.current) {
        return;
      }
      setSocketGeneration((prev) => prev + 1);
    }, reconnectDelayMs);
  }, []);

  useEffect(() => {
    shouldReconnectRef.current = true;
    return () => {
      shouldReconnectRef.current = false;
      clearReconnectTimeout();
      clearKeepaliveInterval();
    };
  }, [clearKeepaliveInterval, clearReconnectTimeout]);

  const sendMessage = useCallback(
    (message: ClientMessage, options?: SendMessageOptions) => {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        if (!options?.suppressError) {
          setErrorMessage("Connection is not ready. Reconnecting...");
        }
        if (!socket || socket.readyState !== WebSocket.CONNECTING) {
          scheduleReconnect();
        }
        return false;
      }
      socket.send(JSON.stringify(message));
      return true;
    },
    [scheduleReconnect],
  );

  const resetAssistantAudioPlayback = useCallback(() => {
    playbackGenerationRef.current += 1;
    playbackQueueRef.current = Promise.resolve();
    nextStartTimeRef.current = 0;

    for (const source of scheduledPlaybackSourcesRef.current) {
      try {
        source.stop();
      } catch {}
      try {
        source.disconnect();
      } catch {}
    }
    scheduledPlaybackSourcesRef.current.clear();

    const audioContext = audioContextRef.current;
    audioContextRef.current = null;
    closeAudioContext(audioContext);
  }, []);

  const playAssistantAudioChunk = useCallback(
    (payload: { data: string; mimeType?: string }) => {
      const playbackGeneration = playbackGenerationRef.current;
      playbackQueueRef.current = playbackQueueRef.current.then(async () => {
        if (
          !isActiveRef.current ||
          playbackGeneration !== playbackGenerationRef.current
        ) {
          return;
        }
        const sampleRate = readSampleRate(payload.mimeType);
        let audioContext = audioContextRef.current;
        if (!audioContext) {
          audioContext = new AudioContext({ sampleRate });
        }
        if (
          !isActiveRef.current ||
          playbackGeneration !== playbackGenerationRef.current
        ) {
          closeAudioContext(audioContext);
          return;
        }
        audioContextRef.current = audioContext;
        const bytes = base64ToBytes(payload.data);
        const samples = pcm16ToFloat32(bytes);
        const buffer = audioContext.createBuffer(1, samples.length, sampleRate);
        buffer.getChannelData(0).set(samples);
        const source = audioContext.createBufferSource();
        scheduledPlaybackSourcesRef.current.add(source);
        source.buffer = buffer;
        source.connect(audioContext.destination);
        const currentTime = audioContext.currentTime;
        let nextStartTime = nextStartTimeRef.current;
        if (nextStartTime === 0 || nextStartTime < currentTime) {
          nextStartTime = currentTime + 0.05;
        }
        source.onended = () => {
          scheduledPlaybackSourcesRef.current.delete(source);
        };
        source.start(nextStartTime);
        nextStartTimeRef.current = nextStartTime + buffer.duration;
      });
    },
    [],
  );

  const stopVoice = useCallback(() => {
    voiceStartAttemptRef.current += 1;
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (isActiveRef.current) {
      setIsStartingVoice(false);
    }
    if (recorder) {
      recorder.stop();
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({ type: "user.audio.end" } satisfies ClientMessage),
        );
      }
    }
    if (isActiveRef.current) {
      setIsVoiceActive(false);
    }
  }, []);

  const requestOpeningPrompt = useCallback(() => {
    if (hasRequestedOpeningPromptRef.current) {
      return;
    }
    if (profileRef.current.first_name?.trim()) {
      hasRequestedOpeningPromptRef.current = true;
      pendingOpeningPromptRef.current = false;
      return;
    }

    const sent = sendMessage(
      { type: "onboarding.begin" },
      { suppressError: true },
    );
    if (sent) {
      hasRequestedOpeningPromptRef.current = true;
      pendingOpeningPromptRef.current = false;
      return;
    }
    pendingOpeningPromptRef.current = true;
  }, [sendMessage]);

  const startVoice = useCallback(async () => {
    if (!microphoneSupported || !isMicrophoneStreamingSupported()) {
      setMicrophoneSupported(false);
      setErrorMessage("Microphone is not supported in this browser.");
      return;
    }
    if (recorderRef.current || isStartingVoice) {
      return;
    }
    const attemptId = voiceStartAttemptRef.current + 1;
    voiceStartAttemptRef.current = attemptId;
    try {
      setErrorMessage(null);
      setIsStartingVoice(true);
      const recorderPromise = startPcm16Recorder((chunk) => {
        sendMessage(
          {
            type: "user.audio.chunk",
            data: chunk.data,
            mime_type: chunk.mimeType,
          },
          { suppressError: true },
        );
      }).then((session) => {
        if (
          !isActiveRef.current ||
          voiceStartAttemptRef.current !== attemptId
        ) {
          session.stop();
          throw new Error("Voice startup invalidated.");
        }
        return session;
      });
      const startupTimeout = window.setTimeout(() => {
        if (
          !isActiveRef.current ||
          voiceStartAttemptRef.current !== attemptId
        ) {
          return;
        }
        voiceStartAttemptRef.current += 1;
        setIsStartingVoice(false);
        setIsVoiceActive(false);
        setErrorMessage(voiceStartTimeoutMessage);
      }, voiceStartTimeoutMs);
      const session = await recorderPromise.finally(() => {
        window.clearTimeout(startupTimeout);
      });
      if (!isActiveRef.current || voiceStartAttemptRef.current !== attemptId) {
        session.stop();
        return;
      }
      recorderRef.current = session;
      setIsVoiceActive(true);
      requestOpeningPrompt();
    } catch (error: unknown) {
      if (!isActiveRef.current || voiceStartAttemptRef.current !== attemptId) {
        return;
      }
      const detail =
        error instanceof Error
          ? error.message
          : "Unable to access microphone input.";
      setErrorMessage(detail);
      setIsVoiceActive(false);
    } finally {
      if (isActiveRef.current && voiceStartAttemptRef.current === attemptId) {
        setIsStartingVoice(false);
      }
    }
  }, [isStartingVoice, microphoneSupported, requestOpeningPrompt, sendMessage]);

  const toggleVoice = useCallback(() => {
    if (isStartingVoice) {
      return;
    }
    if (isVoiceActive) {
      stopVoice();
      return;
    }
    void startVoice();
  }, [isStartingVoice, isVoiceActive, startVoice, stopVoice]);

  const sendText = useCallback(
    (text: string) => {
      const cleanedText = text.trim();
      if (!cleanedText) {
        return;
      }
      const sent = sendMessage({ type: "user.text", text: cleanedText });
      if (sent) {
        setMessages((prev) => [...prev, buildUserMessage(cleanedText)]);
      }
    },
    [sendMessage],
  );

  const submitAccount = useCallback(
    (
      password: string,
      passwordConfirmation: string,
      profilePatch?: OnboardingProfile,
    ) => {
      const cleanedPassword = password.trim();
      if (!cleanedPassword) {
        setErrorMessage("Password is required.");
        return;
      }
      const cleanedPasswordConfirmation = passwordConfirmation.trim();
      if (!cleanedPasswordConfirmation) {
        setErrorMessage("Password confirmation is required.");
        return;
      }
      if (cleanedPasswordConfirmation !== cleanedPassword) {
        setErrorMessage("Password confirmation does not match.");
        return;
      }
      const effectiveProfile: OnboardingProfile = {
        ...profile,
        ...(profilePatch ?? {}),
      };
      const missingFields = requiredProfileFields.filter((fieldName) => {
        const value = effectiveProfile[fieldName];
        return !value || !value.trim();
      });
      if (missingFields.length > 0) {
        setErrorMessage(
          `Missing required fields: ${missingFields.join(", ").replaceAll("_", " ")}.`,
        );
        return;
      }
      const message: SubmitAccountMessage = {
        type: "submit.account",
        password: cleanedPassword,
        password_confirmation: cleanedPasswordConfirmation,
      };
      if (profilePatch && Object.keys(profilePatch).length > 0) {
        message.profile = profilePatch;
      }
      const sent = sendMessage(message, { suppressError: true });
      setProfile(effectiveProfile);
      if (sent) {
        setIsSubmitting(true);
        return;
      }
      pendingSubmitRef.current = message;
      setIsSubmitting(true);
      setErrorMessage(
        "Connection dropped. Reconnecting and retrying account creation.",
      );
      scheduleReconnect();
    },
    [profile, scheduleReconnect, sendMessage],
  );

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  useEffect(() => {
    if (socketGeneration > 0) {
      setStatus("connecting");
    }
    clearKeepaliveInterval();
    const socket = new WebSocket(buildWebSocketEndpoint());
    socketRef.current = socket;
    const isCurrentSocket = () => socketRef.current === socket;

    const handleOpen = () => {
      if (!isCurrentSocket()) {
        return;
      }
      clearReconnectTimeout();
      clearKeepaliveInterval();
      keepaliveIntervalRef.current = window.setInterval(() => {
        if (socket.readyState !== WebSocket.OPEN) {
          return;
        }
        socket.send(
          JSON.stringify({ type: "session.keepalive" } satisfies ClientMessage),
        );
      }, keepaliveIntervalMs);
      setIsConnected(true);
      setStatus("connected");
      setErrorMessage(null);
      const currentProfile = profileRef.current;
      const startMessage: ClientMessage = { type: "session.start" };
      if (Object.keys(currentProfile).length > 0) {
        startMessage.profile = currentProfile;
      }
      socket.send(JSON.stringify(startMessage));
      if (
        pendingOpeningPromptRef.current &&
        !hasRequestedOpeningPromptRef.current &&
        !currentProfile.first_name?.trim()
      ) {
        socket.send(
          JSON.stringify({ type: "onboarding.begin" } satisfies ClientMessage),
        );
        pendingOpeningPromptRef.current = false;
        hasRequestedOpeningPromptRef.current = true;
      }
      const pendingSubmit = pendingSubmitRef.current;
      if (!pendingSubmit) {
        return;
      }
      pendingSubmitRef.current = null;
      socket.send(JSON.stringify(pendingSubmit));
    };

    const handleMessage = (event: MessageEvent<string>) => {
      if (!isCurrentSocket()) {
        return;
      }
      let parsedPayload: unknown;
      try {
        parsedPayload = JSON.parse(event.data);
      } catch {
        setErrorMessage("Received invalid JSON message from server.");
        return;
      }
      const message = parseServerMessage(parsedPayload);
      if (!message) {
        return;
      }
      switch (message.type) {
        case "assistant.text":
          setMessages((prev) => [...prev, buildAssistantMessage(message.text)]);
          break;
        case "assistant.audio.chunk":
          playAssistantAudioChunk({
            data: message.data,
            mimeType: message.mime_type,
          });
          break;
        case "assistant.interrupted":
          resetAssistantAudioPlayback();
          break;
        case "profile.patch":
          setProfile((prev) => ({ ...prev, ...message.profile }));
          break;
        case "status":
          setStatus(message.status);
          break;
        case "account.error":
          pendingSubmitRef.current = null;
          setIsSubmitting(false);
          setStatus("error");
          setErrorMessage(message.detail);
          break;
        case "account.created":
          pendingSubmitRef.current = null;
          setIsSubmitting(false);
          stopVoice();
          storeAuthSession({
            token: message.token,
            userId: String(message.user.id),
          });
          onAccountCreatedRef.current?.(message);
          break;
      }
    };

    const handleError = () => {
      if (!isCurrentSocket()) {
        return;
      }
      if (socket.readyState === WebSocket.CLOSING) {
        return;
      }
      scheduleReconnect();
      setErrorMessage(
        "WebSocket error while communicating with onboarding service.",
      );
    };

    const handleClose = () => {
      if (!isCurrentSocket()) {
        return;
      }
      clearKeepaliveInterval();
      resetAssistantAudioPlayback();
      setIsConnected(false);
      if (!shouldReconnectRef.current) {
        stopVoice();
        setStatus("closed");
        return;
      }
      scheduleReconnect();
    };

    socket.addEventListener("open", handleOpen);
    socket.addEventListener("message", handleMessage);
    socket.addEventListener("error", handleError);
    socket.addEventListener("close", handleClose);

    return () => {
      clearKeepaliveInterval();
      socket.removeEventListener("open", handleOpen);
      socket.removeEventListener("message", handleMessage);
      socket.removeEventListener("error", handleError);
      socket.removeEventListener("close", handleClose);
      socket.close();
      if (isCurrentSocket()) {
        socketRef.current = null;
      }
      resetAssistantAudioPlayback();
    };
  }, [
    clearKeepaliveInterval,
    clearReconnectTimeout,
    playAssistantAudioChunk,
    resetAssistantAudioPlayback,
    scheduleReconnect,
    socketGeneration,
    stopVoice,
  ]);

  useEffect(
    () => () => {
      stopVoice();
    },
    [stopVoice],
  );

  return {
    messages,
    profile,
    status,
    errorMessage,
    isConnected,
    isStartingVoice,
    isVoiceActive,
    isSubmitting,
    microphoneSupported,
    sendText,
    submitAccount,
    toggleVoice,
    clearError,
  };
}
