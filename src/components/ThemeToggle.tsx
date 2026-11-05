"use client";

import { Moon, Sun } from "lucide-react";

function toggle() {
  const root = document.documentElement;
  const next = root.dataset.theme === "light" ? "dark" : "light";
  root.dataset.theme = next;
  try { localStorage.setItem("akula-theme", next); } catch { /* storage can be blocked; the theme still applies */ }
}

export function ThemeToggle() {
  return (
    <button className="theme-toggle" type="button" onClick={toggle} aria-label="Switch colour theme">
      <Sun className="theme-sun" size={16} aria-hidden />
      <Moon className="theme-moon" size={16} aria-hidden />
    </button>
  );
}
