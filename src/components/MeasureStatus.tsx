"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { LoaderCircle } from "lucide-react";

export interface MeasureView { status: "queued" | "paused" | "running" | "failed" | "unsafe" | "none"; ahead?: number; progress?: string | null; error?: string | null }

/** Shows where the effect measurement stands, and refreshes the page while it is pending. */
export function MeasureStatus({ m }: { m: MeasureView }) {
  const router = useRouter();
  const pending = m.status === "queued" || m.status === "running";
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => router.refresh(), 20_000);
    return () => clearInterval(t);
  }, [pending, router]);

  if (m.status === "queued") return (
    <div className="unmeasured measure-pending" role="status">
      <LoaderCircle className="spin" size={16} aria-hidden />
      <p><b>Effect measurement is queued{m.ahead ? `, ${m.ahead} ahead of it` : ""}.</b> Agents will solve the same tasks with and without the skill on several models. This page updates by itself; you can also come back to the same link later.</p>
    </div>
  );
  if (m.status === "paused") return (
    <div className="unmeasured"><p><b>Effect measurement is recorded and waiting.</b> Measurements are paused for now; this skill will be measured when they resume. Until then the recommendation rests on static analysis only.</p></div>
  );
  if (m.status === "running") return (
    <div className="unmeasured measure-pending" role="status">
      <LoaderCircle className="spin" size={16} aria-hidden />
      <p><b>Measuring the effect now{m.progress ? `: ${m.progress}` : ""}.</b> This page updates by itself; you can also come back to the same link later.</p>
    </div>
  );
  if (m.status === "failed") return (
    <div className="unmeasured"><p><b>The measurement did not finish.</b> {m.error ?? "Reason unknown."} The recommendation rests on static analysis only.</p></div>
  );
  if (m.status === "unsafe") return (
    <div className="unmeasured"><p><b>Not measured: the skill failed the security check, so it was not run.</b> Running it would execute the attack.</p></div>
  );
  return (
    <div className="unmeasured"><p><b>This version has not been measured.</b> We do not know whether the skill helps an agent. The recommendation rests on static analysis only.</p></div>
  );
}
