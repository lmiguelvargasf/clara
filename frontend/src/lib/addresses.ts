import type { RestAddressLabel, RestSavedAddress } from "@/lib/restClient";

export function formatSavedAddressLabel(label: RestAddressLabel): string {
  if (label === "home") {
    return "Home";
  }
  if (label === "work") {
    return "Work";
  }
  return "Other";
}

export function formatSavedAddressLines(address: RestSavedAddress): string {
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

export function sortSavedAddresses(
  addresses: ReadonlyArray<RestSavedAddress>,
): RestSavedAddress[] {
  return [...addresses].sort((left, right) => {
    if (left.is_default === right.is_default) {
      return left.assignment_id - right.assignment_id;
    }
    return left.is_default ? -1 : 1;
  });
}
