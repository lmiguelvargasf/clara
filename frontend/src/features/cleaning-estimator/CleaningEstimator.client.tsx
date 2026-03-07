"use client";

import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { ErrorMessage } from "@/components/ui";
import {
  type CleaningEstimateDebugInfo,
  CleaningEstimateRequestError,
  type CleaningEstimateResponse,
  restEstimateCleaning,
} from "@/lib/restClient";

const IMAGE_ACCEPT_ATTRIBUTE =
  ".jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif";

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return "Failed to analyze the image. Check that the backend is running and GEMINI_API_KEY is configured.";
}

function formatStatusCode(value: number | null): string {
  return value === null ? "Unavailable" : String(value);
}

export default function CleaningEstimator() {
  const inputId = useId();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [estimate, setEstimate] = useState<CleaningEstimateResponse | null>(
    null,
  );
  const [debugInfo, setDebugInfo] = useState<CleaningEstimateDebugInfo | null>(
    null,
  );

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }

    const objectUrl = URL.createObjectURL(selectedFile);
    setPreviewUrl(objectUrl);
    setPreviewFailed(false);

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [selectedFile]);

  const handleFileSelection = (file: File | null) => {
    setSelectedFile(file);
    setEstimate(null);
    setDebugInfo(null);
    setErrorMessage(null);
    setPreviewFailed(false);
  };

  const handleAnalyze = async () => {
    if (!selectedFile) {
      setErrorMessage("Choose a room photo before analyzing.");
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    setDebugInfo(null);

    try {
      const result = await restEstimateCleaning({ image: selectedFile });
      setEstimate(result.estimate);
      setDebugInfo(result.debug);
    } catch (error: unknown) {
      if (error instanceof CleaningEstimateRequestError) {
        setDebugInfo({
          backendStatusCode: error.backendStatusCode,
          geminiStatusCode: error.geminiStatusCode,
        });
      }
      setErrorMessage(buildErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[radial-gradient(circle_at_top,_rgba(20,184,166,0.12),_transparent_35%),linear-gradient(180deg,_#f8fafc_0%,_#ecfeff_100%)] px-6 py-10 text-slate-950">
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-8">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-2xl space-y-3">
            <p className="text-xs font-semibold uppercase tracking-[0.28em] text-teal-700">
              CLA-34 Test Module
            </p>
            <h1 className="text-4xl font-semibold tracking-tight text-slate-950">
              Photo analyzer and cleaning estimator
            </h1>
            <p className="max-w-xl text-sm leading-6 text-slate-600">
              Upload a room photo, send it to the backend Gemini estimator, and
              inspect the raw JSON response before this logic is folded into the
              booking flow.
            </p>
          </div>
          <Link
            href="/home"
            className="inline-flex w-fit rounded-full border border-slate-300 bg-white/70 px-4 py-2 text-sm font-medium text-slate-700 backdrop-blur transition hover:border-slate-400 hover:bg-white"
          >
            Back to onboarding
          </Link>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.05fr)_minmax(0,0.95fr)]">
          <section className="rounded-[28px] border border-slate-200 bg-white/85 p-6 shadow-[0_24px_80px_-42px_rgba(15,23,42,0.45)] backdrop-blur">
            <div className="space-y-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Upload room image
                </h2>
                <p className="mt-2 text-sm text-slate-600">
                  Accepted formats: JPG, PNG, HEIC, and HEIF. iPhone photos are
                  supported.
                </p>
              </div>

              <label
                htmlFor={inputId}
                onDragOver={(event) => {
                  event.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  setDragActive(false);
                  handleFileSelection(event.dataTransfer.files[0] ?? null);
                }}
                className={`flex min-h-72 cursor-pointer flex-col items-center justify-center rounded-[24px] border border-dashed px-6 py-8 text-center transition ${
                  dragActive
                    ? "border-teal-500 bg-teal-50"
                    : "border-slate-300 bg-slate-50/80 hover:border-slate-400 hover:bg-slate-50"
                }`}
              >
                <input
                  id={inputId}
                  type="file"
                  accept={IMAGE_ACCEPT_ATTRIBUTE}
                  className="sr-only"
                  onChange={(event) => {
                    handleFileSelection(event.target.files?.[0] ?? null);
                  }}
                />
                <div className="space-y-3">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-slate-900 text-xl text-white">
                    AI
                  </div>
                  <div>
                    <p className="text-base font-semibold text-slate-900">
                      Drop a room photo here
                    </p>
                    <p className="mt-1 text-sm text-slate-500">
                      or click to browse your local files
                    </p>
                  </div>
                </div>
              </label>

              {selectedFile ? (
                <div className="rounded-[24px] border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="space-y-1">
                      <p className="text-sm font-semibold text-slate-900">
                        {selectedFile.name}
                      </p>
                      <p className="text-xs uppercase tracking-[0.2em] text-slate-500">
                        {selectedFile.type || "unknown type"} •{" "}
                        {formatFileSize(selectedFile.size)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        handleFileSelection(null);
                      }}
                      className="rounded-full border border-slate-300 px-3 py-1 text-xs font-medium text-slate-600 transition hover:border-slate-400 hover:text-slate-900"
                    >
                      Clear
                    </button>
                  </div>

                  <div className="mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white">
                    {previewUrl && !previewFailed ? (
                      // biome-ignore lint/performance/noImgElement: local object URL preview is required for quick manual verification
                      <img
                        src={previewUrl}
                        alt="Selected room preview"
                        className="h-56 w-full object-cover"
                        onError={() => {
                          setPreviewFailed(true);
                        }}
                      />
                    ) : (
                      <div className="flex h-56 items-center justify-center px-6 text-center text-sm text-slate-500">
                        Preview is unavailable in this browser for the selected
                        file, but the upload can still be analyzed.
                      </div>
                    )}
                  </div>
                </div>
              ) : null}

              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={handleAnalyze}
                  className="inline-flex items-center justify-center rounded-full bg-slate-950 px-5 py-3 text-sm font-semibold text-white transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:bg-slate-400"
                >
                  {isSubmitting ? "Analyzing room..." : "Analyze room"}
                </button>
                <p className="text-sm text-slate-500">
                  Vision responses can take a few seconds.
                </p>
              </div>

              {errorMessage ? <ErrorMessage message={errorMessage} /> : null}
            </div>
          </section>

          <section className="rounded-[28px] border border-slate-200 bg-slate-950 p-6 text-slate-50 shadow-[0_24px_80px_-42px_rgba(15,23,42,0.55)]">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-300">
                  Response
                </p>
                <h2 className="mt-2 text-xl font-semibold text-white">
                  Structured estimator output
                </h2>
              </div>
              {estimate ? (
                <span className="rounded-full border border-white/15 bg-white/8 px-3 py-1 text-xs uppercase tracking-[0.2em] text-teal-200">
                  JSON ready
                </span>
              ) : null}
            </div>

            <div className="mt-5 rounded-[24px] border border-white/10 bg-black/20 p-4">
              {debugInfo ? (
                <div className="mb-4 grid gap-3 rounded-2xl border border-white/10 bg-white/5 p-3 sm:grid-cols-2">
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.2em] text-slate-400">
                      Backend status
                    </p>
                    <p className="mt-1 text-lg font-semibold text-white">
                      {debugInfo.backendStatusCode}
                    </p>
                  </div>
                  <div>
                    <p className="text-[11px] uppercase tracking-[0.2em] text-slate-400">
                      Gemini status
                    </p>
                    <p className="mt-1 text-lg font-semibold text-white">
                      {formatStatusCode(debugInfo.geminiStatusCode)}
                    </p>
                  </div>
                </div>
              ) : null}
              {estimate ? (
                <pre className="overflow-x-auto text-sm leading-6 text-teal-100">
                  <code>{JSON.stringify(estimate, null, 2)}</code>
                </pre>
              ) : (
                <div className="space-y-3 text-sm leading-6 text-slate-300">
                  <p>
                    The response panel will show the raw backend JSON after the
                    image is analyzed.
                  </p>
                  <p>
                    Expect rubric fields for room size, dirt severity, clutter
                    multiplier, obstacles, calculated time, and special
                    equipment.
                  </p>
                </div>
              )}
            </div>
          </section>
        </div>
      </main>
    </div>
  );
}
