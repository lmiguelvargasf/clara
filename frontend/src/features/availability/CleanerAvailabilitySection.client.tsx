"use client";

import { type CSSProperties, useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import { formatDateLabel, formatHour } from "@/lib/formatters";
import {
  type RestAvailabilityDisplayDay,
  type RestAvailabilityOverride,
  type RestAvailabilityOverrideInput,
  type RestWeeklyAvailabilityDay,
  type RestWeeklyAvailabilityInput,
  restDeleteMyAvailabilityOverride,
  restGetAvailabilityDisplay,
  restGetMyAvailabilityOverrides,
  restGetMyWeeklyAvailability,
  restUpsertMyAvailabilityOverride,
  restUpsertMyWeeklyAvailability,
} from "@/lib/restClient";

type CleanerAvailabilitySectionProps = {
  cleanerProfileId: number;
};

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

const panelClasses =
  "rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8";
const labelClasses =
  "text-xs font-semibold uppercase tracking-[0.16em] text-slate-500";
const selectClasses = [
  "mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3",
  "text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none",
  "transition focus:border-teal-600 focus:bg-white",
].join(" ");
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
): Array<{
  label: string;
  value: string;
}> {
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
  if (!override.is_working) {
    return "Off";
  }

  if (override.start_hour === null || override.end_hour === null) {
    return "Special hours";
  }

  return `${formatHour(override.start_hour)} to ${formatHour(override.end_hour)}`;
}

