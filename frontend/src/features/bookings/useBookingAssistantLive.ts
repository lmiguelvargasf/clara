"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type {
  BookingAssistantChatMessage,
  BookingAssistantClientMessage,
  BookingAssistantDraft,
  BookingAssistantRecommendation,
  BookingAssistantServerMessage,
} from "@/features/bookings/bookingAssistantTypes";
import {
  type AudioRecorderSession,
  isMicrophoneStreamingSupported,
  startPcm16Recorder,
} from "@/features/onboarding/audioRecorder";
import { getStoredAuthToken } from "@/lib/restClient";

type UseBookingAssistantLiveOptions = {
  initialDraft?: BookingAssistantDraft;
  onCheckoutRequested?: (draft: BookingAssistantDraft) => Promise<void> | void;
  onDraftPatch?: (draft: BookingAssistantDraft) => void;
};

type UseBookingAssistantLiveResult = {
  messages: BookingAssistantChatMessage[];
  status: string;
  errorMessage: string | null;
  isConnected: boolean;
  isVoiceActive: boolean;
  isAssistantSpeaking: boolean;
  microphoneSupported: boolean;
  recommendations: BookingAssistantRecommendation[];
  sendText: (text: string) => void;
  sendSilentText: (text: string) => void;
  sendDraftPatch: (patch: BookingAssistantDraft) => void;
  toggleVoice: () => void;
  clearError: () => void;
};

type SendMessageOptions = {
  suppressError?: boolean;
};

const restEndpoint =
  process.env.NEXT_PUBLIC_REST_ENDPOINT ?? "http://localhost:8000/api";
const reconnectDelayMs = 1_000;
const keepaliveIntervalMs = 20_000;
const bookingAssistantSubprotocol = "clara-bookings.v1";
const bookingAssistantAuthSubprotocolPrefix = "clara-auth.";

function buildWebSocketEndpoint(): string {
  const normalizedRestEndpoint = restEndpoint.replace(/\/+$/, "");
  const endpoint = new URL(
    `${normalizedRestEndpoint.replace(/^http/i, "ws")}/bookings/live`,
  );
  return endpoint.toString();
}

function buildWebSocketProtocols(): string[] {
  const protocols = [bookingAssistantSubprotocol];
  const token = getStoredAuthToken();
  if (token) {
    protocols.push(`${bookingAssistantAuthSubprotocolPrefix}${token}`);
  }
  return protocols;
}

function parseServerMessage(
  payload: unknown,
): BookingAssistantServerMessage | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }
  const candidate = payload as Partial<BookingAssistantServerMessage> & {
    type?: string;
  };
  if (!candidate.type || typeof candidate.type !== "string") {
    return null;
  }
  switch (candidate.type) {
    case "assistant.text":
      return typeof candidate.text === "string"
        ? (candidate as BookingAssistantServerMessage)
        : null;
    case "assistant.audio.chunk":
      return typeof candidate.data === "string" &&
        (candidate.mime_type === undefined ||
          typeof candidate.mime_type === "string")
        ? (candidate as BookingAssistantServerMessage)
        : null;
    case "assistant.interrupted":
      return candidate as BookingAssistantServerMessage;
    case "draft.patch":
      return isPlainObject(candidate.draft)
        ? (candidate as BookingAssistantServerMessage)
        : null;
    case "recommendations.updated":
      return Array.isArray(candidate.recommendations) &&
        candidate.recommendations.every(isBookingAssistantRecommendation)
        ? (candidate as BookingAssistantServerMessage)
        : null;
    case "checkout.requested":
      return candidate.draft === undefined || isPlainObject(candidate.draft)
        ? (candidate as BookingAssistantServerMessage)
        : null;
    case "status":
      return typeof candidate.status === "string" &&
        (candidate.detail === undefined || typeof candidate.detail === "string")
        ? (candidate as BookingAssistantServerMessage)
        : null;
    case "assistant.error":
      return typeof candidate.detail === "string"
        ? (candidate as BookingAssistantServerMessage)
        : null;
    default:
      return null;
  }
}

