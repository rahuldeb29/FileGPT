"use client";

import { useSyncExternalStore } from "react";
import { MoonIcon, SunIcon } from "./icons";

const subscribe = (cb: () => void) => {
  const mo = new MutationObserver(cb);
  mo.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["class"],
  });
  return () => mo.disconnect();
};

/** Light/dark switch. The initial class is set before paint by the script in layout.tsx. */
export function ThemeToggle({
  className = "forge-icon",
  label,
}: {
  className?: string;
  /** Text beside the icon. */
  label?: string;
}) {
  const dark = useSyncExternalStore(
    subscribe,
    () => document.documentElement.classList.contains("dark"),
    () => false,
  );
  const toggle = () => {
    const next = !dark;
    document.documentElement.classList.toggle("dark", next);
    try {
      localStorage.setItem("ff-theme", next ? "dark" : "light");
    } catch {
      /* storage unavailable: the choice lasts for this page only */
    }
  };
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      aria-label="Dark theme"
      title={
        label
          ? undefined
          : dark
            ? "Switch to light mode"
            : "Switch to dark mode"
      }
      data-testid="theme-toggle"
      className={className}
    >
      {dark ? <SunIcon size={18} /> : <MoonIcon size={18} />}
      {label && <span>{label}</span>}
    </button>
  );
}
