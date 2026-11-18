/**
 * Normalise a phone number to E.164. Defaults to UK (+44) for local formats.
 * Returns null if it doesn't look like a valid number.
 */
export function normalisePhone(raw: string, defaultCountryCode = "44"): string | null {
  let s = raw.replace(/[\s\-().]/g, "");
  if (s.startsWith("00")) s = "+" + s.slice(2);
  if (s.startsWith("0")) s = `+${defaultCountryCode}` + s.slice(1);
  if (!s.startsWith("+")) s = "+" + s;
  if (!/^\+[1-9]\d{7,14}$/.test(s)) return null;
  return s;
}
