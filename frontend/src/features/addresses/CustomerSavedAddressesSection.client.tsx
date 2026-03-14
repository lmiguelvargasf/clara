"use client";

import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import {
  type RestAddressLabel,
  type RestSavedAddress,
  restCreateMySavedAddress,
  restGetMySavedAddresses,
  restUpdateMySavedAddress,
} from "@/lib/restClient";

type AddressFormState = {
  addressInstructions: string;
  addressLine1: string;
  addressLine2: string;
  city: string;
  isDefault: boolean;
  label: RestAddressLabel;
  postalCode: string;
  state: string;
};

type AddressFormField = keyof AddressFormState;
type AddressFormChangeHandler = (
  field: AddressFormField,
) => (
  event: ChangeEvent<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >,
) => void;

const panelClasses =
  "rounded-[28px] border border-stone-200 bg-white p-5 shadow-[0_20px_55px_rgba(15,34,39,0.08)] sm:rounded-[32px] sm:p-8";
const inputClasses = [
  "mt-2 block w-full rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3",
  "text-sm text-slate-900 shadow-[0_10px_25px_rgba(15,34,39,0.04)] outline-none",
  "transition focus:border-teal-600 focus:bg-white",
].join(" ");

const initialFormState: AddressFormState = {
  addressInstructions: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  isDefault: false,
  label: "home",
  postalCode: "",
  state: "",
};

function formatAddressLabel(label: RestAddressLabel): string {
  if (label === "home") {
    return "Home";
  }
  if (label === "work") {
    return "Work";
  }
  return "Other";
}

function formatAddressLines(address: RestSavedAddress): string {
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

function buildAddressFormState(address: RestSavedAddress): AddressFormState {
  return {
    addressInstructions: address.address_instructions ?? "",
    addressLine1: address.address_line1,
    addressLine2: address.address_line2 ?? "",
    city: address.city,
    isDefault: address.is_default,
    label: address.label,
    postalCode: address.postal_code ?? "",
    state: address.state ?? "",
  };
}

function mergeUpdatedAddress(
  addresses: ReadonlyArray<RestSavedAddress>,
  updatedAddress: RestSavedAddress,
): RestSavedAddress[] {
  return sortSavedAddresses(
    addresses.map((address) => {
      if (address.assignment_id === updatedAddress.assignment_id) {
        return updatedAddress;
      }
      if (updatedAddress.is_default) {
        return {
          ...address,
          is_default: false,
        };
      }
      return address;
    }),
  );
}

type AddressFormFieldsProps = {
  formState: AddressFormState;
  onInputChange: AddressFormChangeHandler;
};

function AddressFormFields({
  formState,
  onInputChange,
}: Readonly<AddressFormFieldsProps>) {
  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <label className="block">
        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
          Address label
        </span>
        <select
          value={formState.label}
          onChange={onInputChange("label")}
          className={inputClasses}
        >
          <option value="home">Home</option>
          <option value="work">Work</option>
          <option value="other">Other</option>
        </select>
      </label>

      <label className="flex items-end">
        <span className="flex w-full items-center gap-3 rounded-2xl border border-stone-200 bg-stone-50/70 px-4 py-3 text-sm text-slate-700 shadow-[0_10px_25px_rgba(15,34,39,0.04)]">
          <input
            type="checkbox"
            checked={formState.isDefault}
            onChange={onInputChange("isDefault")}
            className="h-4 w-4 rounded border-stone-300 text-teal-700 focus:ring-teal-600"
          />
          Make this the default booking address
        </span>
      </label>

      <label className="block sm:col-span-2">
        <span className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
          Address line 1
        </span>
        <input
          type="text"
          value={formState.addressLine1}
          onChange={onInputChange("addressLine1")}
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
          onChange={onInputChange("addressLine2")}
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
          onChange={onInputChange("city")}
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
          onChange={onInputChange("state")}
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
          onChange={onInputChange("postalCode")}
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
          onChange={onInputChange("addressInstructions")}
          rows={3}
          className={inputClasses}
        />
      </label>
    </div>
  );
}

