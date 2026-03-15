import { fireEvent, render, screen, waitFor } from "@testing-library/react";

import CleaningEstimator from "@/features/cleaning-estimator/CleaningEstimator.client";
import {
  CleaningEstimateRequestError,
  restEstimateCleaning,
} from "@/lib/restClient";

vi.mock("@/lib/restClient", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/restClient")>();
  return {
    ...actual,
    restEstimateCleaning: vi.fn(),
  };
});

beforeEach(() => {
  vi.stubGlobal(
    "URL",
    Object.assign(globalThis.URL ?? {}, {
      createObjectURL: vi.fn(() => "blob:preview"),
      revokeObjectURL: vi.fn(),
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("requires a file before analysis starts", async () => {
  render(<CleaningEstimator />);

  fireEvent.click(screen.getByRole("button", { name: /analyze room/i }));

  expect(
    await screen.findByText(/choose a room photo before analyzing/i),
  ).toBeInTheDocument();
});

test("submits the selected image and renders formatted json", async () => {
  vi.mocked(restEstimateCleaning).mockResolvedValueOnce({
    estimate: {
      analysis: {
        room_type: "kitchen",
        room_size: "medium",
        dirt_severity: 2,
        clutter_multiplier: 1.2,
        identified_obstacles: ["dishes_in_sink"],
      },
      analyses: [
        {
          room_type: "kitchen",
          room_size: "medium",
          dirt_severity: 2,
          clutter_multiplier: 1.2,
          identified_obstacles: ["dishes_in_sink"],
        },
      ],
      estimation: {
        estimated_time_minutes: 120,
        special_equipment_needed: ["degreaser"],
      },
    },
    debug: {
      backendStatusCode: 200,
      geminiStatusCode: 200,
    },
  });

  render(<CleaningEstimator />);

  const input = screen.getByLabelText(/drop a room photo here/i);
  const file = new File(["room-image"], "kitchen.jpg", { type: "image/jpeg" });

  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: /analyze room/i }));

  await waitFor(() => {
    expect(restEstimateCleaning).toHaveBeenCalledWith({ image: file });
  });
  expect(
    await screen.findByText(/"room_type": "kitchen"/i),
  ).toBeInTheDocument();
  expect(screen.getByText("kitchen.jpg")).toBeInTheDocument();
  expect(screen.getByText("Backend status")).toBeInTheDocument();
  expect(screen.getAllByText("200")).toHaveLength(2);
});

test("shows backend and gemini statuses when the estimator request fails", async () => {
  vi.mocked(restEstimateCleaning).mockRejectedValueOnce(
    new CleaningEstimateRequestError(
      "Gemini returned an invalid cleaning estimate response.",
      {
        backendStatusCode: 502,
        geminiStatusCode: 200,
      },
    ),
  );

  render(<CleaningEstimator />);

  const input = screen.getByLabelText(/drop a room photo here/i);
  const file = new File(["room-image"], "kitchen.jpg", { type: "image/jpeg" });

  fireEvent.change(input, { target: { files: [file] } });
  fireEvent.click(screen.getByRole("button", { name: /analyze room/i }));

  expect(
    await screen.findByText(
      /gemini returned an invalid cleaning estimate response/i,
    ),
  ).toBeInTheDocument();
  expect(screen.getByText("Backend status")).toBeInTheDocument();
  expect(screen.getByText("Gemini status")).toBeInTheDocument();
  expect(screen.getByText("502")).toBeInTheDocument();
  expect(screen.getByText("200")).toBeInTheDocument();
});
