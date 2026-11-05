export function Fin({ size = 22 }: { size?: number }) {
  return (
    <svg width={size} height={(size * 18) / 22} viewBox="0 0 22 18" fill="none" aria-hidden>
      <path d="M1 17C8 16 12 9 13 1c3 4 7 10 8 16H1Z" fill="currentColor" />
    </svg>
  );
}
