import type { AttachmentMention } from "@/core/language/tokens";

/** Offsets are UTF-16 indexes, just like textarea.selectionStart. */
export type MentionDraft = {
  text: string;
  mentions: readonly AttachmentMention[];
};

/** Keep IDs only for intact tokens. The caret disambiguates edits between identical names. */
export function rebaseMentions(
  draft: MentionDraft,
  text: string,
  caret = text.length,
): readonly AttachmentMention[] {
  const old = draft.text;
  if (old === text || !draft.mentions.length) return draft.mentions;
  let start = 0;
  while (start < caret && old[start] === text[start]) start++;
  const delta = text.length - old.length;
  let end = old.length;
  while (
    end > start &&
    end + delta > start &&
    old[end - 1] === text[end + delta - 1]
  )
    end--;
  return draft.mentions.flatMap((m) => {
    if (m.end <= start) return [m];
    if (m.start < end) return [];
    return [{ id: m.id, start: m.start + delta, end: m.end + delta }];
  });
}

/** Explicit replacement also handles two distinct files with byte-for-byte identical names. */
export function replaceMention(
  draft: MentionDraft,
  start: number,
  end: number,
  file?: { id: string; name: string } | "edit",
): MentionDraft {
  const token = !file
    ? ""
    : file === "edit"
      ? "@"
      : "@" +
        (/^[\p{L}\p{M}\d_.-]+$/u.test(file.name)
          ? file.name
          : JSON.stringify(file.name));
  const trailing = draft.text.slice(end);
  const insert = token + (token && !/^\s/.test(trailing) ? " " : "");
  const shift = insert.length - (end - start);
  const mentions = draft.mentions.flatMap((m) => {
    if (m.end <= start) return [m];
    if (m.start < end) return [];
    return [{ id: m.id, start: m.start + shift, end: m.end + shift }];
  });
  if (file && file !== "edit")
    mentions.push({ id: file.id, start, end: start + token.length });
  return {
    text: draft.text.slice(0, start) + insert + trailing,
    mentions: mentions.sort((a, b) => a.start - b.start),
  };
}
