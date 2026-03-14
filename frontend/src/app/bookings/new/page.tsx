"use client";

import Link from "next/link";
import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import AccountActionCluster from "@/features/auth/AccountActionCluster.client";
import { useAuthSession } from "@/features/auth/useAuthSession";
import { redirectToUrl } from "@/lib/browserRedirect";
import { formatCurrency, formatDateLabel, formatHour } from "@/lib/formatters";
import {
  type RestAvailabilityDisplayDay,
  type RestBookableCleaner,
  type RestSavedAddress,
  restCreateCheckoutSession,
  restGetAvailabilityDisplay,
  restGetBookableCleaners,
  restGetMe,
  restGetMySavedAddresses,
  type User,
} from "@/lib/restClient";

type AddressMode = "saved" | "new";

type BookingFormState = {
  addressInstructions: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  notes: string;
  postalCode: string;
  state: string;
};

const panelClasses =
  "rounded-[32px] border border-stone-200 bg-white p-6 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:p-8";
const inputClasses = [
  "mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3",
  "text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none",
  "transition focus:border-teal-600 focus:bg-white",
].join(" ");

const initialFormState: BookingFormState = {
  addressInstructions: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  notes: "",
  postalCode: "",
  state: "",
};

function getDisplayName(user: User | null): string {
  return `${user?.first_name ?? ""} ${user?.last_name ?? ""}`.trim();
}

function getMonogram(user: User | null): string {
  const displayName = getDisplayName(user);
  if (displayName) {
    return displayName
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? "")
      .join("");
  }

  return user?.email?.[0]?.toUpperCase() ?? "C";
}

