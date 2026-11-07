import Link from "next/link";
import { X_URL } from "@/lib/site";

export function PageFoot() {
  return (
    <footer className="foot">
      <div className="wrap foot-row">
        <span>A report applies only to the exact version checked. No findings does not guarantee safety.</span>
        <span className="foot-links">
          <Link href="/evidence">Evidence</Link>
          <Link href="/verify">Verify installed skills</Link>
          <Link href="/methodology">How we check</Link>
          <a href={X_URL}>X</a>
        </span>
      </div>
    </footer>
  );
}
