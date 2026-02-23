export type AudioChunk = {
  data: string;
  mimeType: string;
};

export type AudioChunkCallback = (chunk: AudioChunk) => void;

export type AudioRecorderSession = {
  stop: () => void;
};

const PCM_MIME_TYPE = "audio/pcm;rate=16000";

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
    "AudioContext" in window
  );
}

export async function startPcm16Recorder(
  onChunk: AudioChunkCallback,
): Promise<AudioRecorderSession> {
  if (!isMicrophoneStreamingSupported()) {
    throw new Error("Microphone streaming is not supported in this browser.");
  }

  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const audioContext = new AudioContext({ sampleRate: 16000 });
  const source = audioContext.createMediaStreamSource(stream);
  const processor = audioContext.createScriptProcessor(4096, 1, 1);

  processor.onaudioprocess = (event) => {
    const channelData = event.inputBuffer.getChannelData(0);
    const pcmBytes = float32ToPcm16Bytes(channelData);
    onChunk({
      data: bytesToBase64(pcmBytes),
      mimeType: PCM_MIME_TYPE,
    });
  };

  source.connect(processor);
  processor.connect(audioContext.destination);

  const stop = () => {
    processor.disconnect();
    source.disconnect();
    stream.getTracks().forEach((track) => {
      track.stop();
    });
    void audioContext.close();
  };

  return { stop };
}
