/** Shown until a lawyer has approved the text and the bracketed placeholders are filled in. */
export function LegalDraft() {
  return (
    <p className="legal-draft" role="note">
      <b>Draft.</b> This document has not been reviewed by a lawyer yet. Items in [brackets] are still to be decided.
    </p>
  );
}