export default function CustomerSavedAddressesSection() {
  const [addresses, setAddresses] = useState<RestSavedAddress[]>([]);
  const [formState, setFormState] =
    useState<AddressFormState>(initialFormState);
  const [editingAssignmentId, setEditingAssignmentId] = useState<number | null>(
    null,
  );
  const [editFormState, setEditFormState] = useState<AddressFormState | null>(
    null,
  );
  const [editError, setEditError] = useState<string | null>(null);
  const [editSuccess, setEditSuccess] = useState<string | null>(null);
  const [editSuccessAssignmentId, setEditSuccessAssignmentId] = useState<
    number | null
  >(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [updatingAssignmentId, setUpdatingAssignmentId] = useState<
    number | null
  >(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    restGetMySavedAddresses()
      .then((response) => {
        if (!active) {
          return;
        }
        setAddresses(sortSavedAddresses(response));
      })
      .catch((error: unknown) => {
        if (!active) {
          return;
        }
        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load saved addresses.",
        );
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
  }, []);

  const handleCreateInputChange: AddressFormChangeHandler =
    (field) =>
    (
      event: ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      const nextValue =
        field === "isDefault"
          ? (event.target as HTMLInputElement).checked
          : event.target.value;
      setFormState((current) => ({
        ...current,
        [field]: nextValue,
      }));
      setSaveError(null);
      setSaveSuccess(null);
      setEditSuccess(null);
      setEditSuccessAssignmentId(null);
    };

  const handleEditInputChange: AddressFormChangeHandler =
    (field) =>
    (
      event: ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => {
      const nextValue =
        field === "isDefault"
          ? (event.target as HTMLInputElement).checked
          : event.target.value;
      setEditFormState((current) =>
        current
          ? {
              ...current,
              [field]: nextValue,
            }
          : current,
      );
      setEditError(null);
      setEditSuccess(null);
      setEditSuccessAssignmentId(null);
    };

  const handleEditStart = (address: RestSavedAddress) => {
    setEditingAssignmentId(address.assignment_id);
    setEditFormState(buildAddressFormState(address));
    setEditError(null);
    setEditSuccess(null);
    setEditSuccessAssignmentId(null);
    setSaveError(null);
    setSaveSuccess(null);
  };

  const handleEditCancel = () => {
    setEditingAssignmentId(null);
    setEditFormState(null);
    setEditError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(null);
    setEditSuccess(null);
    setEditSuccessAssignmentId(null);

    try {
      const createdAddress = await restCreateMySavedAddress({
        label: formState.label,
        addressLine1: formState.addressLine1.trim(),
        ...(formState.addressLine2.trim()
          ? { addressLine2: formState.addressLine2.trim() }
          : {}),
        city: formState.city.trim(),
        state: formState.state.trim(),
        postalCode: formState.postalCode.trim(),
        countryCode: "US",
        ...(formState.addressInstructions.trim()
          ? { addressInstructions: formState.addressInstructions.trim() }
          : {}),
        isDefault: formState.isDefault,
      });

      setAddresses((current) =>
        sortSavedAddresses(
          createdAddress.is_default
            ? [
                createdAddress,
                ...current.map((address) => ({
                  ...address,
                  is_default: false,
                })),
              ]
            : [...current, createdAddress],
        ),
      );
      setFormState(initialFormState);
      setSaveSuccess("Address saved.");
    } catch (error: unknown) {
      setSaveError(
        error instanceof Error ? error.message : "Unable to save address.",
      );
    } finally {
      setSaving(false);
    }
  };

  const handleEditSubmit =
    (assignmentId: number) => async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!editFormState) {
        return;
      }

      setUpdatingAssignmentId(assignmentId);
      setEditError(null);
      setEditSuccess(null);
      setEditSuccessAssignmentId(null);

      try {
        const updatedAddress = await restUpdateMySavedAddress({
          assignmentId,
          label: editFormState.label,
          addressLine1: editFormState.addressLine1.trim(),
          ...(editFormState.addressLine2.trim()
            ? { addressLine2: editFormState.addressLine2.trim() }
            : {}),
          city: editFormState.city.trim(),
          state: editFormState.state.trim(),
          postalCode: editFormState.postalCode.trim(),
          countryCode: "US",
          ...(editFormState.addressInstructions.trim()
            ? {
                addressInstructions: editFormState.addressInstructions.trim(),
              }
            : {}),
          isDefault: editFormState.isDefault,
        });

        setAddresses((current) => mergeUpdatedAddress(current, updatedAddress));
        setEditingAssignmentId(null);
        setEditFormState(null);
        setEditSuccess("Address updated.");
        setEditSuccessAssignmentId(updatedAddress.assignment_id);
      } catch (error: unknown) {
        setEditError(
          error instanceof Error ? error.message : "Unable to update address.",
        );
      } finally {
        setUpdatingAssignmentId(null);
      }
    };

  return (
    <section className={panelClasses}>
      <div className="space-y-3">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-teal-800">
          Saved addresses
        </p>
        <h2 className="text-2xl font-semibold tracking-tight text-slate-950 sm:text-3xl">
          Keep a booking-ready address on file
        </h2>
        <p className="max-w-2xl text-sm leading-6 text-slate-600">
          Save the addresses you use most so the booking flow can offer them as
          quick picks later.
        </p>
      </div>

      {loading ? (
        <div className="mt-8 rounded-[24px] border border-dashed border-stone-200 bg-stone-50 px-4 py-5 text-sm text-slate-500">
          Loading saved addresses...
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-6">
          <ErrorMessage message={loadError} />
        </div>
      ) : null}

      {!loading && !loadError ? (
        <div className="mt-8 space-y-3">
          {addresses.length > 0 ? (
            addresses.map((address) => {
              const isEditing = editingAssignmentId === address.assignment_id;
              const hasEditSuccess =
                editSuccessAssignmentId === address.assignment_id &&
                editSuccess;

              return (
                <article
                  key={address.assignment_id}
                  className="rounded-[24px] border border-stone-200 bg-stone-50/70 px-5 py-5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                      <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">
                        {formatAddressLabel(address.label)}
                      </span>
                      {address.is_default ? (
                        <span className="rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-semibold uppercase tracking-[0.16em] text-amber-800">
                          Default
                        </span>
                      ) : null}
                    </div>

                    {!isEditing ? (
                      <button
                        type="button"
                        onClick={() => {
                          handleEditStart(address);
                        }}
                        className="inline-flex items-center rounded-full border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-stone-100"
                      >
                        Edit address
                      </button>
                    ) : null}
                  </div>

                  {isEditing && editFormState ? (
                    <form
                      onSubmit={handleEditSubmit(address.assignment_id)}
                      className="mt-6 border-t border-stone-200 pt-6"
                    >
                      <AddressFormFields
                        formState={editFormState}
                        onInputChange={handleEditInputChange}
                      />

                      {editError ? (
                        <div className="mt-6">
                          <ErrorMessage message={editError} />
                        </div>
                      ) : null}

                      <div className="mt-8 flex flex-col gap-3 border-t border-stone-200 pt-8 sm:flex-row sm:flex-wrap sm:items-center">
                        <button
                          type="submit"
                          disabled={
                            updatingAssignmentId === address.assignment_id
                          }
                          className="inline-flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[14rem]"
                        >
                          {updatingAssignmentId === address.assignment_id
                            ? "Saving changes..."
                            : "Save changes"}
                        </button>
                        <button
                          type="button"
                          onClick={handleEditCancel}
                          className="inline-flex w-full justify-center rounded-full border border-stone-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 transition hover:bg-stone-100 sm:w-auto"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="mt-4 whitespace-pre-line text-sm leading-6 text-slate-700">
                        {formatAddressLines(address)}
                      </p>
                      {address.address_instructions ? (
                        <p className="mt-3 text-sm leading-6 text-slate-500">
                          {address.address_instructions}
                        </p>
                      ) : null}
                      {hasEditSuccess ? (
                        <p className="mt-4 text-sm font-medium text-teal-700">
                          {editSuccess}
                        </p>
                      ) : null}
                    </>
                  )}
                </article>
              );
            })
          ) : (
            <div className="rounded-[24px] border border-dashed border-stone-200 bg-stone-50 px-4 py-5 text-sm text-slate-500">
              No saved addresses yet. Add one now so checkout can reuse it
              later.
            </div>
          )}
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="mt-8 border-t border-stone-200 pt-8"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">
              Add address
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-600">
              Later, booking can prefill from the addresses you save here.
            </p>
          </div>
        </div>

        <div className="mt-6">
          <AddressFormFields
            formState={formState}
            onInputChange={handleCreateInputChange}
          />
        </div>

        {saveError ? (
          <div className="mt-6">
            <ErrorMessage message={saveError} />
          </div>
        ) : null}

        {saveSuccess ? (
          <p className="mt-6 text-sm font-medium text-teal-700">
            {saveSuccess}
          </p>
        ) : null}

        <div className="mt-8 flex flex-col gap-3 border-t border-stone-200 pt-8 sm:flex-row sm:items-center sm:flex-wrap">
          <button
            type="submit"
            disabled={saving}
            className="inline-flex w-full justify-center rounded-full bg-[linear-gradient(135deg,_#0f766e_0%,_#1d8f84_100%)] px-5 py-3 text-sm font-semibold text-white shadow-[0_18px_40px_rgba(15,118,110,0.24)] transition hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto sm:min-w-[14rem]"
          >
            {saving ? "Saving address..." : "Save address"}
          </button>
          <p className="min-w-0 text-sm leading-6 text-slate-500">
            Your first saved address becomes the default automatically.
          </p>
        </div>
      </form>
    </section>
  );
}