function formatLocalDate(value: Date): string {
  const year = value.getFullYear();
  const month = String(value.getMonth() + 1).padStart(2, "0");
  const day = String(value.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildBookingDateRange(): { endDate: string; startDate: string } {
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(start.getDate() + 13);

  return {
    endDate: formatLocalDate(end),
    startDate: formatLocalDate(start),
  };
}

function getFirstDateWithSlots(days: RestAvailabilityDisplayDay[]): string {
  return days.find((day) => day.slots.length > 0)?.date ?? days[0]?.date ?? "";
}

function getContiguousEndHours(hours: number[], startHour: number): number[] {
  const hourSet = new Set(hours);
  if (!hourSet.has(startHour)) {
    return [];
  }

  const endHours: number[] = [];
  let currentHour = startHour;
  while (hourSet.has(currentHour)) {
    endHours.push(currentHour + 1);
    currentHour += 1;
  }

  return endHours;
}

function getSelectedDay(
  days: RestAvailabilityDisplayDay[],
  date: string,
): RestAvailabilityDisplayDay | null {
  return days.find((day) => day.date === date) ?? null;
}

function sortSavedAddresses(
  addresses: ReadonlyArray<RestSavedAddress>,
): RestSavedAddress[] {
  return [...addresses].sort((left, right) => {
    if (left.is_default === right.is_default) {
      return left.assignment_id - right.assignment_id;
    }
    return left.is_default ? -1 : 1;
  });
}

function formatSavedAddress(address: RestSavedAddress): string {
  const line2 = address.address_line2?.trim();
  const cityStatePostal = [
    address.city,
    [address.state, address.postal_code].filter(Boolean).join(" ").trim(),
  ]
    .filter(Boolean)
    .join(", ");

  return [address.address_line1, line2, cityStatePostal]
    .filter(Boolean)
    .join("\n");
}

function getSavedAddressBadge(label: RestSavedAddress["label"]): string {
  if (label === "home") {
    return "Home";
  }
  if (label === "work") {
    return "Work";
  }
  return "Other";
}

export default function NewBookingPage() {
  const { isReady, userId, userType } = useAuthSession();
  const canUseSavedAddresses = userType === "customer";
  const [user, setUser] = useState<User | null>(null);
  const [cleaners, setCleaners] = useState<RestBookableCleaner[]>([]);
  const [savedAddresses, setSavedAddresses] = useState<RestSavedAddress[]>([]);
  const [savedAddressesError, setSavedAddressesError] = useState<string | null>(
    null,
  );
  const [addressMode, setAddressMode] = useState<AddressMode>("new");
  const [selectedSavedAddressId, setSelectedSavedAddressId] = useState<
    number | null
  >(null);
  const [selectedCleanerId, setSelectedCleanerId] = useState<number | null>(
    null,
  );
  const [availabilityDays, setAvailabilityDays] = useState<
    RestAvailabilityDisplayDay[]
  >([]);
  const [selectedDate, setSelectedDate] = useState("");
  const [startHour, setStartHour] = useState("");
  const [endHour, setEndHour] = useState("");
  const [formState, setFormState] =
    useState<BookingFormState>(initialFormState);
  const [loading, setLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [availabilityLoading, setAvailabilityLoading] = useState(false);
  const [availabilityError, setAvailabilityError] = useState<string | null>(
    null,
  );
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isReady) {
      return;
    }

    if (!userId) {
      setUser(null);
      setCleaners([]);
      setSavedAddresses([]);
      setSavedAddressesError(null);
      setAddressMode("new");
      setSelectedSavedAddressId(null);
      setSelectedCleanerId(null);
      setAvailabilityDays([]);
      setLoading(false);
      setPageError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setPageError(null);
    setSavedAddressesError(null);
    if (!canUseSavedAddresses) {
      setSavedAddresses([]);
      setAddressMode("new");
      setSelectedSavedAddressId(null);
    }

    Promise.all([
      restGetMe(),
      restGetBookableCleaners(),
      canUseSavedAddresses
        ? restGetMySavedAddresses()
            .then((addresses) => ({
              addresses,
              errorMessage: null as string | null,
            }))
            .catch((error: unknown) => ({
              addresses: [] as RestSavedAddress[],
              errorMessage:
                error instanceof Error
                  ? error.message
                  : "Unable to load saved addresses.",
            }))
        : Promise.resolve({
            addresses: [] as RestSavedAddress[],
            errorMessage: null as string | null,
          }),
    ])
      .then(([currentUser, bookableCleaners, savedAddressesResult]) => {
        if (!active) {
          return;
        }

        setUser(currentUser);
        setCleaners(bookableCleaners);
        const sortedSavedAddresses = sortSavedAddresses(
          savedAddressesResult.addresses,
        );
        setSavedAddresses(sortedSavedAddresses);
        setSavedAddressesError(savedAddressesResult.errorMessage);
        setAddressMode(sortedSavedAddresses.length > 0 ? "saved" : "new");
        setSelectedSavedAddressId(
          sortedSavedAddresses[0]?.assignment_id ?? null,
        );
        setSelectedCleanerId((currentSelectedCleanerId) => {
          if (
            currentSelectedCleanerId &&
            bookableCleaners.some(
              (cleaner) => cleaner.cleaner_id === currentSelectedCleanerId,
            )
          ) {
            return currentSelectedCleanerId;
          }
          return bookableCleaners[0]?.cleaner_id ?? null;
        });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load the booking flow.";
        setPageError(message);
      })
      .finally(() => {
        if (!active) {
          return;
        }
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [canUseSavedAddresses, isReady, userId]);

  useEffect(() => {
    if (!selectedCleanerId) {
      setAvailabilityDays([]);
      setSelectedDate("");
      setStartHour("");
      setEndHour("");
      setAvailabilityLoading(false);
      setAvailabilityError(null);
      return;
    }

    let active = true;
    setAvailabilityLoading(true);
    setAvailabilityError(null);

    restGetAvailabilityDisplay(selectedCleanerId, buildBookingDateRange())
      .then((response) => {
        if (!active) {
          return;
        }

        setAvailabilityDays(response.schedule);
        setSelectedDate((currentSelectedDate) => {
          if (
            currentSelectedDate &&
            response.schedule.some((day) => day.date === currentSelectedDate)
          ) {
            return currentSelectedDate;
          }
          return getFirstDateWithSlots(response.schedule);
        });
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }

        const message =
          error instanceof Error
            ? error.message
            : "Unable to load cleaner availability.";
        setAvailabilityError(message);
      })
      .finally(() => {
        if (!active) {
          return;
        }
        setAvailabilityLoading(false);
      });

    return () => {
      active = false;
    };
  }, [selectedCleanerId]);

  useEffect(() => {
    const selectedDay = getSelectedDay(availabilityDays, selectedDate);
    if (!selectedDay || selectedDay.slots.length === 0) {
      setStartHour("");
      setEndHour("");
      return;
    }

    const slotHours = selectedDay.slots.map((slot) => slot.hour);
    setStartHour((currentStartHour) => {
      if (slotHours.includes(Number(currentStartHour))) {
        return currentStartHour;
      }
      return String(slotHours[0] ?? "");
    });
  }, [availabilityDays, selectedDate]);

  useEffect(() => {
    const selectedDay = getSelectedDay(availabilityDays, selectedDate);
    if (!selectedDay || !startHour) {
      setEndHour("");
      return;
    }

    const endHourOptions = getContiguousEndHours(
      selectedDay.slots.map((slot) => slot.hour),
      Number(startHour),
    );
    setEndHour((currentEndHour) => {
      if (endHourOptions.includes(Number(currentEndHour))) {
        return currentEndHour;
      }
      return String(endHourOptions[0] ?? "");
    });
  }, [availabilityDays, selectedDate, startHour]);

  const handleInputChange =
    (field: keyof BookingFormState) =>
    (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      setFormState((current) => ({
        ...current,
        [field]: event.target.value,
      }));
      setSubmitError(null);
    };

  const selectedSavedAddress =
    addressMode === "saved"
      ? (savedAddresses.find(
          (address) => address.assignment_id === selectedSavedAddressId,
        ) ?? null)
      : null;
  const manualAddressReady =
    Boolean(formState.addressLine1.trim()) &&
    Boolean(formState.city.trim()) &&
    Boolean(formState.state.trim()) &&
    Boolean(formState.postalCode.trim());
  const savedAddressReady =
    Boolean(selectedSavedAddress?.address_line1.trim()) &&
    Boolean(selectedSavedAddress?.city.trim()) &&
    Boolean(selectedSavedAddress?.state?.trim()) &&
    Boolean(selectedSavedAddress?.postal_code?.trim());
  const isUsingManualAddress =
    !canUseSavedAddresses ||
    addressMode === "new" ||
    savedAddresses.length === 0;
  const getAddressPayload = () => {
    if (addressMode === "saved" && selectedSavedAddress) {
      return {
        addressLine1: selectedSavedAddress.address_line1,
        ...(selectedSavedAddress.address_line2
          ? { addressLine2: selectedSavedAddress.address_line2 }
          : {}),
        city: selectedSavedAddress.city,
        state: selectedSavedAddress.state ?? "",
        postalCode: selectedSavedAddress.postal_code ?? "",
        countryCode: selectedSavedAddress.country_code,
        ...(selectedSavedAddress.formatted
          ? { formatted: selectedSavedAddress.formatted }
          : {}),
        ...(selectedSavedAddress.address_instructions
          ? {
              addressInstructions: selectedSavedAddress.address_instructions,
            }
          : {}),
      };
    }

    return {
      addressLine1: formState.addressLine1.trim(),
      ...(formState.addressLine2.trim()
        ? { addressLine2: formState.addressLine2.trim() }
        : {}),
      city: formState.city.trim(),
      state: formState.state.trim(),
      postalCode: formState.postalCode.trim(),
      countryCode: "US",
      ...(formState.addressInstructions.trim()
        ? {
            addressInstructions: formState.addressInstructions.trim(),
          }
        : {}),
    };
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCleanerId || !selectedDate || !startHour || !endHour) {
      setSubmitError("Choose a cleaner, a date, and a time window first.");
      return;
    }

    if (addressMode === "saved" && !savedAddressReady) {
      setSubmitError(
        "Choose a complete saved address or switch to a new address.",
      );
      return;
    }

    if (isUsingManualAddress && !manualAddressReady) {
      setSubmitError("Add a complete service address before checkout.");
      return;
    }

    setSubmitting(true);
    setSubmitError(null);

    try {
      const result = await restCreateCheckoutSession({
        cleanerId: selectedCleanerId,
        serviceDate: selectedDate,
        startHour: Number(startHour),
        endHour: Number(endHour),
        ...getAddressPayload(),
        ...(formState.notes.trim() ? { notes: formState.notes.trim() } : {}),
      });

      if (!result.checkout_url) {
        throw new Error("Stripe Checkout URL was missing.");
      }

      redirectToUrl(result.checkout_url);
    } catch (error: unknown) {
      const message =
        error instanceof Error ? error.message : "Unable to start checkout.";
      setSubmitError(message);
    } finally {
      setSubmitting(false);
    }
  };

  const selectedCleaner =
    cleaners.find((cleaner) => cleaner.cleaner_id === selectedCleanerId) ??
    null;
  const selectedDay = getSelectedDay(availabilityDays, selectedDate);
  const startHourOptions = selectedDay?.slots.map((slot) => slot.hour) ?? [];
  const endHourOptions =
    selectedDay && startHour
      ? getContiguousEndHours(
          selectedDay.slots.map((slot) => slot.hour),
          Number(startHour),
        )
      : [];
  const durationHours =
    startHour && endHour ? Number(endHour) - Number(startHour) : 0;
  const grossAmountCents =
    selectedCleaner && durationHours > 0
      ? selectedCleaner.hourly_rate_cents * durationHours
      : 0;
  const selectedAddressSummary =
    addressMode === "saved" && selectedSavedAddress
      ? formatSavedAddress(selectedSavedAddress)
      : [
          formState.addressLine1.trim(),
          formState.addressLine2.trim(),
          [
            formState.city.trim(),
            [formState.state.trim(), formState.postalCode.trim()]
              .filter(Boolean)
              .join(" ")
              .trim(),
          ]
            .filter(Boolean)
            .join(", "),
        ]
          .filter(Boolean)
          .join("\n");
  const isCheckoutDisabled =
    submitting ||
    !selectedCleaner ||
    !selectedDay ||
    !startHour ||
    !endHour ||
    !(
      (addressMode === "saved" && savedAddressReady) ||
      (isUsingManualAddress && manualAddressReady)
    );

  return (
    <div className="relative min-h-screen overflow-x-hidden px-4 py-8 text-slate-900 sm:px-6 lg:px-8">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(circle_at_top_left,_rgba(20,100,93,0.12),_transparent_42%),radial-gradient(circle_at_top_right,_rgba(217,119,6,0.12),_transparent_28%)]"
      />

      <main className="relative mx-auto max-w-7xl space-y-6">
        <section className="rounded-[36px] border border-white/90 bg-[rgba(255,252,247,0.94)] p-6 shadow-[0_28px_90px_rgba(15,34,39,0.1)] sm:p-8">
          <p className="text-sm font-semibold uppercase tracking-[0.24em] text-teal-800">
            Booking
          </p>
          <h1 className="mt-4 font-display text-4xl font-semibold tracking-tight text-slate-950 sm:text-5xl">
            Book a cleaner and pay by card.
          </h1>
          <p className="mt-4 max-w-3xl text-base leading-7 text-slate-600">
            Choose a verified cleaner, lock in an open time window, add your
            service address, and continue to Stripe Checkout to confirm the
            booking.
          </p>
        </section>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-6">
            {!isReady || loading ? (
              <section className={panelClasses}>
                <p className="text-sm text-slate-600">
                  Loading available cleaners and your booking profile...
                </p>
              </section>
            ) : null}

            {pageError ? (
              <section className={panelClasses}>
                <ErrorMessage message={pageError} />
              </section>
            ) : null}

            {isReady && !userId ? (
              <section className={panelClasses}>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Sign in to start booking
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Clara ties every booking to a customer account so payment,
                  scheduling, and support all stay attached to one profile.
                </p>
              </section>
            ) : null}

            {isReady && userType === "cleaner" ? (
              <section className={panelClasses}>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  Booking is only available to customers
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Cleaner accounts manage rates, Stripe onboarding,
                  availability, and assigned jobs from the profile area instead.
                </p>
                <Link
                  href="/profile"
                  className="mt-6 inline-flex items-center rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                >
                  Open profile
                </Link>
              </section>
            ) : null}

            {user && user.user_type === "customer" && cleaners.length === 0 ? (
              <section className={panelClasses}>
                <h2 className="text-2xl font-semibold tracking-tight text-slate-950">
                  No cleaners are ready for booking yet
                </h2>
                <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                  Clara only shows verified cleaners with connected Stripe
                  payouts and an hourly rate set. Check back once cleaner
                  onboarding is complete.
                </p>
              </section>
            ) : null}

            {user && user.user_type === "customer" && cleaners.length > 0 ? (
              <form onSubmit={handleSubmit} className="space-y-6">
                <section className={panelClasses}>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                    Step 1
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    Choose your cleaner
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                    Clara only lists verified cleaners whose booking payouts are
                    ready to go.
                  </p>

                  <div className="mt-8 grid gap-4 lg:grid-cols-2">
                    {cleaners.map((cleaner) => {
                      const isSelected =
                        cleaner.cleaner_id === selectedCleanerId;
                      return (
                        <button
                          key={cleaner.cleaner_id}
                          type="button"
                          onClick={() => {
                            setSelectedCleanerId(cleaner.cleaner_id);
                            setSubmitError(null);
                          }}
                          className={`rounded-[28px] border p-5 text-left transition ${
                            isSelected
                              ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_20px_45px_rgba(15,118,110,0.12)]"
                              : "border-stone-200 bg-stone-50/70 hover:border-teal-300 hover:bg-white"
                          }`}
                        >
                          <div className="flex items-start gap-4">
                            <div className="flex h-14 w-14 items-center justify-center rounded-[22px] bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-base font-semibold text-white shadow-[0_16px_35px_rgba(15,118,110,0.18)]">
                              {`${cleaner.first_name[0] ?? ""}${cleaner.last_name[0] ?? ""}`}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center justify-between gap-3">
                                <h3 className="text-xl font-semibold text-slate-950">
                                  {cleaner.first_name} {cleaner.last_name}
                                </h3>
                                <span className="rounded-full border border-stone-200 bg-white px-3 py-1 text-sm font-semibold text-slate-700">
                                  {formatCurrency(
                                    cleaner.hourly_rate_cents,
                                    cleaner.currency,
                                  )}
                                  /hr
                                </span>
                              </div>
                              <p className="mt-3 text-sm leading-6 text-slate-600">
                                {cleaner.bio?.trim() ||
                                  "Verified cleaner ready for direct booking."}
                              </p>
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className={panelClasses}>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                    Step 2
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    Pick a date and time
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                    Select a day with open slots, then choose the start and end
                    time for the visit.
                  </p>

                  {availabilityLoading ? (
                    <div className="mt-8 rounded-[28px] border border-dashed border-stone-200 bg-stone-50 p-5 text-sm text-slate-500">
                      Loading open booking slots...
                    </div>
                  ) : null}

                  {availabilityError ? (
                    <div className="mt-6">
                      <ErrorMessage message={availabilityError} />
                    </div>
                  ) : null}

                  {!availabilityLoading &&
                  !availabilityError &&
                  availabilityDays.length > 0 ? (
                    <>
                      <div className="mt-8 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
                        {availabilityDays.map((day) => {
                          const isSelected = day.date === selectedDate;
                          return (
                            <button
                              key={day.date}
                              type="button"
                              onClick={() => {
                                setSelectedDate(day.date);
                                setSubmitError(null);
                              }}
                              disabled={day.slots.length === 0}
                              className={`rounded-[24px] border px-5 py-4 text-left transition ${
                                day.slots.length === 0
                                  ? "cursor-not-allowed border-stone-200 bg-stone-100 text-slate-400"
                                  : isSelected
                                    ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_18px_40px_rgba(15,118,110,0.1)]"
                                    : "border-stone-200 bg-white hover:border-teal-300 hover:bg-stone-50"
                              }`}
                            >
                              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                                {day.source === "override"
                                  ? "Special hours"
                                  : "Weekly schedule"}
                              </p>
                              <p className="mt-2 text-base font-semibold text-slate-950">
                                {formatDateLabel(day.date)}
                              </p>
                              <p className="mt-2 text-sm text-slate-600">
                                {day.slots.length > 0
                                  ? `${day.slots.length} open hour${day.slots.length === 1 ? "" : "s"}`
                                  : "No open slots"}
                              </p>
                            </button>
                          );
                        })}
                      </div>

                      {selectedDay && selectedDay.slots.length > 0 ? (
                        <div className="mt-8 grid gap-5 md:grid-cols-2">
                          <label className="block">
                            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                              Start time
                            </span>
                            <select
                              value={startHour}
                              onChange={(event) => {
                                setStartHour(event.target.value);
                                setSubmitError(null);
                              }}
                              className={inputClasses}
                            >
                              {startHourOptions.map((hour) => (
                                <option key={hour} value={hour}>
                                  {formatHour(hour)}
                                </option>
                              ))}
                            </select>
                          </label>

                          <label className="block">
                            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                              End time
                            </span>
                            <select
                              value={endHour}
                              onChange={(event) => {
                                setEndHour(event.target.value);
                                setSubmitError(null);
                              }}
                              className={inputClasses}
                            >
                              {endHourOptions.map((hour) => (
                                <option key={hour} value={hour}>
                                  {formatHour(hour)}
                                </option>
                              ))}
                            </select>
                          </label>
                        </div>
                      ) : (
                        <div className="mt-8 rounded-[28px] border border-stone-200 bg-stone-50/70 p-5 text-sm text-slate-600">
                          The selected day does not have any open slots. Choose
                          another date to continue.
                        </div>
                      )}
                    </>
                  ) : null}
                </section>

                <section id="booking-address-section" className={panelClasses}>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                    Step 3
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    Choose the service address
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                    Reuse a saved address from your profile or add a new one for
                    this booking. Clara stores the final address with the job so
                    the cleaner gets the exact visit details after payment
                    clears.
                  </p>

                  {savedAddressesError ? (
                    <div className="mt-6">
                      <ErrorMessage message={savedAddressesError} />
                    </div>
                  ) : null}

                  {canUseSavedAddresses ? (
                    savedAddresses.length > 0 ? (
                      <div className="mt-8 space-y-3">
                        {savedAddresses.map((address) => {
                          const checked =
                            addressMode === "saved" &&
                            address.assignment_id === selectedSavedAddressId;
                          return (
                            <label
                              key={address.assignment_id}
                              className={`flex cursor-pointer gap-4 rounded-[24px] border px-5 py-5 transition ${
                                checked
                                  ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_18px_40px_rgba(15,118,110,0.1)]"
                                  : "border-stone-200 bg-stone-50/70 hover:border-teal-300 hover:bg-white"
                              }`}
                            >
                              <input
                                type="radio"
                                name="service-address"
                                checked={checked}
                                onChange={() => {
                                  setAddressMode("saved");
                                  setSelectedSavedAddressId(
                                    address.assignment_id,
                                  );
                                  setSubmitError(null);
                                }}
                                className="mt-1 h-4 w-4 border-stone-300 text-teal-700 focus:ring-teal-600"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-3">
                                  <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">
                                    {getSavedAddressBadge(address.label)}
                                  </span>
                                  {address.is_default ? (
                                    <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-amber-800">
                                      Default
                                    </span>
                                  ) : null}
                                </div>
                                <p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-700">
                                  {formatSavedAddress(address)}
                                </p>
                                {address.address_instructions ? (
                                  <p className="mt-3 text-sm leading-6 text-slate-500">
                                    {address.address_instructions}
                                  </p>
                                ) : null}
                              </div>
                            </label>
                          );
                        })}

                        <label
                          className={`flex cursor-pointer gap-4 rounded-[24px] border px-5 py-5 transition ${
                            addressMode === "new"
                              ? "border-teal-500 bg-[linear-gradient(180deg,_#f0fdfa_0%,_#ffffff_100%)] shadow-[0_18px_40px_rgba(15,118,110,0.1)]"
                              : "border-stone-200 bg-stone-50/70 hover:border-teal-300 hover:bg-white"
                          }`}
                        >
                          <input
                            type="radio"
                            name="service-address"
                            checked={addressMode === "new"}
                            onChange={() => {
                              setAddressMode("new");
                              setSelectedSavedAddressId(null);
                              setSubmitError(null);
                            }}
                            className="mt-1 h-4 w-4 border-stone-300 text-teal-700 focus:ring-teal-600"
                          />
                          <div>
                            <p className="text-sm font-semibold text-slate-950">
                              Add a new address
                            </p>
                            <p className="mt-2 text-sm leading-6 text-slate-600">
                              Use a one-off service address without changing
                              your saved addresses first.
                            </p>
                          </div>
                        </label>
                      </div>
                    ) : (
                      <div className="mt-8 rounded-[24px] border border-dashed border-stone-200 bg-stone-50 px-4 py-5 text-sm text-slate-500">
                        No saved addresses yet. Add one below for this booking.
                      </div>
                    )
                  ) : null}

                  {isUsingManualAddress ? (
                    <div className="mt-8 border-t border-stone-200 pt-8">
                      <div className="space-y-3">
                        <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                          New address
                        </p>
                        <p className="text-sm leading-6 text-slate-600">
                          Enter the service address for this booking.
                        </p>
                      </div>

                      <div className="mt-6 grid gap-5 sm:grid-cols-2">
                        <label className="block sm:col-span-2">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            Address line 1
                          </span>
                          <input
                            type="text"
                            value={formState.addressLine1}
                            onChange={handleInputChange("addressLine1")}
                            className={inputClasses}
                          />
                        </label>

                        <label className="block sm:col-span-2">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            Address line 2
                          </span>
                          <input
                            type="text"
                            value={formState.addressLine2}
                            onChange={handleInputChange("addressLine2")}
                            className={inputClasses}
                          />
                        </label>

                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            City
                          </span>
                          <input
                            type="text"
                            value={formState.city}
                            onChange={handleInputChange("city")}
                            className={inputClasses}
                          />
                        </label>

                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            State
                          </span>
                          <input
                            type="text"
                            value={formState.state}
                            onChange={handleInputChange("state")}
                            className={inputClasses}
                          />
                        </label>

                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            Postal code
                          </span>
                          <input
                            type="text"
                            value={formState.postalCode}
                            onChange={handleInputChange("postalCode")}
                            className={inputClasses}
                          />
                        </label>

                        <label className="block">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            Country
                          </span>
                          <input
                            type="text"
                            value="United States"
                            readOnly={true}
                            className={`${inputClasses} cursor-not-allowed text-slate-500`}
                          />
                        </label>

                        <label className="block sm:col-span-2">
                          <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                            Entry or parking notes
                          </span>
                          <textarea
                            value={formState.addressInstructions}
                            onChange={handleInputChange("addressInstructions")}
                            rows={3}
                            className={inputClasses}
                          />
                        </label>
                      </div>
                    </div>
                  ) : canUseSavedAddresses ? (
                    <div className="mt-8 rounded-[24px] border border-teal-100 bg-teal-50/60 px-5 py-5 text-sm leading-6 text-slate-700">
                      Using the selected saved address for this booking. Switch
                      to{" "}
                      <span className="font-semibold">Add a new address</span>{" "}
                      if you need a one-off location.
                    </div>
                  ) : null}

                  <div className="mt-8 grid gap-5 border-t border-stone-200 pt-8">
                    <label className="block">
                      <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
                        Booking notes
                      </span>
                      <textarea
                        value={formState.notes}
                        onChange={handleInputChange("notes")}
                        rows={4}
                        className={inputClasses}
                      />
                    </label>
                  </div>
                </section>

                <section className={panelClasses}>
                  <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
                    Step 4
                  </p>
                  <h2 className="mt-3 text-3xl font-semibold tracking-tight text-slate-950">
                    Continue to secure checkout
                  </h2>
                  <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600">
                    Card payments are handled by hosted Stripe Checkout. Clara
                    confirms the booking from the payment webhook, not from the
                    browser redirect.
                  </p>

                  {submitError ? (
                    <div className="mt-6">
                      <ErrorMessage message={submitError} />
                    </div>
                  ) : null}

                  <div className="mt-8 flex flex-wrap items-center gap-3">
                    <button
                      type="submit"
                      disabled={isCheckoutDisabled}
                      className="inline-flex min-w-[16rem] justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      {submitting
                        ? "Opening secure checkout..."
                        : "Continue to secure checkout"}
                    </button>
                    <p className="text-sm text-slate-500">
                      Full payment is collected now. Cleaner payout only starts
                      after the job is marked completed.
                    </p>
                  </div>
                </section>
              </form>
            ) : null}
          </div>

          <aside className="space-y-6">
            {user ? (
              <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
                <div className="flex items-start gap-4">
                  <div className="flex h-16 w-16 items-center justify-center rounded-[24px] bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] text-lg font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)]">
                    {getMonogram(user)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                      Booking account
                    </p>
                    <h2 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                      {getDisplayName(user) || user.email}
                    </h2>
                    <p className="mt-2 truncate text-sm text-slate-600">
                      {user.email}
                    </p>
                    <div className="mt-4 flex flex-wrap gap-3">
                      <Link
                        href="/profile"
                        className="inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-50"
                      >
                        Open profile
                      </Link>
                    </div>
                  </div>
                </div>
              </section>
            ) : null}

            <section className="rounded-[30px] border border-stone-200 bg-[rgba(255,252,247,0.96)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-teal-800">
                Booking summary
              </p>
              <div className="mt-6 space-y-3">
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Cleaner
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    {selectedCleaner
                      ? `${selectedCleaner.first_name} ${selectedCleaner.last_name}`
                      : "Choose a cleaner"}
                  </p>
                </div>
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Visit window
                  </p>
                  <p className="mt-2 text-sm leading-6 text-slate-700">
                    {selectedDay && startHour && endHour
                      ? `${formatDateLabel(selectedDay.date)} · ${formatHour(Number(startHour))} to ${formatHour(Number(endHour))}`
                      : "Choose a date and time"}
                  </p>
                </div>
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Service address
                  </p>
                  <p className="mt-2 whitespace-pre-line text-sm leading-6 text-slate-700">
                    {selectedAddressSummary ||
                      "Choose a saved address or add a new one"}
                  </p>
                </div>
                <div className="rounded-[22px] border border-stone-200 bg-white px-4 py-4">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                    Total
                  </p>
                  <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-950">
                    {selectedCleaner && durationHours > 0
                      ? formatCurrency(
                          grossAmountCents,
                          selectedCleaner.currency,
                        )
                      : formatCurrency(0)}
                  </p>
                  <p className="mt-2 text-sm text-slate-600">
                    {selectedCleaner
                      ? `${formatCurrency(selectedCleaner.hourly_rate_cents, selectedCleaner.currency)} per hour`
                      : "Cleaner rate appears here"}
                  </p>
                </div>
              </div>
            </section>

            <section className="rounded-[30px] border border-amber-200 bg-[linear-gradient(180deg,_#fffaf1_0%,_#fff7ea_100%)] p-6 shadow-[0_22px_60px_rgba(15,34,39,0.08)]">
              <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-700">
                Before checkout
              </p>
              <p className="mt-3 text-lg font-semibold tracking-tight text-slate-950">
                Review the visit window and address carefully.
              </p>
              <p className="mt-3 text-sm leading-6 text-slate-600">
                Clara reserves the selected hours when checkout starts. If the
                session expires, you will need to begin the booking again.
              </p>
            </section>

            <AccountActionCluster
              description={null}
              isReadyOverride={Boolean(user) || isReady}
              logoutRedirectHref="/"
              showProfileLink={false}
              title="Actions"
              userTypeOverride={user?.user_type ?? null}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}
