import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import ProfileSidebar from "@/features/onboarding/ProfileSidebar";
import type { OnboardingProfile } from "@/features/onboarding/types";

const completeProfile: OnboardingProfile = {
  first_name: "Jane",
  last_name: "Doe",
  email: "jane@example.com",
  phone: "+15555550123",
};

function renderSidebar(
  profile: OnboardingProfile = completeProfile,
  options?: { showGuidedField?: boolean },
) {
  const onSubmitAccount = vi.fn();
  const rendered = render(
    <ProfileSidebar
      profile={profile}
      isSubmitting={false}
      onSubmitAccount={onSubmitAccount}
      showGuidedField={options?.showGuidedField}
    />,
  );
  return { onSubmitAccount, ...rendered };
}

test("keeps create account disabled until required profile fields are complete", async () => {
  const { rerender } = renderSidebar({});

  const createButton = screen.getByRole("button", { name: /Create account/i });
  expect(createButton).toBeDisabled();
  expect(screen.queryByLabelText(/First name/i)).not.toBeInTheDocument();

  rerender(
    <ProfileSidebar
      profile={completeProfile}
      isSubmitting={false}
      onSubmitAccount={vi.fn()}
    />,
  );

  await waitFor(() => {
    expect(createButton).toBeEnabled();
  });
});

test("reveals the first field when guided onboarding starts", () => {
  renderSidebar({}, { showGuidedField: true });

  expect(screen.getByLabelText(/First name/i)).toBeInTheDocument();
});

test("shows the next missing required field for immediate feedback", async () => {
  renderSidebar({
    first_name: "Jane",
    last_name: "Doe",
    email: "jane@example.com",
  });

  expect(screen.getByLabelText(/Phone/i)).toBeInTheDocument();
  expect(screen.getByLabelText(/Phone/i)).toHaveValue("");
  expect(screen.getByLabelText(/First name/i)).toHaveValue("Jane");
});

test("shows completion in button and field-specific input attributes when profile has values", async () => {
  renderSidebar(completeProfile);

  await waitFor(() => {
    const createButton = screen.getByRole("button", {
      name: /Create account/i,
    });
    expect(createButton).toHaveTextContent("Create account");
    expect(createButton).not.toHaveTextContent("/");
  });

  expect(screen.getByLabelText(/First name/i)).toHaveAttribute(
    "autocomplete",
    "given-name",
  );
  expect(screen.getByLabelText(/Last name/i)).toHaveAttribute(
    "autocomplete",
    "family-name",
  );
  expect(screen.getByLabelText(/Email/i)).toHaveAttribute("type", "email");
  expect(screen.getByLabelText(/Email/i)).toHaveAttribute("inputmode", "email");
  expect(screen.getByLabelText(/Phone/i)).toHaveAttribute("type", "tel");
  expect(screen.getByLabelText(/Phone/i)).toHaveAttribute("inputmode", "tel");
  expect(screen.getByLabelText(/Phone/i)).toHaveValue("(555) 555-0123");
});

test("caps phone input at 10 digits when the number has no country code", async () => {
  renderSidebar(completeProfile);

  const phoneInput = await waitFor(() => screen.getByLabelText(/Phone/i));
  fireEvent.change(phoneInput, { target: { value: "22345678901" } });

  expect(phoneInput).toHaveValue("(223) 456-7890");
});

test("drops a leading US country code when pasting an E.164 phone number", async () => {
  renderSidebar(completeProfile);

  const phoneInput = await waitFor(() => screen.getByLabelText(/Phone/i));
  fireEvent.change(phoneInput, { target: { value: "+1 (415) 555-1212" } });

  expect(phoneInput).toHaveValue("(415) 555-1212");
});

test("validates password inputs and submits trimmed password values", async () => {
  const { onSubmitAccount } = renderSidebar();

  const createButton = screen.getByRole("button", { name: /Create account/i });
  await waitFor(() => {
    expect(createButton).toBeEnabled();
  });

  fireEvent.click(createButton);
  expect(screen.getByText("Please enter a password.")).toBeInTheDocument();

  const [passwordInput, confirmPasswordInput] =
    screen.getAllByLabelText(/password/i);

  fireEvent.change(passwordInput, { target: { value: "a" } });
  fireEvent.change(confirmPasswordInput, { target: { value: "a" } });
  fireEvent.click(createButton);
  expect(
    screen.getByText("Password does not meet all requirements."),
  ).toBeInTheDocument();

  fireEvent.change(passwordInput, { target: { value: "Password123!" } });
  fireEvent.change(confirmPasswordInput, { target: { value: "Password321!" } });
  fireEvent.click(createButton);
  expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();

  fireEvent.change(passwordInput, { target: { value: "  Password123!  " } });
  fireEvent.change(confirmPasswordInput, { target: { value: "Password123!" } });
  fireEvent.click(createButton);

  expect(onSubmitAccount).toHaveBeenCalledTimes(1);
  expect(onSubmitAccount).toHaveBeenCalledWith(
    "Password123!",
    "Password123!",
    completeProfile,
  );
  expect(screen.queryByText("Passwords do not match.")).not.toBeInTheDocument();
});

