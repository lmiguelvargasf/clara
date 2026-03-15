"use client";

import { AnimatePresence, motion } from "motion/react";
import { useEffect, useId, useRef, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import type {
  BookingAssistantChatMessage,
  BookingAssistantPhotoState,
  BookingAssistantRecommendation,
  BookingAssistantSavedAddressOption,
  BookingRecommendationLabel,
} from "@/features/bookings/bookingAssistantTypes";
import VoiceOrb from "@/features/onboarding/VoiceOrb";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import { fadeUp, scaleIn, staggerContainer } from "@/lib/motionVariants";

type BookingAssistantRailProps = {
  messages: BookingAssistantChatMessage[];
  status: string;
  errorMessage: string | null;
  isConnected: boolean;
  isVoiceActive: boolean;
  isAssistantSpeaking: boolean;
  microphoneSupported: boolean;
  savedAddresses: BookingAssistantSavedAddressOption[];
  selectedSavedAddressId: number | null;
  hasServiceAddress: boolean;
  serviceAddressConfirmed: boolean;
  usingManualAddress: boolean;
  photoFiles: File[];
  photoState: BookingAssistantPhotoState;
  estimatedTimeMinutes: number | null;
  estimatedTimeConfirmed: boolean;
  recommendations: BookingAssistantRecommendation[];
  selectedRecommendationLabel: BookingRecommendationLabel | null;
  onSendText: (text: string) => void;
  onToggleVoice: () => void;
  onSelectSavedAddress: (assignmentId: number) => void;
  onPhotoSelected: (files: File[]) => void;
  onRecommendationSelected: (
    recommendation: BookingAssistantRecommendation,
  ) => void;
  onClearError: () => void;
};

const imageAcceptAttribute =
  ".jpg,.jpeg,.png,.heic,.heif,image/jpeg,image/png,image/heic,image/heif";

function buildRecommendationTitle(label: BookingRecommendationLabel): string {
  switch (label) {
    case "best_fit":
      return "Best fit";
    case "budget":
      return "Budget";
    case "fastest":
      return "Fastest";
  }
}

function formatRating(value: number | null): string {
  if (value === null) {
    return "New cleaner";
  }
  return `${value.toFixed(1)} rating`;
}

export default function BookingAssistantRail({
  messages,
  status,
  errorMessage,
  isConnected,
  isVoiceActive,
  isAssistantSpeaking,
  microphoneSupported,
  savedAddresses,
  selectedSavedAddressId,
  hasServiceAddress,
  serviceAddressConfirmed,
  usingManualAddress,
  photoFiles,
  photoState,
  estimatedTimeMinutes,
  estimatedTimeConfirmed,
  recommendations,
  selectedRecommendationLabel,
  onSendText,
  onToggleVoice,
  onSelectSavedAddress,
  onPhotoSelected,
  onRecommendationSelected,
  onClearError,
}: BookingAssistantRailProps) {
  const [inputValue, setInputValue] = useState("");
  const [previewUrls, setPreviewUrls] = useState<
    ReadonlyArray<{ name: string; url: string }>
  >([]);
  const inputId = useId();
  const listBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (messages.length === 0) {
      return;
    }
    listBottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  useEffect(() => {
    if (photoFiles.length === 0) {
      setPreviewUrls([]);
      return;
    }

    const nextPreviewUrls = photoFiles.map((file) => ({
      name: file.name,
      url: URL.createObjectURL(file),
    }));
    setPreviewUrls(nextPreviewUrls);

    return () => {
      nextPreviewUrls.forEach((preview) => {
        URL.revokeObjectURL(preview.url);
      });
    };
  }, [photoFiles]);

  const handleSend = () => {
    const cleaned = inputValue.trim();
    if (!cleaned) {
      return;
    }
    onSendText(cleaned);
    setInputValue("");
  };

  const isConversationActive = isVoiceActive || isAssistantSpeaking;
  const conversationLabel = isVoiceActive
    ? "Listening"
    : isAssistantSpeaking
      ? "Clara speaking"
      : "Conversation off";
  const conversationHint = isVoiceActive
    ? "Tap the orb to stop the mic."
    : isAssistantSpeaking
      ? "Tap the orb to mute Clara's reply."
      : microphoneSupported
        ? "Tap the mic to start voice mode."
        : "Microphone is unavailable in this browser, so typed mode is active.";
  const voiceOrbActiveLabel = isVoiceActive
    ? "Stop booking assistant microphone"
    : "Stop Clara voice reply";
  const displayedEstimatedTimeMinutes =
    estimatedTimeMinutes ??
    photoState.estimate?.estimation.estimated_time_minutes;

  return (
    <section
      className={`rounded-2xl border bg-surface/95 p-6 shadow-[0_22px_60px_rgba(0,0,0,0.08)] backdrop-blur-xl dark:shadow-[0_22px_60px_rgba(0,0,0,0.28)] ${isConnected ? "animate-[glow-border_4s_ease-in-out_infinite]" : "border-border"}`}
    >
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal dark:text-teal-bright">
              Booking assistant
            </p>
            {isConnected ? (
              <span className="relative flex h-2 w-2">
                <span className="absolute inset-0 animate-ping rounded-full bg-teal opacity-50 dark:bg-teal-bright" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-teal dark:bg-teal-bright" />
              </span>
            ) : null}
          </div>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight text-foreground">
            Clara can help narrow the booking.
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted">
            Ask for a cleaner match, upload one or several room photos for a
            private estimate, or confirm a recommendation to reuse the same
            checkout flow.
          </p>
        </div>
        <span
          className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] ${
            isConnected
              ? "border-teal/30 bg-teal/10 text-teal dark:text-teal-bright"
              : "border-border bg-surface text-muted"
          }`}
        >
          {status}
        </span>
      </div>

      <div className="mt-6 rounded-[24px] border border-border bg-surface">
        <div className="border-b border-border px-4 py-4">
          <div className="rounded-[22px] border border-teal/30 bg-linear-to-b from-teal-light/10 via-surface to-surface p-4 shadow-[0_16px_32px_rgba(0,0,0,0.08)] dark:shadow-[0_16px_32px_rgba(0,0,0,0.22)]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal dark:text-teal-bright">
                  Add a room photo for Clara
                </p>
                <p className="mt-2 text-sm leading-6 text-muted">
                  Upload one or several private room photos here so Clara can
                  analyze the space, explain what service it seems to need, and
                  estimate the booking time before checkout.
                </p>
              </div>
              {photoFiles.length > 0 ? (
                <button
                  type="button"
                  onClick={() => onPhotoSelected([])}
                  className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-muted transition hover:bg-surface-alt hover:text-foreground"
                >
                  Clear
                </button>
              ) : null}
            </div>

            <label
              htmlFor={inputId}
              className="mt-4 flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-[20px] border border-dashed border-teal/40 bg-surface/80 px-4 py-6 text-center transition hover:border-teal/60 hover:bg-surface"
            >
              <input
                id={inputId}
                type="file"
                accept={imageAcceptAttribute}
                multiple
                className="sr-only"
                onChange={(event) =>
                  onPhotoSelected(Array.from(event.target.files ?? []))
                }
              />
              {previewUrls.length > 0 ? (
                <div className="grid w-full gap-3 sm:grid-cols-2">
                  {previewUrls.map((preview) => (
                    <div
                      key={`${preview.name}-${preview.url}`}
                      className="overflow-hidden rounded-[18px] border border-border bg-surface-alt/80"
                    >
                      {/* biome-ignore lint/performance/noImgElement: object URL previews require a standard img tag */}
                      <img
                        src={preview.url}
                        alt={`${preview.name} preview`}
                        className="h-36 w-full object-cover"
                        onError={(event) => {
                          event.currentTarget.classList.add("hidden");
                        }}
                      />
                      <p className="px-3 py-2 text-sm font-medium text-foreground">
                        {preview.name}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <>
                  <p className="text-base font-semibold text-foreground">
                    {photoFiles.length > 0
                      ? `${photoFiles.length} photos selected`
                      : "Upload room photos"}
                  </p>
                  <p className="mt-2 text-sm text-muted">
                    JPG, PNG, HEIC, and HEIF are supported.
                  </p>
                </>
              )}
            </label>

            {photoState.errorMessage ? (
              <div className="mt-4">
                <ErrorMessage message={photoState.errorMessage} />
              </div>
            ) : null}

            {photoState.isAnalyzing ? (
              <p className="mt-4 text-sm text-muted">
                Analyzing {Math.max(photoFiles.length, 1)} room{" "}
                {Math.max(photoFiles.length, 1) === 1 ? "photo" : "photos"}...
              </p>
            ) : null}

            <AnimatePresence>
              {photoState.estimate ? (
                <motion.div
                  className="mt-4 space-y-3"
                  variants={scaleIn}
                  initial="hidden"
                  animate="visible"
                  exit="hidden"
                  transition={{ type: "spring", stiffness: 300, damping: 25 }}
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-[18px] border border-border bg-surface-alt/80 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                        Estimated time
                      </p>
                      <p className="mt-2 text-lg font-semibold text-foreground">
                        {displayedEstimatedTimeMinutes} minutes
                      </p>
                      <p className="mt-2 text-sm text-muted">
                        {photoState.estimate.analyses.length} cleaning{" "}
                        {photoState.estimate.analyses.length === 1
                          ? "area"
                          : "areas"}{" "}
                        analyzed
                      </p>
                      <p className="mt-2 text-sm text-muted">
                        {estimatedTimeConfirmed
                          ? "Confirmed for booking."
                          : "Clara will ask whether this duration looks right or should be adjusted."}
                      </p>
                    </div>
                    <div className="rounded-[18px] border border-border bg-surface-alt/80 p-4">
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                        Equipment
                      </p>
                      <p className="mt-2 text-sm leading-6 text-foreground">
                        {photoState.estimate.estimation.special_equipment_needed
                          .length > 0
                          ? photoState.estimate.estimation.special_equipment_needed.join(
                              ", ",
                            )
                          : "No special equipment suggested."}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 sm:grid-cols-2">
                    {photoState.estimate.analyses.map((analysis, index) => (
                      <div
                        key={[
                          analysis.room_type,
                          analysis.room_size,
                          analysis.dirt_severity,
                          analysis.clutter_multiplier,
                          analysis.identified_obstacles.join("-"),
                        ].join("|")}
                        className="rounded-[18px] border border-border bg-surface-alt/80 p-4"
                      >
                        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
                          Area {index + 1}
                        </p>
                        <p className="mt-2 text-sm font-semibold text-foreground">
                          {analysis.room_size} {analysis.room_type}
                        </p>
                        <p className="mt-2 text-sm text-muted">
                          Dirt severity {analysis.dirt_severity}/3 · Clutter{" "}
                          {analysis.clutter_multiplier.toFixed(1)}x
                        </p>
                        <p className="mt-2 text-sm leading-6 text-muted">
                          {analysis.identified_obstacles.length > 0
                            ? analysis.identified_obstacles.join(", ")
                            : "No visible obstacles called out."}
                        </p>
                      </div>
                    ))}
                  </div>
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        </div>

        <div className="max-h-80 overflow-y-auto px-4 py-4">
          {messages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-border bg-surface-alt/80 p-4 text-sm leading-6 text-muted">
              Start with a typed or voice prompt like “I need the fastest
              cleaner for a deep kitchen clean under $180.”
            </div>
          ) : (
            <motion.div
              className="space-y-3"
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
            >
              {messages.map((message) => {
                const isAssistant = message.sender === "assistant";
                return (
                  <motion.article
                    key={message.id}
                    variants={fadeUp}
                    transition={{ duration: 0.25, ease: "easeOut" }}
                    className={`flex ${isAssistant ? "justify-start" : "justify-end"}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-4 py-3 text-sm leading-6 ${
                        isAssistant
                          ? "rounded-tl-md border border-border bg-surface-alt text-foreground"
                          : "rounded-tr-md bg-linear-to-r from-teal-light to-teal-bright text-white shadow-[0_10px_28px_var(--teal-glow)]"
                      }`}
                    >
                      {message.text}
                    </div>
                  </motion.article>
                );
              })}
              {status === "thinking" ? (
                <div className="flex justify-start">
                  <div className="flex items-center gap-1.5 rounded-2xl rounded-tl-md border border-border bg-surface-alt px-5 py-3">
                    {[0, 1, 2].map((i) => (
                      <span
                        key={i}
                        className="inline-block h-2 w-2 rounded-full bg-teal dark:bg-teal-bright"
                        style={{
                          animation: `pulse-dot 1.2s ease-in-out ${i * 0.15}s infinite`,
                        }}
                      />
                    ))}
                  </div>
                </div>
              ) : null}
            </motion.div>
          )}
          <div ref={listBottomRef} />
        </div>

        <div className="border-t border-border px-4 py-4">
          <div className="flex items-end gap-3">
            <label className="sr-only" htmlFor={`${inputId}-message`}>
              Booking assistant message
            </label>
            <textarea
              id={`${inputId}-message`}
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey) {
                  event.preventDefault();
                  handleSend();
                }
              }}
              placeholder="Tell Clara what matters for this booking..."
              rows={2}
              className="min-h-20 flex-1 resize-none rounded-2xl border border-border bg-surface-alt/80 px-4 py-3 text-sm text-foreground placeholder:text-muted-foreground outline-none transition focus:border-teal/40 focus:bg-surface focus:shadow-[0_0_0_2px_var(--teal-glow)]"
            />
            <div className="flex shrink-0 flex-col items-center gap-2">
              <VoiceOrb
                isActive={isConversationActive}
                onClick={onToggleVoice}
                size="sm"
                activeLabel={voiceOrbActiveLabel}
                inactiveLabel="Start booking assistant voice mode"
              />
              <button
                type="button"
                onClick={handleSend}
                disabled={!inputValue.trim()}
                className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-linear-to-r from-teal-light to-teal-bright text-white shadow-[0_8px_18px_var(--teal-glow)] transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 disabled:shadow-none"
                aria-label="Send booking assistant message"
              >
                <svg
                  aria-hidden="true"
                  viewBox="0 0 20 20"
                  fill="currentColor"
                  className="h-4 w-4"
                >
                  <path d="M10.894 2.553a1 1 0 00-1.788 0l-7 14a1 1 0 001.169 1.409l5-1.429A1 1 0 009 15.571V11a1 1 0 112 0v4.571a1 1 0 00.725.962l5 1.428a1 1 0 001.17-1.408l-7-14z" />
                </svg>
              </button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
            <span
              className={`rounded-full border px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] ${
                isVoiceActive
                  ? "border-rose-400/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                  : isAssistantSpeaking
                    ? "border-amber-400/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                    : "border-border bg-surface text-muted"
              }`}
            >
              {conversationLabel}
            </span>
            <p className="text-xs text-muted">{conversationHint}</p>
          </div>
        </div>
      </div>

      <div className="mt-6 rounded-[24px] border border-border bg-surface p-4">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-muted">
              Service address
            </p>
            <p className="mt-2 text-sm leading-6 text-muted">
              Clara can switch between your saved addresses here and should
              confirm the final address before checkout starts.
            </p>
          </div>
          <span
            className={`rounded-full border px-3 py-1 text-xs font-semibold uppercase tracking-[0.18em] ${
              serviceAddressConfirmed
                ? "border-teal/30 bg-teal/10 text-teal dark:text-teal-bright"
                : "border-amber-400/30 bg-amber-500/10 text-amber-800 dark:text-amber-300"
            }`}
          >
            {serviceAddressConfirmed ? "Confirmed" : "Needs confirmation"}
          </span>
        </div>

        {savedAddresses.length > 0 ? (
          <div className="mt-4 space-y-3">
            {savedAddresses.map((address) => {
              const isSelected =
                address.assignment_id === selectedSavedAddressId;
              return (
                <button
                  key={address.assignment_id}
                  type="button"
                  onClick={() => onSelectSavedAddress(address.assignment_id)}
                  className={`w-full rounded-[20px] border p-4 text-left transition ${
                    isSelected
                      ? "border-teal/50 bg-linear-to-b from-teal-light/10 via-surface to-surface shadow-[0_18px_40px_var(--teal-glow)]"
                      : "border-border bg-surface-alt/70 hover:border-teal/30 hover:bg-surface"
                  }`}
                  aria-pressed={isSelected}
                  aria-label={`Use ${address.label} address`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="rounded-full border border-border bg-surface px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-foreground">
                      {address.label}
                    </span>
                    {address.is_default ? (
                      <span className="rounded-full border border-amber-400/30 bg-amber-500/10 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.16em] text-amber-800 dark:text-amber-300">
                        Default
                      </span>
                    ) : null}
                  </div>
                  <p className="mt-3 whitespace-pre-line text-sm leading-6 text-foreground">
                    {address.summary}
                  </p>
                  {address.address_instructions ? (
                    <p className="mt-2 text-sm leading-6 text-muted">
                      {address.address_instructions}
                    </p>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="mt-4 rounded-[20px] border border-dashed border-border bg-surface-alt/80 p-4 text-sm leading-6 text-muted">
            No saved addresses are available yet. Use the manual form if you
            need to enter a new service address.
          </div>
        )}

        {usingManualAddress ? (
          <p className="mt-4 text-sm leading-6 text-muted">
            A new address from the manual form is currently selected. Clara can
            still switch back to one of your saved addresses here.
          </p>
        ) : null}

        <p
          className={`mt-4 text-sm leading-6 ${
            !hasServiceAddress
              ? "text-muted"
              : serviceAddressConfirmed
                ? "text-teal dark:text-teal-bright"
                : "text-amber-800 dark:text-amber-300"
          }`}
        >
          {!hasServiceAddress
            ? "Choose a saved address here or use the manual form to enter one."
            : serviceAddressConfirmed
              ? "Clara has a confirmed service address for checkout."
              : "Clara still needs you to confirm this is the correct address before checkout."}
        </p>
      </div>

      <div className="mt-6">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal dark:text-teal-bright">
              Recommended matches
            </p>
            <p className="mt-2 text-sm leading-6 text-muted">
              Clara ranks up to three options across fit, budget, and speed.
            </p>
          </div>
          {errorMessage ? (
            <button
              type="button"
              onClick={onClearError}
              className="rounded-full border border-border bg-surface px-3 py-1 text-xs font-semibold text-muted transition hover:bg-surface-alt hover:text-foreground"
            >
              Clear error
            </button>
          ) : null}
        </div>

        {errorMessage ? (
          <div className="mt-4">
            <ErrorMessage message={errorMessage} />
          </div>
        ) : null}

        {recommendations.length === 0 ? (
          <div className="mt-4 rounded-[24px] border border-dashed border-border bg-surface-alt/80 p-4 text-sm leading-6 text-muted">
            Recommendations appear here after Clara has enough context from your
            message, selected time, or room photo estimate.
          </div>
        ) : (
          <div className="mt-4 space-y-3">
            {recommendations.map((recommendation) => {
              const isSelected =
                recommendation.label === selectedRecommendationLabel;
              return (
                <button
                  key={recommendation.label}
                  type="button"
                  onClick={() => onRecommendationSelected(recommendation)}
                  className={`w-full rounded-2xl border p-4 text-left transition-all duration-200 ${
                    isSelected
                      ? "border-teal/50 bg-linear-to-b from-teal-light/10 via-surface to-surface shadow-[0_18px_40px_var(--teal-glow)]"
                      : "border-border bg-surface hover:-translate-y-1 hover:border-teal/30 hover:bg-surface-alt/70 hover:shadow-[0_24px_50px_var(--teal-glow)]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal dark:text-teal-bright">
                        {buildRecommendationTitle(recommendation.label)}
                      </p>
                      <h3 className="mt-2 text-lg font-semibold text-foreground">
                        {recommendation.cleaner_first_name}{" "}
                        {recommendation.cleaner_last_name}
                      </h3>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-semibold text-foreground">
                        {formatCurrency(
                          recommendation.total_amount_cents,
                          recommendation.currency,
                        )}
                      </p>
                      <p className="mt-1 text-xs text-muted">
                        {formatRating(recommendation.average_rating)}
                      </p>
                    </div>
                  </div>
                  <p className="mt-3 text-sm text-foreground">
                    {formatDateLabel(recommendation.service_date)} ·{" "}
                    {formatHour(recommendation.start_hour)} to{" "}
                    {formatHour(recommendation.end_hour)}
                  </p>
                  <p className="mt-1 text-sm text-muted">
                    {recommendation.rationale}
                  </p>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
