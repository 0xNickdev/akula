import type { Metadata } from "next";

export const metadata: Metadata = { title: "Methodology" };

export default function Methodology() {
  return (
    <div className="prose">
      <h1>How we check skills</h1>
      <p className="lede">What each metric means and what it does not guarantee.</p>

      <h2>Security</h2>
      <p>The scanner reads every text file in the bundle and runs nothing. It looks for prompt injection, hidden text, code downloaded from the network, secret reading, persistence on the system, and tampering with agent settings. Base64 content is decoded and checked separately.</p>
      <p>If a file cannot be read, this is shown in the report: an unreadable file cannot produce a clean result. Attack quotes inside code examples get a lower severity.</p>
      <p><b>Limitation.</b> Static analysis finds only known techniques. The rules were tested on our own test attacks and on public skills, but not on a large set of real malicious samples. A status of "No findings" does not mean the skill is safe.</p>

      <p><b>Low risk</b> means only minor issues were found, for example a browser launched without a sandbox. Such findings are shown in the report but do not change the recommendation.</p>

      <h2>Measured effect</h2>
      <p>The agent solves the same tasks in two modes: with the skill and without it. The skill is attached the way real agents do it: only the name and description are in context, and the agent opens the full text itself. This also shows whether the skill gets activated.</p>
      <p>Success is decided only by deterministic checks: files, regular expressions, commands. A model never judges the result, because self-assessment inflates the numbers.</p>
      <p>The interval is computed by bootstrapping over tasks. "Helps" appears only if the whole 95% interval is above zero. Fewer than 5 tasks, fewer than 2 repetitions, or more than 20% failures give the conclusion "Not enough data".</p>
      <p>We also measure unrelated tasks where the skill is not needed: it should not get in the way of ordinary work.</p>
      <p><b>Limitation.</b> Generated tasks may not reflect real work, so they are flagged in the report and on their own never earn the "Use" recommendation. The generator sees only the skill's description, not its text, so the tasks do not repeat its techniques.</p>

      <h2>Isolation</h2>
      <p>Skill code runs only in a sandbox with no network and no access to keys or host files. There is no mode without a sandbox.</p>

      <h2>Recommendation</h2>
      <ul>
        <li><b>Do not use:</b> a critical finding, or harm on every measured model. A good effect does not cancel a critical finding.</li>
        <li><b>Use with caution:</b> there are findings, the benefit is not shown, the skill harms some models, or the tasks have not been reviewed by a person.</li>
        <li><b>Use:</b> no findings, benefit shown, run completed, tasks reviewed. This is not a guarantee of safety.</li>
        <li><b>Effect not measured:</b> no serious findings, but no measurements either.</li>
      </ul>
      <p>Model review of the text only explains the report and does not affect the recommendation: the text under review can address the reviewing model itself.</p>

      <h2>Versions</h2>
      <p>Each report is tied to a hash of all the files in the bundle. If even one file changes, it is a new version and earlier measurements do not apply to it.</p>
    </div>
  );
}
