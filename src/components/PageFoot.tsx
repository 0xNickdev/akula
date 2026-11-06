import Link from "next/link";

export function PageFoot() {
  return (
    <footer className="foot">
      <div className="wrap foot-row">
        <span>A report applies only to the exact version checked. No findings does not guarantee safety.</span>
        <span className="foot-links">
          <Link href="/evidence">Evidence</Link>
          <Link href="/verify">Verify installed skills</Link>
          <Link href="/methodology">How we check</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
        </span>
      </div>
    </footer>
  );
}
