import Link from "next/link";

export default function NotFound() {
  return (
    <div className="empty">
      <h1>Page not found</h1>
      <p>The report link may be out of date or contain a typo.</p>
      <Link className="button" href="/">To the catalog</Link>
    </div>
  );
}
