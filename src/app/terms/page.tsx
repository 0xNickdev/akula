import type { Metadata } from "next";
import Link from "next/link";
import { LegalDraft } from "@/components/LegalDraft";

export const metadata: Metadata = { title: "Terms of Service" };

export default function Terms() {
  return (
    <div className="prose">
      <h1>Terms of Service</h1>
      <p className="lede">Last updated: [date]</p>
      <LegalDraft />

      <h2>1. Who we are</h2>
      <p>Akula is operated by [legal entity name], registered in [country], with its address at [address]. You can reach us at [contact email]. By using Akula you agree to these terms.</p>

      <h2>2. What Akula does</h2>
      <p>Akula analyses AI agent skills. It scans submitted files for known risks and, where measurements exist, reports how a skill affected an agent on specific tasks.</p>

      <h2>3. Reports are not a guarantee</h2>
      <p>Reports are automated and informational. <b>A report of no findings does not mean a skill is safe.</b> Scanning detects known techniques only and can miss threats. It can also flag harmless content. Measured effects apply to the tested tasks, models and version, and may not reflect your use.</p>
      <p>You remain responsible for deciding whether to install or run any skill. A report is not a security audit, a certification or professional advice.</p>

      <h2>4. What you submit</h2>
      <p>You may only submit content you have the right to share with us. You keep your rights in it. You give us a licence to store, copy and analyse the content to provide the service, and to display reports and excerpts of the content to anyone holding the report link.</p>
      <p>Do not submit passwords, API keys, personal data or confidential material. If a submission contains a secret, treat that secret as exposed and revoke it.</p>

      <h2>5. Report links and the catalog</h2>
      <p>A submitted skill gets a report at a hard-to-guess link and is not listed in the catalog. The link is not access control: anyone who has it can read the report. We may publish reports on publicly available skills in the catalog.</p>

      <h2>6. Skill authors</h2>
      <p>Catalog entries describe the result of automated checks on a specific version. They are not statements of fact about an author&apos;s intent. If you believe a report is wrong, contact us at [contact email] and we will review it.</p>

      <h2>7. Acceptable use</h2>
      <ul>
        <li>Do not attack, overload or try to bypass the limits of the service.</li>
        <li>Do not use Akula to develop, test or improve malware, or to evade detection.</li>
        <li>Do not submit content that you are not allowed to process or that breaks the law.</li>
      </ul>
      <p>We may limit or suspend access if these rules are broken, and may remove content.</p>

      <h2>8. Availability</h2>
      <p>The service is provided as is and as available. We may change or stop it at any time, and we do not promise that it will be uninterrupted or error-free. Keep your own copies of anything you submit.</p>

      <h2>9. Liability</h2>
      <p>To the extent the law allows, we are not liable for loss or damage arising from your use of Akula or your reliance on a report, including damage caused by a skill you install. [Liability cap and consumer carve-outs to be set by counsel.]</p>

      <h2>10. Changes and governing law</h2>
      <p>We may update these terms and will change the date above when we do. These terms are governed by the laws of [jurisdiction]. [Dispute resolution to be set by counsel.]</p>

      <p>See also the <Link href="/privacy">Privacy Policy</Link>.</p>
    </div>
  );
}
