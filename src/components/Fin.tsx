/** Traced from the approved logo. The fin swims left: long leading edge, tip swept back to the right. */
export const FIN_PATH = "M0 430C20 412 84 405 100 347C150 180 300 8 462 0C478-1 480 6 472 13C400 72 362 150 363 220C364 270 385 305 410 322C450 345 496 350 528 430Z";
export const FIN_W = 528;
export const FIN_H = 430;

export function Fin({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={(size * FIN_H) / FIN_W} viewBox={`0 0 ${FIN_W} ${FIN_H}`} fill="none" aria-hidden>
      <path d={FIN_PATH} fill="currentColor" />
    </svg>
  );
}
