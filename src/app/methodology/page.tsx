import { SCANNER } from "@/lib/measured";
import type { Metadata } from "next";

export const metadata: Metadata = { title: "Methodology" };

export default function Methodology() {
  return (
    <div className="prose">
      <h1>How we check skills</h1>
      <p className="lede">What each metric means and what it does not guarantee.</p>

      <h2>Security</h2>
      <p>The scanner never runs a skill. It reads every text file and works in layers:</p>
      <ul>
        <li><b>Code extraction.</b> Code blocks inside documents are analysed like scripts, since malicious skills often hide code there.</li>
        <li><b>Data flow.</b> Python and JavaScript are parsed into syntax trees. Akula follows values through variables and functions, from secrets to network calls and from downloads or decryption to execution. Shell scripts get a line-level version of this.</li>
        <li><b>Whole-package behaviour.</b> Capabilities are combined across files and compared with what the description promises.</li>
        <li><b>Dependencies.</b> Manifests and install commands are checked for typosquats, install hooks and unpinned sources, then against OSV.dev, including its list of known malicious packages.</li>
        <li><b>Instructions.</b> Prose is checked for fake prerequisites, requests to move secrets, stealth, and false authority.</li>
        <li><b>Patterns.</b> Hidden Unicode, decoded base64, secrets, risky URLs, persistence and destructive commands. Split strings are joined back together first.</li>
        <li><b>Destruction.</b> Deleting broad or computed paths, and deletion the description never mentions.</li>
        <li><b>Risk score.</b> A statistical summary of the signals. It can quiet weak noise but can never raise a status on its own, because that falsely accused plain skills in our tests.</li>
        <li><b>Test runs.</b> On request, code runs in a sandbox among fake secrets, and we record what it reaches for. Run on demand, not on every submission.</li>
        <li><b>Skill pairs.</b> Skills that look harmless alone are compared for shared locations that would complete an attack together.</li>
      </ul>
      <p>If a file cannot be read or analysed, that appears in the report: an unread file can never produce a clean result.</p>

      <h3>Measured detection</h3>
      <p>We test the scanner on public labelled data. On a fresh sample of the <a href="https://github.com/lxyeternal/MalSkillBench">MalSkillBench</a> corpus that was not used for tuning ({SCANNER.malicious} malicious and {SCANNER.benign} benign skills, rules only, no model review):</p>
      <ul>
        <li>{SCANNER.flagged} of malicious skills were flagged, {SCANNER.failed} as critical failures.</li>
        <li>{SCANNER.falseFail} of benign skills were wrongly marked as failing, and {SCANNER.falseFlag} got at least a warning.</li>
      </ul>
      <p>In a separate test, {SCANNER.evasionTricks} simple evasion tricks were applied to detected malicious skills. At least {SCANNER.evasionKept} stayed flagged after each trick, so a small share can slip through, and advanced evasion has not been tested.</p>
      <p><b>About a quarter of malicious skills in that sample got no warning.</b> The main gap is subtle prompt injection written as ordinary prose, which patterns and code analysis cannot judge. A reviewer stage with several models is built for this class, but it is not active yet and its accuracy has not been measured. So &quot;No findings&quot; does not mean a skill is safe, and a warning does not mean it is malicious.</p>

      <h2>Measured effect</h2>
      <p>The agent solves the same tasks in two modes: with the skill and without it. The skill is attached the way real agents do it: only the name and description are in context, and the agent opens the full text itself. This also shows whether the skill gets activated.</p>
      <p>Success is decided only by deterministic checks: files, regular expressions, commands. A model never judges the result, because self-assessment inflates the numbers.</p>
      <p>The interval is computed by bootstrapping over tasks. "Helps" appears only if the whole 95% interval is above zero. Fewer than 5 tasks, fewer than 2 repetitions, or more than 20% failures give the conclusion "Not enough data".</p>
      <p>We also measure unrelated tasks where the skill is not needed: it should not get in the way of ordinary work.</p>
      <p><b>Limitation.</b> Generated tasks may not reflect real work, so they are flagged in the report and on their own never earn the "Use" recommendation. Some tasks were drafted by an AI assistant that had read the skill, and they carry the same flag until a person reviews them. The generator sees only the skill's description, not its text, so the tasks do not repeat its techniques.</p>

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
