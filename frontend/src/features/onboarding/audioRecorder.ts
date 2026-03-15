export type AudioChunk = {
  data: string;
  mimeType: string;
};

export type AudioChunkCallback = (chunk: AudioChunk) => void;

export type AudioRecorderSession = {
  stop: () => void;
};

const PCM_MIME_TYPE = "audio/pcm;rate=16000";
const PCM16_WORKLET_PROCESSOR_NAME = "pcm16-capture-processor";
const PCM16_WORKLET_MODULE_SOURCE = `
class Pcm16CaptureProcessor extends AudioWorkletProcessor {
  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) {
      return true;
    }
    const channel = input[0];
    if (channel && channel.length > 0) {
      this.port.postMessage(channel);
    }
    return true;
  }
}
registerProcessor("${PCM16_WORKLET_PROCESSOR_NAME}", Pcm16CaptureProcessor);
`;

function float32ToPcm16Bytes(samples: Float32Array): Uint8Array {
  const output = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const sample = Math.max(-1, Math.min(1, samples[i] ?? 0));
    output[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return new Uint8Array(output.buffer);
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function isMicrophoneStreamingSupported(): boolean {
  if (typeof window === "undefined") {
    return false;
  }
  return (
    "mediaDevices" in navigator &&
    typeof navigator.mediaDevices.getUserMedia === "function" &&
    "AudioContext" in window &&
    "AudioWorkletNode" in window
  );
}

export async function startPcm16Recorder(
  onChunk: AudioChunkCallback,
): Promise<AudioRecorderSession> {
  if (!isMicrophoneStreamingSupported()) {
    throw new Error("Microphone streaming is not supported in this browser.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  setMicPermissionGranted();
  const audioContext = new AudioContext({ sampleRate: 16000 });
  const source = audioContext.createMediaStreamSource(stream);
  let stopped = false;
  let moduleUrl = "";
  let workletNode: AudioWorkletNode | null = null;

  try {
    moduleUrl = URL.createObjectURL(
      new Blob([PCM16_WORKLET_MODULE_SOURCE], {
        type: "application/javascript",
      }),
    );
    await audioContext.audioWorklet.addModule(moduleUrl);
    workletNode = new AudioWorkletNode(
      audioContext,
      PCM16_WORKLET_PROCESSOR_NAME,
      {
        numberOfInputs: 1,
        numberOfOutputs: 0,
        channelCount: 1,
      },
    );

    workletNode.port.onmessage = (event: MessageEvent<Float32Array>) => {
      const channelData = event.data;
      if (!(channelData instanceof Float32Array) || channelData.length === 0) {
        return;
      }
      const pcmBytes = float32ToPcm16Bytes(channelData);
      onChunk({
        data: bytesToBase64(pcmBytes),
        mimeType: PCM_MIME_TYPE,
      });
    };

    source.connect(workletNode);
  } catch (error) {
    source.disconnect();
    stream.getTracks().forEach((track) => {
      track.stop();
    });
    if (moduleUrl) {
      URL.revokeObjectURL(moduleUrl);
    }
    void audioContext.close();
    throw error;
  }

  const stop = () => {
    if (stopped) {
      return;
    }
    stopped = true;

    if (workletNode) {
      workletNode.port.onmessage = null;
      workletNode.disconnect();
    }
    source.disconnect();
    stream.getTracks().forEach((track) => {
      track.stop();
    });
    if (moduleUrl) {
      URL.revokeObjectURL(moduleUrl);
    }
    void audioContext.close();
  };

  return { stop };
}

const MIC_GRANTED_KEY = "clara:mic-granted";

function setMicPermissionGranted(): void {
  try {
    localStorage.setItem(MIC_GRANTED_KEY, "1");
  } catch {
    /* private-browsing or quota exceeded */
  }
}

export function wasMicPermissionGranted(): boolean {
  try {
    return localStorage.getItem(MIC_GRANTED_KEY) === "1";
  } catch {
    return false;
  }
}

export async function warmMicPermission(): Promise<void> {
  if (!wasMicPermissionGranted() || !isMicrophoneStreamingSupported()) return;
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    stream.getTracks().forEach((track) => {
      track.stop();
    });
  } catch {
    /* user denied or hardware unavailable — no action needed */
  }
}
