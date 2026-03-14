import { renderHook, waitFor } from "@testing-library/react";
import {
  buildThemeInitScript,
  parseStoredTheme,
  THEME_MEDIA_QUERY,
  THEME_STORAGE_KEY,
} from "@/lib/theme";
import { useTheme } from "@/lib/useTheme";

function createMatchMedia(matches: boolean): typeof window.matchMedia {
  return vi.fn().mockImplementation((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(),
  }));
}

afterEach(() => {
  document.documentElement.classList.remove("dark");
});

test("parseStoredTheme ignores unsupported persisted values", () => {
  expect(parseStoredTheme("dark")).toBe("dark");
  expect(parseStoredTheme("light")).toBe("light");
  expect(parseStoredTheme("system")).toBeNull();
  expect(parseStoredTheme(null)).toBeNull();
});

test("useTheme falls back to system preference when storage access fails", async () => {
  const originalLocalStorage = window.localStorage;
  const originalMatchMedia = window.matchMedia;

  Object.defineProperty(window, "localStorage", {
    configurable: true,
    value: {
      getItem: vi.fn(() => {
        throw new Error("blocked storage");
      }),
      setItem: vi.fn(),
    },
  });

  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: createMatchMedia(true),
  });

  try {
    const { result } = renderHook(() => useTheme());

    await waitFor(() => {
      expect(result.current.theme).toBe("dark");
    });

    expect(document.documentElement).toHaveClass("dark");
  } finally {
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: originalLocalStorage,
    });
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: originalMatchMedia,
    });
  }
});

test("buildThemeInitScript uses the shared storage key and media query", () => {
  const script = buildThemeInitScript();

  expect(script).toContain(THEME_STORAGE_KEY);
  expect(script).toContain(THEME_MEDIA_QUERY);
});
