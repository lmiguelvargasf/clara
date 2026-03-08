import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import CleanerAvailabilitySection from "@/features/availability/CleanerAvailabilitySection.client";
import {
  restGetAvailabilityDisplay,
  restGetMyAvailabilityOverrides,
  restGetMyWeeklyAvailability,
  restUpsertMyAvailabilityOverride,
  restUpsertMyWeeklyAvailability,
} from "@/lib/restClient";

vi.mock("@/lib/restClient", async () => {
  const actual =
    await vi.importActual<typeof import("@/lib/restClient")>(
      "@/lib/restClient",
    );
  return {
    ...actual,
    restDeleteMyAvailabilityOverride: vi.fn(),
    restGetAvailabilityDisplay: vi.fn(),
    restGetMyAvailabilityOverrides: vi.fn(),
    restGetMyWeeklyAvailability: vi.fn(),
    restUpsertMyAvailabilityOverride: vi.fn(),
    restUpsertMyWeeklyAvailability: vi.fn(),
  };
});

const mockedRestGetAvailabilityDisplay = vi.mocked(restGetAvailabilityDisplay);
const mockedRestGetMyAvailabilityOverrides = vi.mocked(
  restGetMyAvailabilityOverrides,
);
const mockedRestGetMyWeeklyAvailability = vi.mocked(
  restGetMyWeeklyAvailability,
);
const mockedRestUpsertMyAvailabilityOverride = vi.mocked(
  restUpsertMyAvailabilityOverride,
);
const mockedRestUpsertMyWeeklyAvailability = vi.mocked(
  restUpsertMyWeeklyAvailability,
);

function buildWeeklyResponse() {
  return [
    {
      day_name: "Monday",
      day_of_week: 1,
      end_hour: 17,
      is_active: true,
      start_hour: 9,
    },
    {
      day_name: "Tuesday",
      day_of_week: 2,
      end_hour: null,
      is_active: false,
      start_hour: null,
    },
    {
      day_name: "Wednesday",
      day_of_week: 3,
      end_hour: null,
      is_active: false,
      start_hour: null,
    },
    {
      day_name: "Thursday",
      day_of_week: 4,
      end_hour: null,
      is_active: false,
      start_hour: null,
    },
    {
      day_name: "Friday",
      day_of_week: 5,
      end_hour: null,
      is_active: false,
      start_hour: null,
    },
    {
      day_name: "Saturday",
      day_of_week: 6,
      end_hour: null,
      is_active: false,
      start_hour: null,
    },
    {
      day_name: "Sunday",
      day_of_week: 0,
      end_hour: null,
      is_active: false,
      start_hour: null,
    },
  ];
}

function buildDisplayResponse() {
  return {
    cleaner_id: 12,
    schedule: [
      {
        date: "2026-03-09",
        day_name: "Monday",
        end_hour: 17,
        is_working: true,
        slots: [{ hour: 9, label: "9:00 AM" }],
        source: "weekly" as const,
        start_hour: 9,
      },
      {
        date: "2026-03-10",
        day_name: "Tuesday",
        end_hour: null,
        is_working: false,
        slots: [],
        source: "weekly" as const,
        start_hour: null,
      },
      {
        date: "2026-03-11",
        day_name: "Wednesday",
        end_hour: null,
        is_working: false,
        slots: [],
        source: "weekly" as const,
        start_hour: null,
      },
      {
        date: "2026-03-12",
        day_name: "Thursday",
        end_hour: null,
        is_working: false,
        slots: [],
        source: "weekly" as const,
        start_hour: null,
      },
      {
        date: "2026-03-13",
        day_name: "Friday",
        end_hour: null,
        is_working: false,
        slots: [],
        source: "override" as const,
        start_hour: null,
      },
      {
        date: "2026-03-14",
        day_name: "Saturday",
        end_hour: null,
        is_working: false,
        slots: [],
        source: "weekly" as const,
        start_hour: null,
      },
      {
        date: "2026-03-15",
        day_name: "Sunday",
        end_hour: null,
        is_working: false,
        slots: [],
        source: "weekly" as const,
        start_hour: null,
      },
    ],
  };
}

