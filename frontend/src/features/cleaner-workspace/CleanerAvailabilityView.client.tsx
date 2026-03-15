"use client";

import { type CSSProperties, useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { formatDateLabel, formatHour } from "@/lib/formatters";
import {
  type RestAvailabilityDisplayDay,
  type RestAvailabilityOverride,
  type RestAvailabilityOverrideInput,
  type RestWeeklyAvailabilityDay,
  type RestWeeklyAvailabilityInput,
  restDeleteMyAvailabilityOverride,
  restGetAvailabilityDisplay,
  restGetMe,
  restGetMyAvailabilityOverrides,
  restGetMyWeeklyAvailability,
  restUpsertMyAvailabilityOverride,
  restUpsertMyWeeklyAvailability,
  type User,
} from "@/lib/restClient";

type AvailabilityTab = "weekly" | "overrides";

type WeeklyDayDraft = {
  dayName: string;
  dayOfWeek: number;
  endHour: number;
  isActive: boolean;
  startHour: number;
};

type OverrideFormState = {
  date: string;
  endHour: string;
  mode: "off" | "special";
  startHour: string;
};

const CARD =
  "rounded-2xl border border-border bg-surface/80 p-5 shadow-[0_20px_60px_rgba(0,0,0,0.06)] backdrop-blur dark:shadow-[0_20px_60px_rgba(0,0,0,0.25)]";
const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const INPUT =
  "mt-2 block w-full rounded-xl border border-border bg-surface-alt/80 px-4 py-3 text-sm text-foreground outline-none transition focus:border-teal/60 focus:ring-1 focus:ring-teal/30";

const dayOrder = [1, 2, 3, 4, 5, 6, 0] as const;
const defaultStartHour = 9;
const defaultEndHour = 17;
const emptyOverrideForm: OverrideFormState = {
  date: "",
  endHour: String(defaultEndHour),
  mode: "off",
  startHour: String(defaultStartHour),
};

function buildHourOptions(
  startHour = 0,
  endHour = 24,
): Array<{ label: string; value: string }> {
  return Array.from({ length: endHour - startHour }, (_, index) => {
    const hour = startHour + index;
    return { label: formatHour(hour), value: String(hour) };
  });
}

const startHourOptions = buildHourOptions(0, 24);
const endHourOptions = buildHourOptions(1, 25);

function toWeekDraft(days: RestWeeklyAvailabilityDay[]): WeeklyDayDraft[] {
  const byDay = new Map(days.map((day) => [day.day_of_week, day]));
  return dayOrder.map((dayOfWeek) => {
    const day = byDay.get(dayOfWeek);
    return {
      dayName: day?.day_name ?? "",
      dayOfWeek,
      endHour: day?.end_hour ?? defaultEndHour,
      isActive: day?.is_active ?? false,
      startHour: day?.start_hour ?? defaultStartHour,
    };
  });
}

function formatOverrideSummary(override: RestAvailabilityOverride): string {
  if (!override.is_working) return "Off";
  if (override.start_hour === null || override.end_hour === null)
    return "Special hours";
  return `${formatHour(override.start_hour)} to ${formatHour(override.end_hour)}`;
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildCurrentWeekRange(): { endDate: string; startDate: string } {
  const today = new Date();
  const dayOfWeek = today.getDay();
  const mondayOffset = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  start.setDate(today.getDate() + mondayOffset);
  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  return { endDate: formatLocalDate(end), startDate: formatLocalDate(start) };
}

function getHeatmapHours(days: RestAvailabilityDisplayDay[]): number[] {
  const hours = days.flatMap((day) => day.slots.map((slot) => slot.hour));
  const minHour = hours.length ? Math.min(7, ...hours) : 7;
  const maxHour = hours.length ? Math.max(20, ...hours) : 20;
  return Array.from(
    { length: maxHour - minHour + 1 },
    (_, index) => minHour + index,
  );
}

function getSourceDay(days: WeeklyDayDraft[]): WeeklyDayDraft | null {
  return (
    days.find((day) => day.dayOfWeek === 1 && day.isActive) ??
    days.find((day) => day.isActive) ??
    null
  );
}

function buildWeeklyPayload(
  days: WeeklyDayDraft[],
): ReadonlyArray<RestWeeklyAvailabilityInput> {
  return days.map((day) =>
    day.isActive
      ? {
          dayOfWeek: day.dayOfWeek,
          isActive: true,
          endHour: day.endHour,
          startHour: day.startHour,
        }
      : { dayOfWeek: day.dayOfWeek, isActive: false },
  );
}

export default function CleanerAvailabilityView() {
  const { isReady, userId } = useAuthSession();
  const [user, setUser] = useState<User | null>(null);
  const [activeTab, setActiveTab] = useState<AvailabilityTab>("weekly");
  const [weeklyDays, setWeeklyDays] = useState<WeeklyDayDraft[]>([]);
  const [overrides, setOverrides] = useState<RestAvailabilityOverride[]>([]);
  const [displayDays, setDisplayDays] = useState<RestAvailabilityDisplayDay[]>(
    [],
  );
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [weeklySaving, setWeeklySaving] = useState(false);
  const [weeklyError, setWeeklyError] = useState<string | null>(null);
  const [overrideForm, setOverrideForm] =
    useState<OverrideFormState>(emptyOverrideForm);
  const [overrideSaving, setOverrideSaving] = useState(false);
  const [overrideError, setOverrideError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady || !userId) return;

    let active = true;
    setLoading(true);
    setLoadError(null);

    (async () => {
      try {
        const me = await restGetMe();
        if (!active) return;
        setUser(me);

        const cleanerProfileId = me.cleaner_profile?.id;
        if (!cleanerProfileId) return;

        const weekRange = buildCurrentWeekRange();
        const [weeklyResponse, overrideResponse, displayResponse] =
          await Promise.all([
            restGetMyWeeklyAvailability(),
            restGetMyAvailabilityOverrides(),
            restGetAvailabilityDisplay(cleanerProfileId, weekRange),
          ]);

        if (!active) return;
        setWeeklyDays(toWeekDraft(weeklyResponse));
        setOverrides(overrideResponse);
        setDisplayDays(displayResponse.schedule);
      } catch (err: unknown) {
        if (!active) return;
        setLoadError(
          err instanceof Error ? err.message : "Unable to load availability.",
        );
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [isReady, userId]);

  const cleanerProfileId = user?.cleaner_profile?.id;

  const handleWeeklyToggle = (dayOfWeek: number) => {
    setWeeklyDays((current) =>
      current.map((day) =>
        day.dayOfWeek === dayOfWeek ? { ...day, isActive: !day.isActive } : day,
      ),
    );
    setWeeklyError(null);
  };

  const handleWeeklyHourChange = (
    dayOfWeek: number,
    field: "startHour" | "endHour",
    nextValue: string,
  ) => {
    const parsed = Number.parseInt(nextValue, 10);
    setWeeklyDays((current) =>
      current.map((day) => {
        if (day.dayOfWeek !== dayOfWeek) return day;
        if (field === "startHour") {
          const startHour = parsed;
          const endHour =
            startHour >= day.endHour
              ? Math.min(startHour + 1, 24)
              : day.endHour;
          return { ...day, endHour, startHour };
        }
        const endHour = parsed;
        const startHour =
          endHour <= day.startHour ? Math.max(endHour - 1, 0) : day.startHour;
        return { ...day, endHour, startHour };
      }),
    );
    setWeeklyError(null);
  };

  const handleCopyToAllDays = () => {
    const sourceDay = getSourceDay(weeklyDays);
    if (!sourceDay) return;
    setWeeklyDays((current) =>
      current.map((day) => ({
        ...day,
        endHour: sourceDay.endHour,
        isActive: true,
        startHour: sourceDay.startHour,
      })),
    );
    setWeeklyError(null);
  };

  const handleWeeklySave = async () => {
    if (!cleanerProfileId) return;
    setWeeklySaving(true);
    setWeeklyError(null);
    try {
      const weekRange = buildCurrentWeekRange();
      const updated = await restUpsertMyWeeklyAvailability(
        buildWeeklyPayload(weeklyDays),
      );
      const display = await restGetAvailabilityDisplay(
        cleanerProfileId,
        weekRange,
      );
      setWeeklyDays(toWeekDraft(updated));
      setDisplayDays(display.schedule);
    } catch (err: unknown) {
      setWeeklyError(
        err instanceof Error ? err.message : "Unable to save weekly schedule.",
      );
    } finally {
      setWeeklySaving(false);
    }
  };

  const handleOverrideFieldChange = (
    field: keyof OverrideFormState,
    value: string,
  ) => {
    setOverrideForm((current) => ({ ...current, [field]: value }));
    setOverrideError(null);
    setDeleteError(null);
  };

  const handleOverrideSubmit = async () => {
    if (!cleanerProfileId) return;
    setOverrideSaving(true);
    setOverrideError(null);
    try {
      const weekRange = buildCurrentWeekRange();
      const input: RestAvailabilityOverrideInput =
        overrideForm.mode === "special"
          ? {
              date: overrideForm.date,
              isWorking: true,
              endHour: Number.parseInt(overrideForm.endHour, 10),
              startHour: Number.parseInt(overrideForm.startHour, 10),
            }
          : { date: overrideForm.date, isWorking: false };
      await restUpsertMyAvailabilityOverride(input);
      const [overrideResponse, displayResponse] = await Promise.all([
        restGetMyAvailabilityOverrides(),
        restGetAvailabilityDisplay(cleanerProfileId, weekRange),
      ]);
      setOverrides(overrideResponse);
      setDisplayDays(displayResponse.schedule);
      setOverrideForm(emptyOverrideForm);
    } catch (err: unknown) {
      setOverrideError(
        err instanceof Error ? err.message : "Unable to save override.",
      );
    } finally {
      setOverrideSaving(false);
    }
  };

  const handleDeleteOverride = async (overrideId: number) => {
    if (!cleanerProfileId) return;
    setDeleteError(null);
    try {
      const weekRange = buildCurrentWeekRange();
      await restDeleteMyAvailabilityOverride(overrideId);
      const [overrideResponse, displayResponse] = await Promise.all([
        restGetMyAvailabilityOverrides(),
        restGetAvailabilityDisplay(cleanerProfileId, weekRange),
      ]);
      setOverrides(overrideResponse);
      setDisplayDays(displayResponse.schedule);
    } catch (err: unknown) {
      setDeleteError(
        err instanceof Error ? err.message : "Unable to delete override.",
      );
    }
  };

  const heatmapHours = getHeatmapHours(displayDays);
  const canCopyToAllDays = getSourceDay(weeklyDays) !== null;

  if (loading) {
    return (
      <div className="flex items-center gap-3 py-12">
        <span className="relative flex h-2.5 w-2.5">
          <span className="absolute inset-0 animate-ping rounded-full bg-teal-glow opacity-60" />
          <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-teal dark:bg-teal-bright" />
        </span>
        <p className="text-sm text-muted">Loading your availability&hellip;</p>
      </div>
    );
  }

  if (loadError) {
    return (
      <div className={CARD}>
        <ErrorMessage message={loadError} />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
            Availability
          </p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight sm:text-4xl">
            Set your working hours
          </h1>
          <p className="mt-2 max-w-2xl text-sm text-muted">
            Build a weekly baseline, add date-specific exceptions, and review
            the merged week before customers see it.
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-border bg-surface-alt/80 p-1">
          <button
            type="button"
            onClick={() => setActiveTab("weekly")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "weekly"
                ? "bg-surface text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            Weekly default
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("overrides")}
            className={`rounded-lg px-4 py-2 text-sm font-semibold transition ${
              activeTab === "overrides"
                ? "bg-surface text-foreground shadow-sm"
                : "text-muted hover:text-foreground"
            }`}
          >
            Exceptions
          </button>
        </div>
      </div>

      {activeTab === "weekly" ? (
        <div className="space-y-4">
          <div
            className={`${CARD} flex flex-col gap-3 md:flex-row md:items-center md:justify-between`}
          >
            <div>
              <p className="text-sm font-semibold">Weekly baseline</p>
              <p className="mt-1 text-sm text-muted">
                Uses Monday&rsquo;s hours when possible, otherwise the first
                active day.
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyToAllDays}
              disabled={!canCopyToAllDays || weeklySaving}
              className="inline-flex justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt disabled:cursor-not-allowed disabled:opacity-50"
            >
              Copy to all days
            </button>
          </div>

          {weeklyDays.map((day) => (
            <article
              key={day.dayOfWeek}
              className={`rounded-2xl border p-5 transition ${
                day.isActive
                  ? "border-teal/20 bg-teal/5 dark:border-teal-bright/20 dark:bg-teal-bright/5"
                  : "border-border bg-surface-alt/60"
              }`}
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <p className="text-lg font-semibold">{day.dayName}</p>
                  <p className="mt-1 text-sm text-muted">
                    {day.isActive
                      ? `${formatHour(day.startHour)} to ${formatHour(day.endHour)}`
                      : "Not working"}
                  </p>
                </div>
                <label className="inline-flex items-center gap-3 text-sm font-semibold">
                  <input
                    type="checkbox"
                    checked={day.isActive}
                    onChange={() => handleWeeklyToggle(day.dayOfWeek)}
                    className="h-5 w-5 rounded border-border text-teal accent-teal focus:ring-teal/30"
                  />
                  Working
                </label>
              </div>

              {day.isActive ? (
                <div className="mt-4 grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className={LABEL}>Start hour</span>
                    <select
                      value={String(day.startHour)}
                      onChange={(e) =>
                        handleWeeklyHourChange(
                          day.dayOfWeek,
                          "startHour",
                          e.target.value,
                        )
                      }
                      className={INPUT}
                    >
                      {startHourOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className={LABEL}>End hour</span>
                    <select
                      value={String(day.endHour)}
                      onChange={(e) =>
                        handleWeeklyHourChange(
                          day.dayOfWeek,
                          "endHour",
                          e.target.value,
                        )
                      }
                      className={INPUT}
                    >
                      {endHourOptions
                        .filter(
                          (opt) =>
                            Number.parseInt(opt.value, 10) > day.startHour,
                        )
                        .map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
              ) : null}
            </article>
          ))}

          {weeklyError ? <ErrorMessage message={weeklyError} /> : null}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="button"
              onClick={handleWeeklySave}
              disabled={weeklySaving}
              className="inline-flex justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:min-w-[14rem]"
            >
              {weeklySaving ? "Saving..." : "Save weekly schedule"}
            </button>
            <p className="text-sm text-muted">
              Whole-hour blocks only. Turning a day off clears its saved hours.
            </p>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
          <div className={CARD}>
            <p className="text-sm font-semibold">Add an exception</p>
            <p className="mt-1 text-sm text-muted">
              Mark a day off or define special working hours.
            </p>

            <div className="mt-5 space-y-4">
              <label className="block">
                <span className={LABEL}>Date</span>
                <input
                  type="date"
                  value={overrideForm.date}
                  onChange={(e) =>
                    handleOverrideFieldChange("date", e.target.value)
                  }
                  className={INPUT}
                />
              </label>

              <div>
                <span className={LABEL}>Status</span>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleOverrideFieldChange("mode", "off")}
                    className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      overrideForm.mode === "off"
                        ? "bg-foreground text-background"
                        : "border border-border bg-surface text-foreground"
                    }`}
                  >
                    Unavailable
                  </button>
                  <button
                    type="button"
                    onClick={() => handleOverrideFieldChange("mode", "special")}
                    className={`rounded-xl px-4 py-2 text-sm font-semibold transition ${
                      overrideForm.mode === "special"
                        ? "bg-foreground text-background"
                        : "border border-border bg-surface text-foreground"
                    }`}
                  >
                    Special hours
                  </button>
                </div>
              </div>

              {overrideForm.mode === "special" ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block">
                    <span className={LABEL}>Start hour</span>
                    <select
                      value={overrideForm.startHour}
                      onChange={(e) =>
                        handleOverrideFieldChange("startHour", e.target.value)
                      }
                      className={INPUT}
                    >
                      {startHourOptions.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block">
                    <span className={LABEL}>End hour</span>
                    <select
                      value={overrideForm.endHour}
                      onChange={(e) =>
                        handleOverrideFieldChange("endHour", e.target.value)
                      }
                      className={INPUT}
                    >
                      {endHourOptions
                        .filter(
                          (opt) =>
                            Number.parseInt(opt.value, 10) >
                            Number.parseInt(overrideForm.startHour, 10),
                        )
                        .map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                    </select>
                  </label>
                </div>
              ) : null}
            </div>

            {overrideError ? (
              <div className="mt-4">
                <ErrorMessage message={overrideError} />
              </div>
            ) : null}

            <button
              type="button"
              onClick={handleOverrideSubmit}
              disabled={overrideSaving}
              className="mt-5 inline-flex w-full justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-3 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[14rem]"
            >
              {overrideSaving ? "Saving..." : "Save exception"}
            </button>
          </div>

          <div className={CARD}>
            <p className="text-sm font-semibold">Upcoming exceptions</p>
            <p className="mt-1 text-sm text-muted">
              These replace the weekly schedule for their date.
            </p>

            {deleteError ? (
              <div className="mt-4">
                <ErrorMessage message={deleteError} />
              </div>
            ) : null}

            <div className="mt-5 space-y-3">
              {overrides.length > 0 ? (
                overrides.map((override) => (
                  <article
                    key={override.id}
                    className="flex flex-col gap-3 rounded-xl border border-border bg-surface-alt/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div>
                      <p className="text-sm font-semibold">
                        {formatDateLabel(override.date)}
                      </p>
                      <p className="mt-1 text-sm text-muted">
                        {formatOverrideSummary(override)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteOverride(override.id)}
                      className="inline-flex justify-center rounded-xl border border-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-surface-alt"
                    >
                      Delete
                    </button>
                  </article>
                ))
              ) : (
                <div className="rounded-xl border border-dashed border-border bg-surface-alt/60 p-5 text-center text-sm text-muted">
                  No upcoming exceptions yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <section className={CARD}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-teal dark:text-teal-bright">
              Weekly heatmap
            </p>
            <h3 className="mt-2 text-xl font-semibold tracking-tight sm:text-2xl">
              See the merged week
            </h3>
          </div>
          <div className="flex flex-wrap gap-3 text-xs font-semibold uppercase tracking-[0.16em] text-muted">
            <span className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-full bg-emerald-500" />
              Weekly
            </span>
            <span className="inline-flex items-center gap-2">
              <span className="h-3 w-3 rounded-full bg-sky-500" />
              Override
            </span>
          </div>
        </div>

        <div className="-mx-2 mt-6 overflow-x-auto pb-1 sm:mx-0">
          <div
            className="grid min-w-[34rem] gap-1.5 px-2 [grid-template-columns:72px_repeat(var(--day-count),minmax(56px,1fr))] sm:min-w-[44rem] sm:gap-2 sm:px-0 sm:[grid-template-columns:88px_repeat(var(--day-count),minmax(76px,1fr))]"
            style={{ "--day-count": displayDays.length } as CSSProperties}
          >
            <div />
            {displayDays.map((day) => (
              <div
                key={day.date}
                className="rounded-xl bg-surface-alt/80 px-2 py-3 text-center sm:px-3"
              >
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">
                  {day.day_name.slice(0, 3)}
                </p>
                <p className="mt-1 text-sm font-semibold">
                  {new Date(`${day.date}T00:00:00`).getDate()}
                </p>
              </div>
            ))}

            {heatmapHours.map((hour) => (
              <div key={hour} className="contents">
                <div className="flex items-center justify-end pr-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-muted sm:pr-3 sm:text-xs">
                  {formatHour(hour)}
                </div>
                {displayDays.map((day) => {
                  const slot = day.slots.find((item) => item.hour === hour);
                  const isFilled = Boolean(slot);
                  const toneClasses = !isFilled
                    ? "border-border bg-surface-alt/60"
                    : day.source === "override"
                      ? "border-sky-300 bg-sky-500/90 text-white dark:border-sky-500/40 dark:bg-sky-600/80"
                      : "border-emerald-300 bg-emerald-500/90 text-white dark:border-emerald-500/40 dark:bg-emerald-600/80";

                  return (
                    <div
                      key={`${day.date}-${hour}`}
                      className={`min-h-10 rounded-xl border sm:min-h-11 ${toneClasses}`}
                      title={`${day.day_name} ${day.date} ${formatHour(hour)}`}
                    />
                  );
                })}
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
