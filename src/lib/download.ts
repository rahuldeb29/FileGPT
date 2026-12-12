/** Object-URL lifecycle helpers. Every URL created here must be revoked by its owner. */

export function blobUrl(bytes: ArrayBuffer, mime: string): string {
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

export function revoke(url: string | null | undefined): void {
  if (url) URL.revokeObjectURL(url);
}
