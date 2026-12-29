/** Candidate lookup only. Always confirm a fingerprint hit with sameBytes. */
export function mediaFingerprint(bytes: Uint8Array, maxSamples = 65_536): string {
  let h = 0x811c9dc5;
  const step = Math.max(1, Math.floor(bytes.length / maxSamples));
  for (let i = 0; i < bytes.length; i += step)
    h = Math.imul(h ^ bytes[i]!, 0x01000193);
  return bytes.length + ":" + (h >>> 0);
}

export function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
