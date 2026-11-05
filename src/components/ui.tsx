import type { ReactNode } from "react";
import { CircleAlert, CircleCheck, CircleDashed, TriangleAlert } from "lucide-react";
import type { Tone } from "@/lib/labels";

const ICON = { good: CircleCheck, warn: TriangleAlert, bad: CircleAlert, none: CircleDashed };

/** Status always pairs an icon and a word with its colour. */
export function Status({ tone, children }: { tone: Tone; children: ReactNode }) {
  const Icon = ICON[tone];
  return (
    <span className={`status status-${tone}`}>
      <Icon size={14} strokeWidth={2} aria-hidden />
      {children}
    </span>
  );
}

export function Pill({ children }: { children: ReactNode }) {
  return <span className="pill">{children}</span>;
}

/** The verdict is the product's main output, so it alone gets a badge. */
export function VerdictBadge({ tone, children }: { tone: Tone; children: ReactNode }) {
  const Icon = ICON[tone];
  return (
    <span className={`badge badge-${tone}`}>
      <Icon size={14} strokeWidth={2.25} aria-hidden />
      {children}
    </span>
  );
}