function formatLocalDate(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const dayOfMonth = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${dayOfMonth}`;
}

function buildCurrentWeekRange(): { endDate: string; startDate: string } {
  const today = new Date();
  const day = today.getDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const start = new Date(today);
  start.setHours(0, 0, 0, 0);
  start.setDate(today.getDate() + mondayOffset);

  const end = new Date(start);
  end.setDate(start.getDate() + 6);

  return {
    endDate: formatLocalDate(end),
    startDate: formatLocalDate(start),
  };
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
      : {
          dayOfWeek: day.dayOfWeek,
          isActive: false,
        },
  );
}

export default function CleanerAvailabilitySection({
  cleanerProfileId,
}: CleanerAvailabilitySectionProps) {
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
    let active = true;

    async function loadAvailability() {
      setLoading(true);
      setLoadError(null);
      try {
        const weekRange = buildCurrentWeekRange();
        const [weeklyResponse, overrideResponse, displayResponse] =
          await Promise.all([
            restGetMyWeeklyAvailability(),
            restGetMyAvailabilityOverrides(),
            restGetAvailabilityDisplay(cleanerProfileId, weekRange),
          ]);

        if (!active) {
          return;
        }

        setWeeklyDays(toWeekDraft(weeklyResponse));
        setOverrides(overrideResponse);
        setDisplayDays(displayResponse.schedule);
      } catch (error: unknown) {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load availability.";
        setLoadError(message);
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadAvailability();

    return () => {
      active = false;
    };
  }, [cleanerProfileId]);

  const handleWeeklyToggle = (dayOfWeek: number) => {
    setWeeklyDays((currentDays) =>
      currentDays.map((day) => {
        if (day.dayOfWeek !== dayOfWeek) {
          return day;
        }

        return {
          ...day,
          isActive: !day.isActive,
        };
      }),
    );
    setWeeklyError(null);
  };

  const handleWeeklyHourChange = (
    dayOfWeek: number,
    field: "startHour" | "endHour",
    nextValue: string,
  ) => {
    const parsedValue = Number.parseInt(nextValue, 10);
    setWeeklyDays((currentDays) =>
      currentDays.map((day) => {
        if (day.dayOfWeek !== dayOfWeek) {
          return day;
        }

        if (field === "startHour") {
          const startHour = parsedValue;
          const endHour =
            startHour >= day.endHour
              ? Math.min(startHour + 1, 24)
              : day.endHour;
          return { ...day, endHour, startHour };
        }

        const endHour = parsedValue;
        const startHour =
          endHour <= day.startHour ? Math.max(endHour - 1, 0) : day.startHour;
        return { ...day, endHour, startHour };
      }),
    );
    setWeeklyError(null);
  };

  const handleCopyToAllDays = () => {
    const sourceDay = getSourceDay(weeklyDays);
    if (!sourceDay) {
      return;
    }

    setWeeklyDays((currentDays) =>
      currentDays.map((day) => ({
        ...day,
        endHour: sourceDay.endHour,
        isActive: true,
        startHour: sourceDay.startHour,
      })),
    );
    setWeeklyError(null);
  };

  const handleWeeklySave = async () => {
    setWeeklySaving(true);
    setWeeklyError(null);
    try {
      const weekRange = buildCurrentWeekRange();
      const updatedWeeklyDays = await restUpsertMyWeeklyAvailability(
        buildWeeklyPayload(weeklyDays),
      );
      const displayResponse = await restGetAvailabilityDisplay(
        cleanerProfileId,
        weekRange,
      );
      setWeeklyDays(toWeekDraft(updatedWeeklyDays));
      setDisplayDays(displayResponse.schedule);
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to save weekly schedule.";
      setWeeklyError(message);
    } finally {
      setWeeklySaving(false);
    }
  };

  const handleOverrideFieldChange = (
    field: keyof OverrideFormState,
    value: string,
  ) => {
    setOverrideForm((current) => ({
      ...current,
      [field]: value,
    }));
    setOverrideError(null);
    setDeleteError(null);
  };

  const handleOverrideSubmit = async () => {
    setOverrideSaving(true);
    setOverrideError(null);
    try {
      const weekRange = buildCurrentWeekRange();
      const overrideInput: RestAvailabilityOverrideInput =
        overrideForm.mode === "special"
          ? {
              date: overrideForm.date,
              isWorking: true,
              endHour: Number.parseInt(overrideForm.endHour, 10),
              startHour: Number.parseInt(overrideForm.startHour, 10),
            }
          : {
              date: overrideForm.date,
              isWorking: false,
            };
      await restUpsertMyAvailabilityOverride(overrideInput);

      const [overrideResponse, displayResponse] = await Promise.all([
        restGetMyAvailabilityOverrides(),
        restGetAvailabilityDisplay(cleanerProfileId, weekRange),
      ]);
      setOverrides(overrideResponse);
      setDisplayDays(displayResponse.schedule);
      setOverrideForm(emptyOverrideForm);
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to save availability override.";
      setOverrideError(message);
    } finally {
      setOverrideSaving(false);
    }
  };

  const handleDeleteOverride = async (overrideId: number) => {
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
    } catch (error: unknown) {
      const message =
        error instanceof Error
          ? error.message
          : "Unable to delete availability override.";
      setDeleteError(message);
    }
  };

  const heatmapHours = getHeatmapHours(displayDays);
  const canCopyToAllDays = getSourceDay(weeklyDays) !== null;

  return (
    <section className={panelClasses}>
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
          Availability
        </p>
        <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-3xl font-semibold tracking-tight text-slate-950">
              Set your working hours
            </h2>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-600">
              Build a weekly baseline, add date-specific exceptions, and review
              the merged week before customers see it.
            </p>
          </div>
          <div className="grid w-full grid-cols-1 gap-2 rounded-[24px] border border-stone-200 bg-stone-50 p-2 sm:inline-flex sm:w-auto sm:grid-cols-none sm:flex-row sm:gap-0 sm:rounded-full sm:p-1">
            <button
              type="button"
              onClick={() => setActiveTab("weekly")}
              className={`w-full rounded-full px-4 py-2 text-sm font-semibold transition sm:w-auto ${
                activeTab === "weekly"
                  ? "bg-white text-slate-950 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Weekly default
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("overrides")}
              className={`w-full rounded-full px-4 py-2 text-sm font-semibold transition sm:w-auto ${
                activeTab === "overrides"
                  ? "bg-white text-slate-950 shadow-sm"
                  : "text-slate-500 hover:text-slate-800"
              }`}
            >
              Exceptions &amp; overrides
            </button>
          </div>
        </div>
      </div>

      {loading ? (
        <div className="mt-8 rounded-3xl border border-dashed border-stone-200 bg-stone-50 p-6 text-sm text-slate-500">
          Loading your availability...
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-8">
          <ErrorMessage message={loadError} />
        </div>
      ) : null}

      {!loading && !loadError ? (
        <>
          {activeTab === "weekly" ? (
            <div className="mt-8">
              <div className="flex flex-col gap-3 rounded-[28px] border border-stone-200 bg-stone-50/70 p-5 md:flex-row md:items-center md:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900">
                    Weekly baseline
                  </p>
                  <p className="mt-1 text-sm text-slate-600">
                    Uses Monday’s hours when possible, otherwise the first
                    active day.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyToAllDays}
                  disabled={!canCopyToAllDays || weeklySaving}
                  className="inline-flex w-full justify-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-100 disabled:cursor-not-allowed disabled:opacity-50 md:w-auto"
                >
                  Copy to all days
                </button>
              </div>

              <div className="mt-6 space-y-4">
                {weeklyDays.map((day) => (
                  <article
                    key={day.dayOfWeek}
                    className={`rounded-[28px] border p-5 transition ${
                      day.isActive
                        ? "border-teal-200 bg-[linear-gradient(180deg,_rgba(236,253,245,0.92)_0%,_rgba(255,255,255,1)_100%)]"
                        : "border-stone-200 bg-stone-50/80"
                    }`}
                  >
                    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                      <div>
                        <p className="text-lg font-semibold text-slate-950">
                          {day.dayName}
                        </p>
                        <p className="mt-1 text-sm text-slate-600">
                          {day.isActive
                            ? `${formatHour(day.startHour)} to ${formatHour(day.endHour)}`
                            : "Not working"}
                        </p>
                      </div>
                      <label className="inline-flex items-center gap-3 text-sm font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={day.isActive}
                          onChange={() => handleWeeklyToggle(day.dayOfWeek)}
                          className="h-5 w-5 rounded border-stone-300 text-teal-700 focus:ring-teal-600"
                        />
                        Working
                      </label>
                    </div>

                    {day.isActive ? (
                      <div className="mt-5 grid gap-4 sm:grid-cols-2">
                        <label className="block">
                          <span className={labelClasses}>Start hour</span>
                          <select
                            value={String(day.startHour)}
                            onChange={(event) =>
                              handleWeeklyHourChange(
                                day.dayOfWeek,
                                "startHour",
                                event.target.value,
                              )
                            }
                            className={selectClasses}
                          >
                            {startHourOptions.map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block">
                          <span className={labelClasses}>End hour</span>
                          <select
                            value={String(day.endHour)}
                            onChange={(event) =>
                              handleWeeklyHourChange(
                                day.dayOfWeek,
                                "endHour",
                                event.target.value,
                              )
                            }
                            className={selectClasses}
                          >
                            {endHourOptions
                              .filter(
                                (option) =>
                                  Number.parseInt(option.value, 10) >
                                  day.startHour,
                              )
                              .map((option) => (
                                <option key={option.value} value={option.value}>
                                  {option.label}
                                </option>
                              ))}
                          </select>
                        </label>
                      </div>
                    ) : null}
                  </article>
                ))}
              </div>

              {weeklyError ? (
                <div className="mt-6">
                  <ErrorMessage message={weeklyError} />
                </div>
              ) : null}

              <div className="mt-6 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={handleWeeklySave}
                  disabled={weeklySaving}
                  className="inline-flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[14rem]"
                >
                  {weeklySaving ? "Saving..." : "Save weekly schedule"}
                </button>
                <p className="min-w-0 text-sm leading-6 text-slate-500">
                  Whole-hour blocks only. Turning a day off clears its saved
                  hours.
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-8 grid gap-6 xl:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
              <div className="rounded-[28px] border border-stone-200 bg-stone-50/70 p-5">
                <p className="text-sm font-semibold text-slate-900">
                  Add an exception
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  Mark a day off or define one set of special working hours.
                </p>

                <div className="mt-5 space-y-4">
                  <label className="block">
                    <span className={labelClasses}>Date</span>
                    <input
                      type="date"
                      value={overrideForm.date}
                      onChange={(event) =>
                        handleOverrideFieldChange("date", event.target.value)
                      }
                      className={selectClasses}
                    />
                  </label>

                  <div>
                    <span className={labelClasses}>Status</span>
                    <div className="mt-2 flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => handleOverrideFieldChange("mode", "off")}
                        className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                          overrideForm.mode === "off"
                            ? "bg-slate-900 text-white"
                            : "border border-stone-300 bg-white text-slate-700"
                        }`}
                      >
                        I am unavailable
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleOverrideFieldChange("mode", "special")
                        }
                        className={`rounded-full px-4 py-2 text-sm font-semibold transition ${
                          overrideForm.mode === "special"
                            ? "bg-slate-900 text-white"
                            : "border border-stone-300 bg-white text-slate-700"
                        }`}
                      >
                        I am working special hours
                      </button>
                    </div>
                  </div>

                  {overrideForm.mode === "special" ? (
                    <div className="grid gap-4 sm:grid-cols-2">
                      <label className="block">
                        <span className={labelClasses}>Start hour</span>
                        <select
                          value={overrideForm.startHour}
                          onChange={(event) =>
                            handleOverrideFieldChange(
                              "startHour",
                              event.target.value,
                            )
                          }
                          className={selectClasses}
                        >
                          {startHourOptions.map((option) => (
                            <option key={option.value} value={option.value}>
                              {option.label}
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className={labelClasses}>End hour</span>
                        <select
                          value={overrideForm.endHour}
                          onChange={(event) =>
                            handleOverrideFieldChange(
                              "endHour",
                              event.target.value,
                            )
                          }
                          className={selectClasses}
                        >
                          {endHourOptions
                            .filter(
                              (option) =>
                                Number.parseInt(option.value, 10) >
                                Number.parseInt(overrideForm.startHour, 10),
                            )
                            .map((option) => (
                              <option key={option.value} value={option.value}>
                                {option.label}
                              </option>
                            ))}
                        </select>
                      </label>
                    </div>
                  ) : null}
                </div>

                {overrideError ? (
                  <div className="mt-5">
                    <ErrorMessage message={overrideError} />
                  </div>
                ) : null}

                <button
                  type="button"
                  onClick={handleOverrideSubmit}
                  disabled={overrideSaving}
                  className="mt-6 inline-flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[14rem]"
                >
                  {overrideSaving ? "Saving..." : "Save exception"}
                </button>
              </div>

              <div className="rounded-[28px] border border-stone-200 bg-white p-5">
                <p className="text-sm font-semibold text-slate-900">
                  Upcoming exceptions
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  These replace the weekly schedule for their date.
                </p>

                {deleteError ? (
                  <div className="mt-5">
                    <ErrorMessage message={deleteError} />
                  </div>
                ) : null}

                <div className="mt-5 space-y-3">
                  {overrides.length ? (
                    overrides.map((override) => (
                      <article
                        key={override.id}
                        className="flex flex-col gap-4 rounded-[24px] border border-stone-200 bg-stone-50/80 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div>
                          <p className="text-sm font-semibold text-slate-900">
                            {formatDateLabel(override.date)}
                          </p>
                          <p className="mt-1 text-sm text-slate-600">
                            {formatOverrideSummary(override)}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleDeleteOverride(override.id)}
                          className="inline-flex justify-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-100"
                        >
                          Delete
                        </button>
                      </article>
                    ))
                  ) : (
                    <div className="rounded-[24px] border border-dashed border-stone-200 bg-stone-50 p-5 text-sm text-slate-500">
                      No upcoming exceptions yet.
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          <div className="mt-8 rounded-[28px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-5 shadow-[0_22px_60px_rgba(15,34,39,0.08)] sm:rounded-[30px] sm:p-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                  Weekly heatmap
                </p>
                <h3 className="mt-2 text-xl font-semibold tracking-tight text-slate-950 sm:text-2xl">
                  See the merged week
                </h3>
              </div>
              <div className="flex flex-wrap gap-3 text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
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

            <div className="mt-6 -mx-2 overflow-x-auto pb-1 sm:mx-0">
              <div
                className="grid min-w-[34rem] gap-1.5 px-2 [grid-template-columns:72px_repeat(var(--day-count),minmax(56px,1fr))] sm:min-w-[44rem] sm:gap-2 sm:px-0 sm:[grid-template-columns:88px_repeat(var(--day-count),minmax(76px,1fr))]"
                style={{ "--day-count": displayDays.length } as CSSProperties}
              >
                <div />
                {displayDays.map((day) => (
                  <div
                    key={day.date}
                    className="rounded-2xl bg-stone-50 px-2 py-3 text-center sm:px-3"
                  >
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                      {day.day_name.slice(0, 3)}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-slate-900">
                      {new Date(`${day.date}T00:00:00`).getDate()}
                    </p>
                  </div>
                ))}

                {heatmapHours.map((hour) => (
                  <div key={hour} className="contents">
                    <div className="flex items-center justify-end pr-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500 sm:pr-3 sm:text-xs">
                      {formatHour(hour)}
                    </div>
                    {displayDays.map((day) => {
                      const slot = day.slots.find((item) => item.hour === hour);
                      const isFilled = Boolean(slot);
                      const toneClasses = !isFilled
                        ? "border-stone-200 bg-stone-50"
                        : day.source === "override"
                          ? "border-sky-300 bg-sky-500/90 text-white"
                          : "border-emerald-300 bg-emerald-500/90 text-white";

                      return (
                        <div
                          key={`${day.date}-${hour}`}
                          className={`min-h-10 rounded-2xl border sm:min-h-11 ${toneClasses}`}
                          title={`${day.day_name} ${day.date} ${formatHour(hour)}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