function isBookingAssistantRecommendation(
  value: unknown,
): value is BookingAssistantRecommendation {
  if (!isPlainObject(value)) {
    return false;
  }

  return (
    (value.label === "best_fit" ||
      value.label === "budget" ||
      value.label === "fastest") &&
    typeof value.cleaner_id === "number" &&
    typeof value.cleaner_first_name === "string" &&
    typeof value.cleaner_last_name === "string" &&
    (value.average_rating === null ||
      typeof value.average_rating === "number") &&
    (value.bio === null || typeof value.bio === "string") &&
    typeof value.service_date === "string" &&
    typeof value.start_hour === "number" &&
    typeof value.end_hour === "number" &&
    typeof value.duration_hours === "number" &&
    typeof value.total_amount_cents === "number" &&
    typeof value.hourly_rate_cents === "number" &&
    typeof value.currency === "string" &&
    typeof value.rationale === "string"
  );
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

function buildUserMessage(text: string): BookingAssistantChatMessage {
  return {
    id: createMessageId("user"),
    sender: "user",
    text,
  };
}

function buildAssistantMessage(text: string): BookingAssistantChatMessage {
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

function buildMergedDraft(
  currentDraft: BookingAssistantDraft,
  patch: BookingAssistantDraft,
): BookingAssistantDraft {
  const nextDraft = { ...currentDraft } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    if (value === null) {
      delete nextDraft[key];
      continue;
    }
    nextDraft[key] = value;
  }
  return nextDraft as BookingAssistantDraft;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function areDraftValuesEqual(left: unknown, right: unknown): boolean {
  if (Array.isArray(left) && Array.isArray(right)) {
    return (
      left.length === right.length &&
      left.every((item, index) => areDraftValuesEqual(item, right[index]))
    );
  }

  if (isPlainObject(left) && isPlainObject(right)) {
    const leftKeys = Object.keys(left);
    const rightKeys = Object.keys(right);
    return (
      leftKeys.length === rightKeys.length &&
      leftKeys.every((key) => areDraftValuesEqual(left[key], right[key]))
    );
  }

  return left === right;
}

function getChangedDraftPatch(
  currentDraft: BookingAssistantDraft,
  patch: BookingAssistantDraft,
): BookingAssistantDraft {
  const changes = {} as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) {
      continue;
    }
    const typedKey = key as keyof BookingAssistantDraft;
    const currentValue = currentDraft[typedKey];
    if (!areDraftValuesEqual(currentValue, value)) {
      changes[key] = value;
    }
  }
  return changes as BookingAssistantDraft;
}

