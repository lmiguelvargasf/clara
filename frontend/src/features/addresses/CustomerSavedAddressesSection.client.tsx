"use client";

import type { ChangeEvent, FormEvent } from "react";
import { useEffect, useState } from "react";

import { ErrorMessage } from "@/components/ui";
import {
  formatSavedAddressLabel,
  formatSavedAddressLines,
  sortSavedAddresses,
} from "@/lib/addresses";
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

const LABEL = "text-xs font-semibold uppercase tracking-[0.16em] text-muted";
const INPUT =
  "mt-2 block w-full rounded-xl border border-border bg-surface-alt/80 px-4 py-3 text-sm text-foreground outline-none transition focus:border-teal/60 focus:ring-1 focus:ring-teal/30 focus:shadow-[0_0_0_4px_rgba(20,100,93,0.08)] dark:focus:shadow-[0_0_0_4px_rgba(45,212,191,0.08)]";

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
        return { ...address, is_default: false };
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
    <div className="grid gap-4 sm:grid-cols-2">
      <label className="block">
        <span className={LABEL}>Address label</span>
        <select
          value={formState.label}
          onChange={onInputChange("label")}
          className={INPUT}
        >
          <option value="home">Home</option>
          <option value="work">Work</option>
          <option value="other">Other</option>
        </select>
      </label>

      <label className="flex items-end">
        <span className="flex w-full items-center gap-3 rounded-xl border border-border bg-surface-alt/80 px-4 py-3 text-sm text-foreground">
          <input
            type="checkbox"
            checked={formState.isDefault}
            onChange={onInputChange("isDefault")}
            className="h-4 w-4 rounded border-border text-teal focus:ring-teal/30 dark:text-teal-bright"
          />
          Make this the default booking address
        </span>
      </label>

      <label className="block sm:col-span-2">
        <span className={LABEL}>Address line 1</span>
        <input
          type="text"
          value={formState.addressLine1}
          onChange={onInputChange("addressLine1")}
          className={INPUT}
        />
      </label>

      <label className="block sm:col-span-2">
        <span className={LABEL}>Address line 2</span>
        <input
          type="text"
          value={formState.addressLine2}
          onChange={onInputChange("addressLine2")}
          className={INPUT}
        />
      </label>

      <label className="block">
        <span className={LABEL}>City</span>
        <input
          type="text"
          value={formState.city}
          onChange={onInputChange("city")}
          className={INPUT}
        />
      </label>

      <label className="block">
        <span className={LABEL}>State</span>
        <input
          type="text"
          value={formState.state}
          onChange={onInputChange("state")}
          className={INPUT}
        />
      </label>

      <label className="block">
        <span className={LABEL}>Postal code</span>
        <input
          type="text"
          value={formState.postalCode}
          onChange={onInputChange("postalCode")}
          className={INPUT}
        />
      </label>

      <label className="block">
        <span className={LABEL}>Country</span>
        <input
          type="text"
          value="United States"
          readOnly={true}
          className={`${INPUT} cursor-not-allowed opacity-60`}
        />
      </label>

      <label className="block sm:col-span-2">
        <span className={LABEL}>Entry or parking notes</span>
        <textarea
          value={formState.addressInstructions}
          onChange={onInputChange("addressInstructions")}
          rows={3}
          className={INPUT}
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
  const [showAddForm, setShowAddForm] = useState(false);
  const [updatingAssignmentId, setUpdatingAssignmentId] = useState<
    number | null
  >(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError(null);

    restGetMySavedAddresses()
      .then((response) => {
        if (!active) return;
        setAddresses(sortSavedAddresses(response));
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(
          error instanceof Error
            ? error.message
            : "Unable to load saved addresses.",
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const handleCreateInputChange: AddressFormChangeHandler =
    (field) => (event) => {
      const nextValue =
        field === "isDefault"
          ? (event.target as HTMLInputElement).checked
          : event.target.value;
      setFormState((current) => ({ ...current, [field]: nextValue }));
      setSaveError(null);
      setSaveSuccess(null);
      setEditSuccess(null);
      setEditSuccessAssignmentId(null);
    };

  const handleEditInputChange: AddressFormChangeHandler =
    (field) => (event) => {
      const nextValue =
        field === "isDefault"
          ? (event.target as HTMLInputElement).checked
          : event.target.value;
      setEditFormState((current) =>
        current ? { ...current, [field]: nextValue } : current,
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
      setShowAddForm(false);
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
      if (!editFormState) return;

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
    <div className="space-y-4">
      <p className="text-sm text-muted">
        Save the addresses you use most so the booking flow can offer them as
        quick picks.
      </p>

      {loading ? (
        <div className="space-y-3">
          <div className="skeleton h-24 rounded-xl" />
          <div className="skeleton h-24 rounded-xl" />
        </div>
      ) : null}

      {loadError ? (
        <div className="mt-4">
          <ErrorMessage message={loadError} />
        </div>
      ) : null}

      {!loading && !loadError ? (
        <div className="space-y-3">
          {addresses.length > 0 ? (
            addresses.map((address) => {
              const isEditing = editingAssignmentId === address.assignment_id;
              const hasEditSuccess =
                editSuccessAssignmentId === address.assignment_id &&
                editSuccess;

              return (
                <article
                  key={address.assignment_id}
                  className="rounded-xl border border-border bg-surface-alt/60 p-4 transition-all duration-200 hover:border-teal/30"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-full border border-teal/20 bg-teal/10 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-teal dark:border-teal-bright/20 dark:bg-teal-bright/10 dark:text-teal-bright">
                        {formatSavedAddressLabel(address.label)}
                      </span>
                      {address.is_default ? (
                        <span className="rounded-full border border-amber-200/60 bg-amber-50/60 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-400">
                          Default
                        </span>
                      ) : null}
                    </div>

                    {!isEditing ? (
                      <button
                        type="button"
                        onClick={() => handleEditStart(address)}
                        className="inline-flex items-center rounded-lg border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-foreground transition hover:border-teal/40 hover:bg-surface-alt"
                      >
                        Edit
                      </button>
                    ) : null}
                  </div>

                  {isEditing && editFormState ? (
                    <form
                      onSubmit={handleEditSubmit(address.assignment_id)}
                      className="mt-5 border-t border-border pt-5"
                    >
                      <AddressFormFields
                        formState={editFormState}
                        onInputChange={handleEditInputChange}
                      />

                      {editError ? (
                        <div className="mt-5">
                          <ErrorMessage message={editError} />
                        </div>
                      ) : null}

                      <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-border pt-5">
                        <button
                          type="submit"
                          disabled={
                            updatingAssignmentId === address.assignment_id
                          }
                          className="inline-flex justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-2.5 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {updatingAssignmentId === address.assignment_id
                            ? "Saving..."
                            : "Save changes"}
                        </button>
                        <button
                          type="button"
                          onClick={handleEditCancel}
                          className="inline-flex justify-center rounded-xl border border-border bg-surface px-5 py-2.5 text-sm font-semibold text-foreground transition hover:bg-surface-alt"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  ) : (
                    <>
                      <p className="mt-3 whitespace-pre-line text-sm leading-6 text-foreground">
                        {formatSavedAddressLines(address)}
                      </p>
                      {address.address_instructions ? (
                        <p className="mt-1.5 text-sm leading-6 text-muted">
                          {address.address_instructions}
                        </p>
                      ) : null}
                      {hasEditSuccess ? (
                        <p className="mt-3 text-sm font-medium text-teal dark:text-teal-bright">
                          {editSuccess}
                        </p>
                      ) : null}
                    </>
                  )}
                </article>
              );
            })
          ) : (
            <div className="rounded-xl border border-dashed border-border bg-surface-alt/60 px-4 py-5 text-center text-sm text-muted">
              No saved addresses yet. Add one so checkout can reuse it.
            </div>
          )}
        </div>
      ) : null}

      {saveSuccess ? (
        <p className="text-sm font-medium text-teal dark:text-teal-bright">
          {saveSuccess}
        </p>
      ) : null}

      {showAddForm ? (
        <form
          onSubmit={handleSubmit}
          className="rounded-xl border border-border bg-surface-alt/60 p-4"
        >
          <div className="flex items-center justify-between">
            <p className="text-sm font-semibold text-foreground">New address</p>
            <button
              type="button"
              onClick={() => {
                setShowAddForm(false);
                setFormState(initialFormState);
                setSaveError(null);
              }}
              className="text-xs font-medium text-muted transition hover:text-foreground"
            >
              Cancel
            </button>
          </div>

          <div className="mt-4">
            <AddressFormFields
              formState={formState}
              onInputChange={handleCreateInputChange}
            />
          </div>

          {saveError ? (
            <div className="mt-4">
              <ErrorMessage message={saveError} />
            </div>
          ) : null}

          <div className="mt-4 border-t border-border pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex justify-center rounded-xl bg-linear-to-r from-teal-light to-teal-bright px-5 py-2.5 text-sm font-semibold text-white shadow-[0_14px_30px_rgba(15,118,110,0.18)] transition-all duration-200 hover:-translate-y-0.5 hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving ? "Saving..." : "Save address"}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          onClick={() => {
            setShowAddForm(true);
            setSaveSuccess(null);
          }}
          className="inline-flex items-center gap-2 rounded-xl border border-dashed border-border px-4 py-2.5 text-sm font-medium text-muted transition hover:border-teal/40 hover:text-foreground"
        >
          <svg
            aria-hidden="true"
            viewBox="0 0 20 20"
            fill="currentColor"
            className="h-4 w-4"
          >
            <path d="M10.75 4.75a.75.75 0 00-1.5 0v4.5h-4.5a.75.75 0 000 1.5h4.5v4.5a.75.75 0 001.5 0v-4.5h4.5a.75.75 0 000-1.5h-4.5v-4.5z" />
          </svg>
          Add address
        </button>
      )}
    </div>
  );
}
