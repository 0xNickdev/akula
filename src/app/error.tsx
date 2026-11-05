"use client";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="empty">
      <h1>Could not load the page</h1>
      <p>Your data is unaffected. Please try again.</p>
      <button className="button" onClick={reset}>Try again</button>
    </div>
  );
}
