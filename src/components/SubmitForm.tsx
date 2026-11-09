"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, LoaderCircle, Upload } from "lucide-react";

type Mode = "link" | "text" | "files";
interface FileIn { path: string; content: string }

const TABS: { id: Mode; label: string }[] = [
  { id: "link", label: "GitHub" },
  { id: "text", label: "Text" },
  { id: "files", label: "Files" },
];
const MAX_FILE_MB = 2;

export function SubmitForm() {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("link");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [files, setFiles] = useState<FileIn[]>([]);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [candidates, setCandidates] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  async function watch(jobId: string, started = Date.now()) {
    const res = await fetch(`/api/jobs/${jobId}`);
    const job = await res.json();
    if (job.status === "done") {
      if (job.result?.slug) { router.push(`/s/${job.result.slug}`); return; }
      if (job.result?.candidates) { setCandidates(job.result.candidates); setBusy(false); setProgress(null); return; }
    }
    if (job.status === "failed") { setError(job.error ?? "Check failed"); setBusy(false); setProgress(null); return; }
    const waited = Date.now() - started;
    if (job.status === "queued" && waited > 15_000) {
      setError("The job is waiting in the queue: the worker does not seem to be running. Run npm run worker.");
      setBusy(false); setProgress(null);
      return;
    }
    setProgress(job.progress ?? (job.status === "queued" ? "Queued" : "Checking"));
    timer.current = setTimeout(() => void watch(jobId, started), 800);
  }

  async function send(body: unknown) {
    setBusy(true); setError(null); setCandidates([]); setProgress("Sending");
    try {
      const res = await fetch("/api/submissions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Could not send");
      await watch(data.jobId);
    } catch (e) {
      setError((e as Error).message); setBusy(false); setProgress(null);
    }
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (mode === "link") {
      if (!url.trim()) return setError("Paste a link to a repository or a skill folder");
      if (candidates.length) return setError("Choose one of the skills above to check it");
      void send({ url });
    } else if (mode === "text") {
      if (!text.trim()) return setError("Paste the contents of SKILL.md");
      void send({ files: [{ path: "SKILL.md", content: text }] });
    } else {
      if (!files.some((f) => f.path.endsWith("SKILL.md"))) return setError("SKILL.md must be among the files");
      void send({ files });
    }
  }

  async function pick(list: FileList | null) {
    if (!list) return;
    setError(null);
    const tooBig = [...list].find((f) => f.size > MAX_FILE_MB * 1024 * 1024);
    if (tooBig) return setError(`File ${tooBig.name} is larger than ${MAX_FILE_MB} MB`);
    setFiles(await Promise.all([...list].map(async (f) => ({ path: f.name, content: await f.text() }))));
  }

  return (
    <form className="panel" onSubmit={submit}>
      <div className="tabs" role="tablist" aria-label="Upload method">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={mode === t.id} className="tab" onClick={() => { setMode(t.id); setError(null); }}>
            {t.label}
          </button>
        ))}
      </div>

      {mode === "link" && (
        <label className="field">
          <span>Repository or skill folder</span>
          <input className="input" type="url" inputMode="url" autoComplete="off" spellCheck={false} placeholder="https://github.com/owner/repo/tree/main/skills/name" value={url} onChange={(e) => { setUrl(e.target.value); setCandidates([]); setError(null); }} />
        </label>
      )}
      {mode === "text" && (
        <label className="field">
          <span>Contents of SKILL.md</span>
          <textarea className="input textarea" rows={12} spellCheck={false} placeholder={"---\nname: my-skill\ndescription: What the skill does and when it is needed\n---"} value={text} onChange={(e) => setText(e.target.value)} />
        </label>
      )}
      {mode === "files" && (
        <div className="field">
          <label className="drop">
            <Upload size={18} aria-hidden />
            <span>{files.length ? `Files selected: ${files.length}` : "Choose SKILL.md and related scripts"}</span>
            <input className="sr-only" type="file" multiple onChange={(e) => void pick(e.target.files)} />
          </label>
        </div>
      )}

      {candidates.length > 0 && (
        <div className="field">
          <span>This repository has {candidates.length} skills. Click one to check it:</span>
          <ul className="choices">
            {candidates.map((c) => (
              <li key={c}>
                <button type="button" className="choice" disabled={busy} onClick={() => void send({ url, path: c.replace(/\/?SKILL\.md$/, "") })}>
                  <span className="choice-path">{c.replace(/\/?SKILL\.md$/, "") || "(repository root)"}</span>
                  <span className="choice-go" aria-hidden>Check <ArrowRight size={14} /></span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {error && <p className="form-error" role="alert">{error}</p>}

      <p className="consent">
        By submitting you confirm you may share this content. Do not include secrets or personal data. Anyone with the report link can read it.
      </p>

      <div className="form-actions">
        <button className="button button-primary" type="submit" disabled={busy}>
          {busy && <LoaderCircle className="spin" size={16} aria-hidden />}
          {busy ? "Checking" : "Check a skill"}
        </button>
        <span className="form-status" aria-live="polite">{progress}</span>
      </div>
    </form>
  );
}
