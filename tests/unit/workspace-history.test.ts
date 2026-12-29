import { describe, expect, it } from "vitest";
import type { Entry } from "@/app/components/HomeWorkspace";
import {
  archiveVersion,
  originalUpload,
  RESULT_HISTORY_LIMIT,
  restoreVersion,
  WorkspaceBytes,
  type Version,
} from "@/app/components/workspaceHistory";
import { mediaFingerprint } from "@/engines/mediaBytes";

function image(id: string, bytes = new Uint8Array([0, 1, 2, 3])): Entry {
  const file = new File([bytes], id + ".png");
  return {
    id,
    file,
    artifact: "image",
    bytes,
    made: true,
    kind: "png",
    pixel: {
      name: file.name,
      size: file.size,
      width: 1,
      height: 1,
      format: "png",
      mime: "image/png",
      label: "PNG",
      warnings: [],
    },
  };
}

function version(...items: Entry[]): Version {
  return {
    label: "Edited image",
    stamp: 7,
    selection: { items, ids: [items[0].id], manual: true },
    memory: {
      focus: ["image"],
      placed: [],
      base: items.slice(0, 1),
      left: items.map((i) => i.id).join(),
    },
  };
}

describe("workspace resource lifetime", () => {
  it("keeps the upload after undo eviction without retaining a chain of generated files", async () => {
    const upload = { ...image("upload"), made: false };
    let item: Entry = upload;
    let past: Version[] = [];
    for (let i = 1; i <= RESULT_HISTORY_LIMIT * 2; i++) {
      past = [...past, archiveVersion(version(item))].slice(
        -RESULT_HISTORY_LIMIT,
      );
      item = { ...image("v" + i), upload: originalUpload(item) };
    }
    expect(past.every((v) => !v.selection.items[0].bytes)).toBe(true);
    expect(originalUpload(item)).toBe(upload);
    const restored = await restoreVersion(past[0], [], () => false);
    expect(restored!.selection.items[0].upload).toBe(upload);
    expect(originalUpload(restored!.selection.items[0])?.bytes).toBe(
      upload.bytes,
    );
    expect(originalUpload(image("generated-only"))).toBeUndefined();
    expect(originalUpload()).toBeUndefined();
  });
  it("drops inactive generated buffers and restores exact output and correction inputs without replaying a codec", async () => {
    const generated = image("version2");
    const original = { ...image("untouched"), made: false };
    const active = version(generated, original);
    const saved = archiveVersion(active);
    expect(saved.selection.items[0].bytes).toBeUndefined();
    expect(saved.memory.base![0].bytes).toBeUndefined();
    expect(saved.selection.items[1]).toBe(original);
    expect(generated.bytes).toBeDefined();
    const restored = await restoreVersion(saved, [original], () => false);
    expect(restored).toEqual(active);
    expect(restored!.selection.items[0].file).toBe(generated.file);
    expect(restored!.memory.base![0].bytes).toBe(
      restored!.selection.items[0].bytes,
    );
    expect(restored!.selection.items[1]).toBe(original);
    expect(saved.selection.items[0].bytes).toBeUndefined();
  });
  it("reuses a live neighbor, ignores unfinished reads and preserves the saved state on cancellation", async () => {
    const current = image("still-open");
    const pending = {
      id: "pending",
      file: new File(["x"], "new.txt"),
      made: true,
    };
    const saved = archiveVersion(version(current, pending));
    const restored = await restoreVersion(saved, [current], () => false);
    expect(restored!.selection.items[0].bytes).toBe(current.bytes);
    expect(restored!.selection.items[1]).toBe(pending);
    let cancelled = false;
    const work = restoreVersion(saved, [], () => cancelled);
    cancelled = true;
    expect(await work).toBeUndefined();
    expect(await restoreVersion(saved, [], () => false)).toEqual(
      version(current, pending),
    );
  });
  it("rejects unreadable files atomically and permits restoring other versions", async () => {
    class Unavailable extends File {
      async arrayBuffer(): Promise<ArrayBuffer> {
        throw Error("read failed");
      }
    }
    const good = image("good");
    const bad = { ...image("bad"), file: new Unavailable(["bad"], "bad.png") };
    const saved = archiveVersion(version(good, bad));
    await expect(restoreVersion(saved, [], () => false)).rejects.toThrow(
      "read failed",
    );
    expect(saved.selection.items.every((i) => !i.bytes)).toBe(true);
    expect(
      await restoreVersion(archiveVersion(version(good)), [], () => false),
    ).toEqual(version(good));
  });
  it("keeps document slots independent when the same generated File is used twice", async () => {
    const file = new File(["%PDF-1.7"], "doc.pdf");
    const entries = ["one", "two"].map((id) => ({
      id,
      file,
      kind: "pdf" as const,
      made: true,
      bytes: new TextEncoder().encode("%PDF-1.7"),
    }));
    const saved = archiveVersion(version(...entries));
    const restored = await restoreVersion(saved, [], () => false);
    const [a, b] = restored!.selection.items;
    expect(a.bytes).toEqual(b.bytes);
    expect(a.bytes!.buffer).not.toBe(b.bytes!.buffer);
    expect(restored!.memory.base![0].bytes).toBe(a.bytes);
  });
  it("bounds the image index to 64 distinct candidates per pass", () => {
    const pool = new WorkspaceBytes();
    for (let i = 0; i < 64; i++)
      pool.share(image(String(i), new Uint8Array([i])));
    pool.share(image("extra", new Uint8Array([64])));
    const duplicate = image("duplicate", new Uint8Array([64]));
    expect(pool.share(duplicate)).toBe(duplicate);
  });
  it("shares only verified image bytes, preserving independent file identities and rejecting sampled collisions", () => {
    const pool = new WorkspaceBytes();
    const first = image("first", new Uint8Array(131072));
    const second = image("second", new Uint8Array(131072));
    const different = image("collision", new Uint8Array(131072));
    different.bytes![1] = 9;
    expect(mediaFingerprint(first.bytes!)).toEqual(
      mediaFingerprint(different.bytes!),
    );
    pool.share(first);
    expect(pool.share(second).bytes).toBe(first.bytes);
    expect(pool.share(second).file).toBe(second.file);
    expect(pool.share(different)).toBe(different);
    const pdf = { ...second, kind: "pdf" as const, pixel: undefined };
    expect(pool.share(pdf)).toBe(pdf);
    expect(new WorkspaceBytes().share(second)).toBe(second);
  });
});
