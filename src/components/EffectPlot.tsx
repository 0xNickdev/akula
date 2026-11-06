import type { ModelEffect } from "@/core/types";
import { EFFECT, shortModel, signedPp } from "@/lib/labels";

// Success rates differ by at most 100 points, so the axis never clips a result.
const RANGE = 100;
const pos = (pp: number) => 50 + (Math.max(-RANGE, Math.min(RANGE, pp)) / RANGE) * 50;

/** A confidence interval on a zero axis: the reader sees at once whether the interval clears zero. */
export function EffectRow({ e, wide = false }: { e: ModelEffect; wide?: boolean }) {
  const tone = EFFECT[e.verdict].tone;
  const measured = e.verdict !== "inconclusive";
  const low = pos(e.ciLowPp), high = pos(e.ciHighPp);
  const label = measured
    ? `${shortModel(e.model)}: ${signedPp(e.deltaPp)} pp, interval from ${signedPp(e.ciLowPp)} to ${signedPp(e.ciHighPp)} pp. ${EFFECT[e.verdict].label}`
    : `${shortModel(e.model)}: not enough data`;
  return (
    <div className={`effect ${wide ? "effect-wide" : ""}`} role="img" aria-label={label}>
      <span className="effect-model" title={e.model}>{shortModel(e.model)}</span>
      <span className="effect-axis">
        <span className="effect-zero" />
        {measured && (
          <>
            <span className={`effect-ci tone-${tone}`} style={{ left: `${low}%`, width: `${Math.max(high - low, 1)}%` }} />
            <span className={`effect-point tone-${tone}`} style={{ left: `${pos(e.deltaPp)}%` }} />
          </>
        )}
      </span>
      <span className={`effect-value ${measured ? `text-${tone}` : "text-none"}`}>
        {measured ? signedPp(e.deltaPp) : "—"}
        {wide && measured && <span className="effect-bounds"> [{signedPp(e.ciLowPp)}; {signedPp(e.ciHighPp)}]</span>}
      </span>
    </div>
  );
}

export function NotMeasured() {
  return (
    <div className="effect effect-empty" role="img" aria-label="Effect not measured">
      <span className="effect-axis"><span className="effect-zero" /></span>
      <span className="effect-note">not measured</span>
    </div>
  );
}
