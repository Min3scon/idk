export const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
/** Escape text before putting it in innerHTML (names from challenge links are untrusted). */
export const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ESC[c]);
