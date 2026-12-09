/** "Abu Dhabi, …, Abu Dhabi" → the address once; the emirate only when it's not already in it. */
export const withEmirate = (address: string, emirate?: string | null) =>
  !emirate || address.toLowerCase().includes(emirate.toLowerCase()) ? address : `${address}, ${emirate}`;

/**
 * The place's name and its emirate: "Portuguese Embassy, Abu Dhabi, Embassy of
 * Portugal, 403 King Salman…" → "Portuguese Embassy · Abu Dhabi". Addresses are
 * Google's formatted strings, so the first part is the place or building. A first
 * part that is only a number ("12, Al Wasl Road") keeps the next part too.
 */
export function shortPlace(address?: string | null, emirate?: string | null): string {
  const parts = (address ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!parts.length) return emirate ?? '';
  let name = parts[0];
  if (/^[\d\s/-]+$/.test(name) && parts[1]) name = `${name} ${parts[1]}`;
  if (!emirate || name.toLowerCase().includes(emirate.toLowerCase())) return name;
  return `${name} · ${emirate}`;
}
