/** Object-URL lifecycle helpers. Every URL created here must be revoked by its owner. */

export function blobUrl(bytes: ArrayBuffer, mime: string): string {
  return URL.createObjectURL(new Blob([bytes], { type: mime }));
}

export function revoke(url: string | null | undefined): void {
  if (url) URL.revokeObjectURL(url);
}

/** Start a local download, giving the browser time to read the object URL. */
export function download(file: File) {
  const link = document.createElement("a");
  link.download = file.name;
  const url = URL.createObjectURL(file);
  try {
    link.href = url;
    link.click();
  } finally {
    setTimeout(() => revoke(url), 30_000);
  }
}
