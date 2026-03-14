export type Theme = "light" | "dark";

export const THEME_STORAGE_KEY = "clara-theme:v1";
export const THEME_MEDIA_QUERY = "(prefers-color-scheme: dark)";

export function isTheme(value: unknown): value is Theme {
  return value === "light" || value === "dark";
}

export function parseStoredTheme(value: string | null): Theme | null {
  return isTheme(value) ? value : null;
}

export function buildThemeInitScript(
  storageKey: string = THEME_STORAGE_KEY,
): string {
  return `(function(){var key=${JSON.stringify(storageKey)};var theme=null;try{var stored=localStorage.getItem(key);theme=stored==="light"||stored==="dark"?stored:null;}catch(e){}if(theme===null){var prefersDark=typeof window.matchMedia==="function"&&window.matchMedia(${JSON.stringify(THEME_MEDIA_QUERY)}).matches;theme=prefersDark?"dark":"light";}document.documentElement.classList.toggle("dark",theme==="dark");})();`;
}
