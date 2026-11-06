"use client";
import { useState } from "react";
import { Check, Copy } from "lucide-react";

export function CopyCommand({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copy-row">
      <pre className="code"><code>{text}</code></pre>
      <button className="copy-button" type="button" aria-label="Copy command" onClick={() => {
        void navigator.clipboard.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1600); });
      }}>
        {done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
        <span aria-live="polite">{done ? "Copied" : "Copy"}</span>
      </button>
    </div>
  );
}
