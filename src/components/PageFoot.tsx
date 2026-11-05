import Link from "next/link";

export function PageFoot() {
  return (
    <footer className="foot">
      <div className="wrap foot-row">
        <span>A report applies only to the exact version checked. No findings does not guarantee safety.</span>
        <Link href="/methodology">How we check</Link>
      </div>
    </footer>
  );
}
