/** India Post DIGIPIN: a 10-character code for a square of about 4 m. Shown as XXX-XXX-XXXX. */
const GRID = ['FC98', 'J327', 'K456', 'LMPT'], SOUTH = 2.5, WEST = 63.5, SIZE = 36;
export function encodeDigipin(lat: number, lng: number): string | null {
  if (lat < SOUTH || lat > SOUTH + SIZE || lng < WEST || lng > WEST + SIZE) return null;
  let south = SOUTH, west = WEST, step = SIZE, code = '';
  for (let i = 0; i < 10; i++) {
    step /= 4;
    const up = Math.min(3, Math.floor((lat - south) / step)), right = Math.min(3, Math.floor((lng - west) / step));
    code += GRID[3 - up][right]; south += up * step; west += right * step;
  }
  return `${code.slice(0, 3)}-${code.slice(3, 6)}-${code.slice(6)}`;
}
/** Middle of the square, or null when the text is not a DIGIPIN. */
export function decodeDigipin(text: string): { lat: number; lng: number } | null {
  const code = text.toUpperCase().replace(/[\s-]/g, '');
  if (!/^[FC98J327K456LMPT]{10}$/.test(code)) return null;
  let south = SOUTH, west = WEST, step = SIZE;
  for (const c of code) { step /= 4; const row = GRID.findIndex(r => r.includes(c)); south += (3 - row) * step; west += GRID[row].indexOf(c) * step; }
  return { lat: south + step / 2, lng: west + step / 2 };
}