test("clears confirm-password mismatch when the password is corrected", async () => {
  renderSidebar();

  const createButton = screen.getByRole("button", { name: /Create account/i });
  await waitFor(() => {
    expect(createButton).toBeEnabled();
  });

  const [passwordInput, confirmPasswordInput] =
    screen.getAllByLabelText(/password/i);

  fireEvent.change(passwordInput, { target: { value: "Password123!" } });
  fireEvent.change(confirmPasswordInput, { target: { value: "Password321!" } });
  fireEvent.click(createButton);

  expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();

  fireEvent.change(passwordInput, { target: { value: "Password321!" } });

  await waitFor(() => {
    expect(
      screen.queryByText("Passwords do not match."),
    ).not.toBeInTheDocument();
  });
});

test("associates the confirm-password error with the input", async () => {
  renderSidebar();

  const createButton = screen.getByRole("button", { name: /Create account/i });
  await waitFor(() => {
    expect(createButton).toBeEnabled();
  });

  const [passwordInput, confirmPasswordInput] =
    screen.getAllByLabelText(/password/i);
  fireEvent.change(passwordInput, { target: { value: "Password123!" } });
  fireEvent.change(confirmPasswordInput, { target: { value: "Password321!" } });
  fireEvent.click(createButton);

  const error = screen.getByText("Passwords do not match.");
  expect(confirmPasswordInput).toHaveAttribute("aria-invalid", "true");
  expect(confirmPasswordInput).toHaveAttribute(
    "aria-describedby",
    "onboarding-confirm-password-error",
  );
  expect(error).toHaveAttribute("id", "onboarding-confirm-password-error");
  expect(error).toHaveAttribute("role", "alert");
});

test("preserves dirty fields when AI echoes the same value", async () => {
  const onSubmitAccount = vi.fn();
  const { rerender } = render(
    <ProfileSidebar
      profile={completeProfile}
      isSubmitting={false}
      onSubmitAccount={onSubmitAccount}
    />,
  );

  const firstNameInput = await waitFor(() => {
    const input = screen.getByLabelText(/First name/i);
    expect(input).toHaveValue("Jane");
    return input;
  });

  fireEvent.change(firstNameInput, { target: { value: "Janet" } });

  rerender(
    <ProfileSidebar
      profile={{
        ...completeProfile,
        last_name: "Stone",
        email: "stone@example.com",
      }}
      isSubmitting={false}
      onSubmitAccount={onSubmitAccount}
    />,
  );

  const lastNameInput = screen.getByLabelText(/Last name/i);
  const emailInput = screen.getByLabelText(/Email/i);
  await waitFor(() => {
    expect(lastNameInput).toHaveValue("Stone");
    expect(emailInput).toHaveValue("stone@example.com");
  });
  expect(firstNameInput).toHaveValue("Janet");
});

test("applies AI voice corrections even when the field was manually edited", async () => {
  const onSubmitAccount = vi.fn();
  const { rerender } = render(
    <ProfileSidebar
      profile={{
        first_name: "Alise",
        last_name: "Doe",
        email: "a@b.com",
        phone: "+1555",
      }}
      isSubmitting={false}
      onSubmitAccount={onSubmitAccount}
    />,
  );

  const firstNameInput = await waitFor(() => {
    const input = screen.getByLabelText(/First name/i);
    expect(input).toHaveValue("Alise");
    return input;
  });

  fireEvent.change(firstNameInput, { target: { value: "Alice" } });
  expect(firstNameInput).toHaveValue("Alice");

  rerender(
    <ProfileSidebar
      profile={{
        first_name: "Alice Smith",
        last_name: "Doe",
        email: "a@b.com",
        phone: "+1555",
      }}
      isSubmitting={false}
      onSubmitAccount={onSubmitAccount}
    />,
  );

  await waitFor(() => {
    expect(firstNameInput).toHaveValue("Alice Smith");
  });
});
