import type { Metadata } from "next";
import Link from "next/link";
import { LegalDraft } from "@/components/LegalDraft";

export const metadata: Metadata = { title: "Privacy Policy" };

export default function Privacy() {
  return (
    <div className="prose">
      <h1>Privacy Policy</h1>
      <p className="lede">Last updated: [date]</p>
      <LegalDraft />

      <h2>Who is responsible</h2>
      <p>[Legal entity name], [address], is responsible for your data. Contact: [contact email].</p>

      <h2>What we collect</h2>
      <ul>
        <li><b>Submitted content.</b> The skill files you upload or paste, the GitHub link you send, and the report we generate. This may include personal data if your files contain it, so please remove it first.</li>
        <li><b>A hashed network identifier.</b> We store a truncated SHA-256 hash of your IP address with each submission, to enforce rate limits.</li>
        <li><b>Server logs.</b> Our hosting provider may keep standard request logs, including IP addresses.</li>
        <li><b>A theme preference.</b> Your light or dark choice is stored in your own browser and is not sent to us.</li>
      </ul>
      <p>Akula has no user accounts. We do not use advertising or analytics cookies.</p>

      <h2>Why we use it</h2>
      <p>We use this data to run the checks you ask for, show you the report, and protect the service from abuse. [Legal bases under GDPR to be confirmed by counsel; likely contract performance and legitimate interests.]</p>

      <h2>Who receives it</h2>
      <ul>
        <li><b>Railway</b> hosts the application and its database.</li>
        <li><b>GitHub</b> receives our request when you submit a repository link.</li>
        <li><b>OSV.dev</b> receives the names and versions of dependencies declared in a skill, to look up known vulnerabilities.</li>
        <li><b>AI model providers</b> (Anthropic, OpenAI or OpenRouter) receive skill content when a measurement or text review runs. This happens only for skills we select, not for every submission.</li>
      </ul>
      <p>We do not sell your data. Some of these providers process data outside your country. [International transfer safeguards to be confirmed by counsel.]</p>

      <h2>Who can see a report</h2>
      <p>Anyone with the report link can read it, including excerpts of your files. Reports on public skills may appear in the catalog. Detected secrets are masked in reports, but this can miss some formats.</p>

      <h2>How long we keep it</h2>
      <p>[Retention period to be decided.] Until then, submissions are kept until you ask us to delete them.</p>

      <h2>Your rights</h2>
      <p>You can ask us to access, correct or delete your data, and to send you a copy of it. Depending on where you live, you may also object to processing or complain to a data protection authority. Write to [contact email] and include your report link, since we have no accounts to identify you by.</p>

      <h2>Children</h2>
      <p>Akula is a developer tool and is not intended for children.</p>

      <h2>Changes</h2>
      <p>We will update the date above when this policy changes. See also the <Link href="/terms">Terms of Service</Link>.</p>
    </div>
  );
}
