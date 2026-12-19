import { useCallback, useEffect, useState } from "react";

export const THEME_STORAGE_KEY = "gameya-theme";

const LIGHT_META = "#1D4E89";
const DARK_META = "#0F141A";

function isThemePreference(value) {
  return value === "light" || value === "dark" || value === "system";
}

export function readThemePreference() {
  try {
    const stored = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isThemePreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function systemPrefersDark() {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function resolveEffectiveTheme(preference) {
  if (preference === "light" || preference === "dark") return preference;
  return systemPrefersDark() ? "dark" : "light";
}

export function useTheme() {
  const [preference, setPreferenceState] = useState(readThemePreference);
  const [systemDark, setSystemDark] = useState(systemPrefersDark);

  const effectiveTheme =
    preference === "system"
      ? systemDark
        ? "dark"
        : "light"
      : preference;

  // Follow OS changes only while the preference is "system".
  useEffect(() => {
    if (preference !== "system") return undefined;
    let media;
    try {
      media = window.matchMedia("(prefers-color-scheme: dark)");
    } catch {
      return undefined;
    }
    function onChange(event) {
      setSystemDark(event.matches);
    }
    if (typeof media.addEventListener === "function") {
      media.addEventListener("change", onChange);
      return () => media.removeEventListener("change", onChange);
    }
    if (typeof media.addListener === "function") {
      media.addListener(onChange);
      return () => media.removeListener(onChange);
    }
    return undefined;
  }, [preference]);

  // Apply the effective theme and keep the meta theme-color in sync.
  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = effectiveTheme;
    root.style.colorScheme = effectiveTheme;
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute(
        "content",
        effectiveTheme === "dark" ? DARK_META : LIGHT_META,
      );
    }
  }, [effectiveTheme]);

  const setPreference = useCallback((next) => {
    if (!isThemePreference(next)) return;
    setPreferenceState(next);
    if (next === "system") setSystemDark(systemPrefersDark());
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next);
    } catch {
      // Storage unavailable (private mode etc.); theme still applies now.
    }
  }, []);

  const toggleTheme = useCallback(() => {
    setPreference(effectiveTheme === "dark" ? "light" : "dark");
  }, [effectiveTheme, setPreference]);

  return {
    preference,
    effectiveTheme,
    setPreference,
    toggleTheme,
  };
}
