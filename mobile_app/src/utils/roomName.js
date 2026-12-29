import { phoneticKey } from './tamilSearch';

export function createRoomName(name, deviceCode) {
  const text = String(name || '').trim().toLowerCase();
  const roman = /[஀-௿]/.test(text) ? phoneticKey(text) : text;
  const slug = roman.normalize('NFKD').replace(/[^a-z0-9]/g, '').slice(0, 24);
  if (slug.length >= 5) return slug;

  // A device-specific suffix stays the same after a restart or a name edit.
  let seed = 0;
  for (const char of deviceCode) seed = (seed * 31 + char.charCodeAt(0)) >>> 0;
  const digits = String(seed).padStart(5, '0');
  return slug + digits.slice(slug.length - 5);
}
