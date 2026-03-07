"use client";

import type { RefObject } from "react";
import { useEffect, useRef, useState } from "react";

import { ErrorMessage } from "./ErrorMessage";

type CameraCaptureDialogProps = {
  description: string;
  isBusy?: boolean;
  isOpen: boolean;
  onCancel: () => void;
  onCapture: (file: File) => Promise<void> | void;
  title: string;
};

type CameraTrack = {
  stop: () => void;
};

type TrackableStream = {
  getTracks: () => CameraTrack[];
};

function hasTracks(value: unknown): value is TrackableStream {
  return (
    typeof value === "object" &&
    value !== null &&
    "getTracks" in value &&
    typeof (value as { getTracks?: unknown }).getTracks === "function"
  );
}

function stopCameraStream(videoElementRef: RefObject<HTMLVideoElement | null>) {
  const videoElement = videoElementRef.current;
  if (!videoElement) {
    return;
  }

  const stream = videoElement.srcObject;
  if (!hasTracks(stream)) {
    videoElement.srcObject = null;
    return;
  }

  for (const track of stream.getTracks()) {
    track.stop();
  }
  videoElement.srcObject = null;
}

function getCameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Camera access is blocked. Check browser permissions and try again.";
    }
    if (
      error.name === "NotFoundError" ||
      error.name === "DevicesNotFoundError"
    ) {
      return "No camera was found on this device.";
    }
  }

  return "Clara couldn't open the camera. Use Upload photo instead.";
}

export function CameraCaptureDialog({
  description,
  isBusy = false,
  isOpen,
  onCancel,
  onCapture,
  title,
}: CameraCaptureDialogProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isStartingCamera, setIsStartingCamera] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      stopCameraStream(videoRef);
      setCameraError(null);
      setIsStartingCamera(false);
      return;
    }

    if (
      typeof navigator === "undefined" ||
      typeof navigator.mediaDevices?.getUserMedia !== "function"
    ) {
      setCameraError(
        "Camera access is not available here. Use Upload photo instead.",
      );
      return;
    }

    let active = true;
    setCameraError(null);
    setIsStartingCamera(true);

    navigator.mediaDevices
      .getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          height: { ideal: 1280 },
          width: { ideal: 720 },
        },
      })
      .then((stream) => {
        if (!active) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        const videoElement = videoRef.current;
        if (!videoElement) {
          for (const track of stream.getTracks()) {
            track.stop();
          }
          return;
        }

        videoElement.srcObject = stream;
        void videoElement.play().catch(() => {
          if (!active) {
            return;
          }
          setCameraError("Clara couldn't start the camera preview.");
        });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setCameraError(getCameraErrorMessage(error));
      })
      .finally(() => {
        if (!active) {
          return;
        }
        setIsStartingCamera(false);
      });

    return () => {
      active = false;
      stopCameraStream(videoRef);
    };
  }, [isOpen]);

  const handleCapture = async () => {
    const videoElement = videoRef.current;
    if (!videoElement) {
      setCameraError("Camera preview is not ready yet.");
      return;
    }

    const frameWidth = videoElement.videoWidth;
    const frameHeight = videoElement.videoHeight;
    if (!frameWidth || !frameHeight) {
      setCameraError("Wait for the camera preview before taking the photo.");
      return;
    }

    const canvas = document.createElement("canvas");
    canvas.width = frameWidth;
    canvas.height = frameHeight;
    const context = canvas.getContext("2d");
    if (!context) {
      setCameraError("Clara couldn't prepare the photo preview.");
      return;
    }

    context.drawImage(videoElement, 0, 0, frameWidth, frameHeight);

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(resolve, "image/jpeg", 0.92);
    });
    if (!blob) {
      setCameraError("Clara couldn't capture the photo. Try again.");
      return;
    }

    const file = new File([blob], `profile-photo-${Date.now()}.jpg`, {
      type: blob.type || "image/jpeg",
    });
    stopCameraStream(videoRef);
    await onCapture(file);
  };

  if (!isOpen) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 px-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="camera-capture-dialog-title"
      aria-describedby="camera-capture-dialog-description"
    >
      <div className="w-full max-w-2xl rounded-[32px] border border-white/80 bg-[rgba(255,252,247,0.98)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.18)] sm:p-8">
        <div className="space-y-3">
          <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
            Camera
          </p>
          <h2
            id="camera-capture-dialog-title"
            className="text-3xl font-semibold tracking-tight text-slate-950"
          >
            {title}
          </h2>
          <p
            id="camera-capture-dialog-description"
            className="max-w-2xl text-sm leading-6 text-slate-600"
          >
            {description}
          </p>
        </div>

        <div className="mt-6 overflow-hidden rounded-[28px] border border-stone-200 bg-slate-950 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)]">
          {cameraError ? (
            <div className="p-6">
              <ErrorMessage message={cameraError} />
            </div>
          ) : (
            <div className="relative aspect-[3/4] bg-[radial-gradient(circle_at_top,_rgba(255,255,255,0.16),_transparent_45%)] sm:aspect-[4/3]">
              <video
                ref={videoRef}
                autoPlay={true}
                muted={true}
                playsInline={true}
                className="h-full w-full object-cover"
              />
              {isStartingCamera ? (
                <div className="absolute inset-0 flex items-center justify-center bg-slate-950/60">
                  <p className="text-sm font-medium text-white">
                    Opening camera...
                  </p>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={isBusy}
            className="inline-flex items-center justify-center rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleCapture}
            disabled={isBusy || isStartingCamera || cameraError !== null}
            className="inline-flex items-center justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.22)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isBusy ? "Saving..." : "Capture photo"}
          </button>
        </div>
      </div>
    </div>
  );
}