export function useBookingAssistantLive(
  options?: UseBookingAssistantLiveOptions,
): UseBookingAssistantLiveResult {
  const [messages, setMessages] = useState<BookingAssistantChatMessage[]>([]);
  const [status, setStatus] = useState("connecting");
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isConnected, setIsConnected] = useState(false);
  const [isVoiceActive, setIsVoiceActive] = useState(false);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [socketGeneration, setSocketGeneration] = useState(0);
  const [recommendations, setRecommendations] = useState<
    BookingAssistantRecommendation[]
  >([]);
  const socketRef = useRef<WebSocket | null>(null);
  const recorderRef = useRef<AudioRecorderSession | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const scheduledPlaybackSourcesRef = useRef<Set<AudioBufferSourceNode>>(
    new Set(),
  );
  const reconnectTimeoutRef = useRef<number | null>(null);
  const keepaliveIntervalRef = useRef<number | null>(null);
  const shouldReconnectRef = useRef(true);
  const isActiveRef = useRef(true);
  const playbackQueueRef = useRef<Promise<void>>(Promise.resolve());
  const playbackGenerationRef = useRef(0);
  const nextStartTimeRef = useRef(0);
  const draftRef = useRef<BookingAssistantDraft>({
    ...(options?.initialDraft ?? {}),
  });
  const onDraftPatchRef = useRef(options?.onDraftPatch);
  const onCheckoutRequestedRef = useRef(options?.onCheckoutRequested);

  useEffect(() => {
    onDraftPatchRef.current = options?.onDraftPatch;
  }, [options?.onDraftPatch]);

  useEffect(() => {
    onCheckoutRequestedRef.current = options?.onCheckoutRequested;
  }, [options?.onCheckoutRequested]);

  useEffect(() => {
    draftRef.current = buildMergedDraft(
      draftRef.current,
      options?.initialDraft ?? {},
    );
  }, [options?.initialDraft]);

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
    (message: BookingAssistantClientMessage, options?: SendMessageOptions) => {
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

  const sendDraftPatch = useCallback(
    (patch: BookingAssistantDraft) => {
      const changedPatch = getChangedDraftPatch(draftRef.current, patch);
      if (Object.keys(changedPatch).length === 0) {
        return;
      }
      draftRef.current = buildMergedDraft(draftRef.current, changedPatch);
      sendMessage(
        {
          type: "draft.patch",
          draft: changedPatch,
        },
        { suppressError: true },
      );
    },
    [sendMessage],
  );

  const resetAssistantAudioPlayback = useCallback(() => {
    playbackGenerationRef.current += 1;
    playbackQueueRef.current = Promise.resolve();
    nextStartTimeRef.current = 0;
    setIsAssistantSpeaking(false);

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
      setIsAssistantSpeaking(true);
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
          if (scheduledPlaybackSourcesRef.current.size === 0) {
            setIsAssistantSpeaking(false);
          }
        };
        source.start(nextStartTime);
        nextStartTimeRef.current = nextStartTime + buffer.duration;
      });
    },
    [],
  );

  const stopVoice = useCallback(() => {
    const recorder = recorderRef.current;
    recorderRef.current = null;
    if (recorder) {
      recorder.stop();
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(
          JSON.stringify({
            type: "user.audio.end",
          } satisfies BookingAssistantClientMessage),
        );
      }
    }
    setIsVoiceActive(false);
  }, []);

  const startVoice = useCallback(async () => {
    if (!microphoneSupported) {
      setErrorMessage("Microphone is not supported in this browser.");
      return;
    }
    if (recorderRef.current) {
      return;
    }
    try {
      const session = await startPcm16Recorder((chunk) => {
        sendMessage(
          {
            type: "user.audio.chunk",
            data: chunk.data,
            mime_type: chunk.mimeType,
          },
          { suppressError: true },
        );
      });
      recorderRef.current = session;
      setIsVoiceActive(true);
    } catch (error: unknown) {
      const detail =
        error instanceof Error
          ? error.message
          : "Unable to access microphone input.";
      setErrorMessage(detail);
      setIsVoiceActive(false);
    }
  }, [microphoneSupported, sendMessage]);

  const stopConversation = useCallback(() => {
    stopVoice();
    resetAssistantAudioPlayback();
  }, [resetAssistantAudioPlayback, stopVoice]);

  const toggleVoice = useCallback(() => {
    if (isVoiceActive || isAssistantSpeaking) {
      stopConversation();
      return;
    }
    void startVoice();
  }, [isAssistantSpeaking, isVoiceActive, startVoice, stopConversation]);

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

  const sendSilentText = useCallback(
    (text: string) => {
      const cleanedText = text.trim();
      if (!cleanedText) {
        return;
      }
      sendMessage(
        { type: "user.text", text: cleanedText },
        { suppressError: true },
      );
    },
    [sendMessage],
  );

  const clearError = useCallback(() => {
    setErrorMessage(null);
  }, []);

  useEffect(() => {
    isActiveRef.current = true;
    if (socketGeneration > 0) {
      setStatus("connecting");
    }
    clearKeepaliveInterval();
    const socket = new WebSocket(
      buildWebSocketEndpoint(),
      buildWebSocketProtocols(),
    );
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
          JSON.stringify({
            type: "session.keepalive",
          } satisfies BookingAssistantClientMessage),
        );
      }, keepaliveIntervalMs);
      setIsConnected(true);
      setStatus("connected");
      setErrorMessage(null);
      const startMessage: BookingAssistantClientMessage = {
        type: "session.start",
      };
      if (Object.keys(draftRef.current).length > 0) {
        startMessage.draft = draftRef.current;
      }
      socket.send(JSON.stringify(startMessage));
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
        case "draft.patch":
          draftRef.current = buildMergedDraft(draftRef.current, message.draft);
          onDraftPatchRef.current?.(message.draft);
          break;
        case "recommendations.updated":
          setRecommendations(message.recommendations);
          break;
        case "checkout.requested": {
          const mergedDraft = buildMergedDraft(
            draftRef.current,
            message.draft ?? {},
          );
          draftRef.current = mergedDraft;
          if (message.draft) {
            onDraftPatchRef.current?.(message.draft);
          }
          void Promise.resolve(
            onCheckoutRequestedRef.current?.(mergedDraft),
          ).catch((error: unknown) => {
            setErrorMessage(
              error instanceof Error
                ? error.message
                : "Unable to start checkout.",
            );
          });
          break;
        }
        case "status":
          setStatus(message.status);
          break;
        case "assistant.error":
          setStatus("error");
          setErrorMessage(message.detail);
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
      stopConversation();
      scheduleReconnect();
      setErrorMessage("WebSocket error while communicating with Clara.");
    };

    const handleClose = () => {
      if (!isCurrentSocket()) {
        return;
      }
      clearKeepaliveInterval();
      stopConversation();
      setIsConnected(false);
      if (!shouldReconnectRef.current) {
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
      isActiveRef.current = false;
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
    stopConversation,
  ]);

  useEffect(
    () => () => {
      stopVoice();
    },
    [stopVoice],
  );

  return {
    messages,
    status,
    errorMessage,
    isConnected,
    isVoiceActive,
    microphoneSupported,
    recommendations,
    sendText,
    sendSilentText,
    sendDraftPatch,
    toggleVoice,
    clearError,
    isAssistantSpeaking,
  };
}
