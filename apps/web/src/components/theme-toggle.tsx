"use client";

import { useEffect, useState } from "react";

type Theme = "system" | "light" | "dark";
const NEXT: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const ICON: Record<Theme, string> = { system: "🌗", light: "☀️", dark: "🌙" };
const LABEL: Record<Theme, string> = { system: "Theme: same as device", light: "Theme: day", dark: "Theme: night" };

/** Day / night / device theme switch. The choice is saved on this device. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>("system");
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the saved choice after mount
    setTheme((localStorage.getItem("kf_theme") as Theme | null) ?? "system");
  }, []);
  function next() {
    const t = NEXT[theme];
    localStorage.setItem("kf_theme", t);
    setTheme(t);
    window.dispatchEvent(new Event("kf-theme"));
  }
  return (
    <button type="button" onClick={next} title={LABEL[theme]} aria-label={LABEL[theme]} className="rounded-lg px-1.5 py-1 text-base hover:bg-black/5 dark:hover:bg-white/10">
      {ICON[theme]}
    </button>
  );
}