beforeEach(() => {
  mockedRestGetAvailabilityDisplay.mockReset();
  mockedRestGetMyAvailabilityOverrides.mockReset();
  mockedRestGetMyWeeklyAvailability.mockReset();
  mockedRestUpsertMyAvailabilityOverride.mockReset();
  mockedRestUpsertMyWeeklyAvailability.mockReset();
});

test("renders weekly defaults and upcoming overrides", async () => {
  mockedRestGetMyWeeklyAvailability.mockResolvedValue(buildWeeklyResponse());
  mockedRestGetMyAvailabilityOverrides.mockResolvedValue([
    {
      date: "2026-03-13",
      day_name: "Friday",
      end_hour: null,
      id: 5,
      is_working: false,
      start_hour: null,
    },
  ]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(buildDisplayResponse());

  render(<CleanerAvailabilitySection cleanerProfileId={12} />);

  await screen.findByText("Set your working hours");
  expect(screen.getByText("Monday")).toBeInTheDocument();
  expect(screen.getByText("9:00 AM to 5:00 PM")).toBeInTheDocument();

  fireEvent.click(
    screen.getByRole("button", { name: "Exceptions & overrides" }),
  );

  expect(await screen.findByText("Upcoming exceptions")).toBeInTheDocument();
  expect(screen.getByText("Friday, March 13")).toBeInTheDocument();
  expect(screen.getByText("Off")).toBeInTheDocument();
});

test("renders an end hour of 24 as midnight", async () => {
  const weeklyResponse = buildWeeklyResponse().map((day) =>
    day.day_of_week === 1 ? { ...day, end_hour: 24 } : day,
  );
  mockedRestGetMyWeeklyAvailability.mockResolvedValue(weeklyResponse);
  mockedRestGetMyAvailabilityOverrides.mockResolvedValue([]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(buildDisplayResponse());

  render(<CleanerAvailabilitySection cleanerProfileId={12} />);

  await screen.findByText("Set your working hours");
  expect(screen.getByText("9:00 AM to Midnight")).toBeInTheDocument();
});

test("saves the weekly schedule with whole-hour payloads", async () => {
  mockedRestGetMyWeeklyAvailability.mockResolvedValue(buildWeeklyResponse());
  mockedRestGetMyAvailabilityOverrides.mockResolvedValue([]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(buildDisplayResponse());
  mockedRestUpsertMyWeeklyAvailability.mockResolvedValue(buildWeeklyResponse());

  render(<CleanerAvailabilitySection cleanerProfileId={12} />);

  await screen.findByText("Set your working hours");

  fireEvent.click(screen.getAllByRole("checkbox")[1]);
  fireEvent.click(screen.getByRole("button", { name: "Save weekly schedule" }));

  await waitFor(() => {
    expect(mockedRestUpsertMyWeeklyAvailability).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          dayOfWeek: 2,
          endHour: 17,
          isActive: true,
          startHour: 9,
        }),
      ]),
    );
  });
});

test("creates a special-hours override", async () => {
  mockedRestGetMyWeeklyAvailability.mockResolvedValue(buildWeeklyResponse());
  mockedRestGetMyAvailabilityOverrides
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce([
      {
        date: "2026-03-15",
        day_name: "Sunday",
        end_hour: 17,
        id: 9,
        is_working: true,
        start_hour: 9,
      },
    ]);
  mockedRestGetAvailabilityDisplay.mockResolvedValue(buildDisplayResponse());
  mockedRestUpsertMyAvailabilityOverride.mockResolvedValue({
    date: "2026-03-15",
    day_name: "Sunday",
    end_hour: 17,
    id: 9,
    is_working: true,
    start_hour: 9,
  });

  render(<CleanerAvailabilitySection cleanerProfileId={12} />);

  await screen.findByText("Set your working hours");
  fireEvent.click(
    screen.getByRole("button", { name: "Exceptions & overrides" }),
  );

  fireEvent.change(screen.getByLabelText("Date"), {
    target: { value: "2026-03-15" },
  });
  fireEvent.click(
    screen.getByRole("button", { name: "I am working special hours" }),
  );
  fireEvent.click(screen.getByRole("button", { name: "Save exception" }));

  await waitFor(() => {
    expect(mockedRestUpsertMyAvailabilityOverride).toHaveBeenCalledWith({
      date: "2026-03-15",
      endHour: 17,
      isWorking: true,
      startHour: 9,
    });
  });
});
