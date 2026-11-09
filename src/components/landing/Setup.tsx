"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";

function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch { /* clipboard can be blocked; the text stays selectable */ }
  }
  return (
    <button type="button" className="copy" onClick={() => void copy()}>
      {done ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />} {done ? "Copied" : label}
    </button>
  );
}

const PROMPT = `Before installing any third-party skill in this project, check it with Akula.

- Akula URL: read it from AKULA_URL.
1. POST {AKULA_URL}/api/submissions with {"url": "<GitHub link to the skill>"}. Keep the returned jobId.
2. Poll GET {AKULA_URL}/api/jobs/{jobId} until status is done. Read result.slug.
3. GET {AKULA_URL}/api/skills/{slug} and read report.recommendation and report.reasons.
4. Show me the recommendation, its reasons and any critical or high findings.

Do not install the skill until I have confirmed. Treat "unmeasured" as unknown, never as safe.`;

const TABS = {
  prompt: {
    label: "Agent prompt",
    steps: [
      { t: "Point it at Akula.", d: "Set the address of your Akula instance.", code: "export AKULA_URL=http://localhost:3000" },
      { t: "Copy the prompt.", d: "It tells your coding agent to check skills before installing them.", code: PROMPT },
      { t: "Paste it into your agent.", d: "It submits the skill and reports the verdict before anything is installed." },
    ],
  },
  web: {
    label: "Web",
    steps: [
      { t: "Open the check page.", d: "Paste a GitHub link, the SKILL.md text, or upload the files." },
      { t: "Wait a few seconds.", d: "Static analysis runs without executing anything." },
      { t: "Read the report.", d: "Skills from public GitHub repositories are measured and added to the catalog; pasted ones stay unlisted." },
    ],
  },
  cli: {
    label: "CLI",
    steps: [
      { t: "Start Akula.", d: "This runs the site and the worker.", code: "npm run up" },
      { t: "Add a repository.", d: "Scans it and publishes the result to your catalog.", code: "npm run cli -- add https://github.com/owner/repo" },
      { t: "Run a measurement.", d: "Needs API keys and the Docker sandbox. Every run spends real money.", code: "npm run cli -- eval <slug> 3" },
    ],
  },
  api: {
    label: "REST API",
    steps: [
      { t: "Submit a skill.", d: "Returns a job id.", code: `curl -X POST $AKULA_URL/api/submissions \\\n  -H 'content-type: application/json' \\\n  -d '{"url":"https://github.com/owner/repo"}'` },
      { t: "Poll the job.", d: "Finishes with a slug.", code: "curl $AKULA_URL/api/jobs/<jobId>" },
      { t: "Fetch the report.", d: "JSON with the verdict, findings and evidence.", code: "curl $AKULA_URL/api/skills/<slug>" },
    ],
  },
} as const;

type Tab = keyof typeof TABS;

export function Setup() {
  const [tab, setTab] = useState<Tab>("prompt");
  return (
    <section className="block wrap" id="setup" aria-labelledby="setup-title">
      <h2 id="setup-title" className="block-title">Set it up.</h2>
      <div className="setup">
        <div>
          <div className="seg" role="tablist" aria-label="Setup method">
            {(Object.keys(TABS) as Tab[]).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className="seg-item" onClick={() => setTab(k)}>{TABS[k].label}</button>
            ))}
          </div>
          <ol className="steps">
            {TABS[tab].steps.map((s, i) => {
              const code = "code" in s ? s.code : null;
              return (
                <li key={s.t}>
                  <span className="step-n">{i + 1}</span>
                  <div className="step-body">
                    <h3>{s.t}</h3><p>{s.d}</p>
                    {code && <div className="snippet"><pre>{code}</pre><CopyButton text={code} /></div>}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
        <aside className="session" aria-label="Example session">
          <p className="session-head"><span /><span /><span /> Example session</p>
          <dl>
            <div><dt>you</dt><dd>Install this skill from GitHub.</dd></div>
            <div><dt>post</dt><dd>/api/submissions</dd></div>
            <div><dt>poll</dt><dd>/api/jobs/… status: done</dd></div>
            <div><dt>read</dt><dd>/api/skills/… recommendation: caution</dd></div>
            <div><dt>why</dt><dd>1 finding needs review. Effect not measured.</dd></div>
          </dl>
          <p className="session-out">Paused before installing. Waiting for your decision.</p>
          <p className="session-note">Illustrative output.</p>
        </aside>
      </div>
    </section>
  );
}
