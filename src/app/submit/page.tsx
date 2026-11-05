import type { Metadata } from "next";
import { SubmitForm } from "@/components/SubmitForm";

export const metadata: Metadata = { title: "Check a skill" };

export default function Submit() {
  return (
    <div className="narrow">
      <div className="page-head-plain">
        <h1>Check a skill</h1>
        <p className="lede">Static analysis takes seconds and runs nothing. The report is available through a private link and does not appear in the catalog.</p>
      </div>
      <SubmitForm />
    </div>
  );
}
