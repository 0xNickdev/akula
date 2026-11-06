import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import Link from "next/link";
import { CopyCommand } from "@/components/CopyCommand";
import { Status } from "@/components/ui";
import { SITE_URL } from "@/lib/site";

export const dynamic = "force-dynamic";

const HOOK = `{
  "hooks": {
    "SessionStart": [{
      "hooks": [{ "type": "command", "command": "node ~/.claude/akula.mjs verify --quiet" }]
    }]
  }
}`;

export default function Verify() {
  const digest = createHash("sha256").update(readFileSync(join(process.cwd(), "public/akula.mjs"))).digest("hex");
  return (
    <article className="evidence">
      <header className="evidence-head">
        <h1>Check what is already installed</h1>
        <p className="lede">A small script hashes each skill on your machine and looks that exact version up in Akula. Only the hash leaves your machine, never your files.</p>
      </header>

      <div className="verify-steps">
        <section className="section" aria-labelledby="run-title">
          <div className="section-head"><h2 id="run-title">Run it once</h2></div>
          <p className="section-note">Needs Node 18 or newer. By default it checks <code>~/.claude/skills</code> and <code>.claude/skills</code>. Pass a folder to check another location.</p>
          <CopyCommand text={`curl -fsSLO ${SITE_URL}/akula.mjs\nnode akula.mjs verify`} />
          <p className="section-note">Read the script before you run it. It has no dependencies. Its sha256 is <code className="hash">{digest}</code>.</p>
        </section>

        <section className="section" aria-labelledby="hook-title">
          <div className="section-head"><h2 id="hook-title">Check on every session</h2></div>
          <p className="section-note">Save the script as <code>~/.claude/akula.mjs</code> and add this to <code>~/.claude/settings.json</code>. Claude Code then starts each session with a list of skills to avoid or that have changed since they were checked.</p>
          <CopyCommand text={HOOK} />
        </section>

        <section className="section" aria-labelledby="read-title">
          <div className="section-head"><h2 id="read-title">Reading the result</h2></div>
          <ul className="result-key">
            <li><Status tone="bad">Do not use</Status><span>Critical findings on this exact version. The command exits with code 1, so it can stop a script.</span></li>
            <li><Status tone="warn">Use with caution</Status><span>Findings to review, or a benefit that is not proven.</span></li>
            <li><Status tone="none">Not checked</Status><span>Akula has never seen this exact version. If a skill was checked before, it has changed since. <Link href="/submit">Check it now</Link>.</span></li>
          </ul>
          <p className="section-note">A clean result does not mean a skill is safe. See <Link href="/evidence">how often the scanner misses</Link>.</p>
        </section>
      </div>
    </article>
  );
}
