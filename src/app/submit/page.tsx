import type { Metadata } from "next";
import { SubmitForm } from "@/components/SubmitForm";

export const metadata: Metadata = { title: "Check a skill" };

export default function Submit() {
  return (
    <div className="narrow">
      <div className="page-head-plain">
        <h1>Check a skill</h1>
        <p className="lede">Static analysis takes seconds and runs nothing. Skills from public GitHub repositories are then measured on real models and join the catalog. Pasted text and uploaded files stay on an unlisted link.</p>
      </div>
      <SubmitForm />
    </div>
  );
}
