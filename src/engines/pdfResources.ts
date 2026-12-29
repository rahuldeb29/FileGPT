import {
  PDFArray,
  PDFDict,
  PDFHexString,
  PDFInvalidObject,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFString,
  type PDFDocument,
  type PDFObject,
} from "pdf-lib";
import { mediaFingerprint, sameBytes } from "./mediaBytes";

const N = PDFName.of;
const defaults = ["DefaultRGB", "DefaultGray", "DefaultCMYK"].map(N);
const maskKeys = [N("Mask"), N("SMask")];
const fontFiles = [N("FontFile"), N("FontFile2"), N("FontFile3")];
const deviceSpaces = [N("DeviceRGB"), N("DeviceGray"), N("DeviceCMYK")];

// PDF names and indirect references are interned by pdf-lib. Comparing refs
// by identity deliberately keeps two independent resource graphs separate.
// Dictionary order has no meaning. Array order, number types and the exact
// spelling of string objects do. No concatenated dictionary text authorizes
// a rewrite, and opaque objects are never equal by their display string.
function sameValue(a: PDFObject, b: PDFObject | undefined, depth = 0): boolean {
  if (a === b) return true;
  if (!b || a.constructor !== b.constructor || depth > 32) return false;
  if (a instanceof PDFArray && b instanceof PDFArray) {
    if (a.size() !== b.size()) return false;
    for (let i = 0; i < a.size(); i++)
      if (!sameValue(a.get(i), b.get(i), depth + 1)) return false;
    return true;
  }
  if (a instanceof PDFDict && b instanceof PDFDict) {
    const entries = a.entries();
    return (
      entries.length === b.keys().length &&
      entries.every(([k, v]) => sameValue(v, b.get(k, true), depth + 1))
    );
  }
  if (a instanceof PDFNumber && b instanceof PDFNumber)
    return a.asNumber() === b.asNumber();
  if (a instanceof PDFString || a instanceof PDFHexString)
    return a.toString() === b.toString();
  return false;
}

// An appearance or a tagged form can have identity outside painting. Only
// extend sharing to standalone resources whose consumers are resource maps.
export function resourceOwners(
  doc: PDFDocument,
  objects: [PDFRef, PDFObject][],
) {
  const owners = new Map<PDFDict, PDFName>();
  const roles = new Map<PDFRef, PDFName>();
  const excluded = new Set<PDFRef>();
  if (
    doc.catalog.has(N("StructTreeRoot")) ||
    objects.some(
      ([, o]) => o instanceof PDFInvalidObject || o instanceof PDFRef,
    )
  )
    return roles;
  const remember = (resources: PDFObject | undefined) => {
    if (!(resources instanceof PDFDict)) return;
    for (const name of ["XObject", "Font", "ExtGState"]) {
      const entries = resources.lookup(N(name));
      if (!(entries instanceof PDFDict)) continue;
      const colors = resources.lookup(N("ColorSpace"));
      // Device colours can be replaced in a page or Form resource scope.
      // Do not index a stream or rewrite its palette in such a scope.
      if (
        (owners.has(entries) && owners.get(entries) !== N(name)) ||
        (colors instanceof PDFDict && defaults.some((k) => colors.has(k)))
      ) {
        for (const value of entries.values())
          if (value instanceof PDFRef) excluded.add(value);
      }
      owners.set(entries, N(name));
    }
  };
  for (const page of doc.getPages()) remember(page.node.Resources());
  for (const [, o] of objects) {
    if (o instanceof PDFRawStream && o.dict.get(N("Subtype")) === N("Form"))
      remember(o.dict.lookup(N("Resources")));
    if (o instanceof PDFRawStream && o.dict.get(N("Subtype")) === N("Image")) {
      for (const key of maskKeys) {
        const mask = o.dict.get(key);
        if (mask instanceof PDFRef) roles.set(mask, N("Mask"));
      }
    }
    if (o instanceof PDFDict && o.get(N("Type")) === N("FontDescriptor")) {
      for (const key of fontFiles) {
        const file = o.get(key);
        if (file instanceof PDFRef) roles.set(file, N("FontFile"));
      }
    }
  }
  for (const [dict, role] of owners)
    for (const value of dict.values())
      if (value instanceof PDFRef) roles.set(value, role);
  for (const ref of excluded) roles.delete(ref);
  if (!roles.size) return roles;
  // Include unreachable consumers as pdf-lib serializes them as well.
  const stack: PDFObject[] = [];
  const visit = (value: PDFObject | undefined, role?: PDFName) => {
    if (value instanceof PDFRef) {
      const known = roles.get(value);
      if (known === N("XObject") && role === N("Mask")) {
        // The same gray image may be both painted and used as a mask.
        // It stays eligible for byte sharing, never palette conversion.
        roles.set(value, N("Mask"));
      } else if (
        known !== role &&
        !(known === N("Mask") && role === N("XObject"))
      )
        roles.delete(value);
    } else if (value instanceof PDFArray || value instanceof PDFDict)
      stack.push(value);
    else if (value instanceof PDFRawStream) stack.push(value.dict);
  };
  for (const item of Object.values(doc.context.trailerInfo)) visit(item);
  for (const [, o] of objects) {
    visit(o);
    while (stack.length) {
      const obj = stack.pop();
      if (obj instanceof PDFDict) {
        const role = owners.get(obj);
        if (obj.get(N("Subtype")) === N("Image")) {
          for (const [key, child] of obj.entries())
            visit(child, maskKeys.includes(key) ? N("Mask") : undefined);
        } else if (obj.get(N("Type")) === N("FontDescriptor")) {
          for (const [key, child] of obj.entries())
            visit(child, fontFiles.includes(key) ? N("FontFile") : undefined);
        } else for (const child of obj.values()) visit(child, role);
      } else if (obj instanceof PDFArray)
        for (let i = 0; i < obj.size(); i++) visit(obj.get(i));
    }
  }
  return roles;
}

type Resource = { ref: PDFRef; dict: PDFDict; data?: Uint8Array };
const privateKeys = [
  "StructParent",
  "StructParents",
  "Metadata",
  "PieceInfo",
  "LastModified",
  "Ref",
  "OPI",
];

export function resourceIndex(roles: Map<PDFRef, PDFName>) {
  const duplicates = new Map<PDFRef, PDFRef>();
  const seen = new Map<string, Resource[]>();
  function consider(
    ref: PDFRef,
    value: PDFDict | PDFRawStream,
    family?: string,
  ) {
    const role = roles.get(ref);
    const d = value instanceof PDFDict ? value : value.dict;
    if (value instanceof PDFDict) {
      // Keep separate ToUnicode owners and all mapping streams. Consolidate
      // only complete font dictionaries with the same encoding and widths.
      if (
        role === N("Font") &&
        d.get(N("Type")) === role &&
        !d.has(N("ToUnicode")) &&
        d.get(N("Subtype")) !== N("Type3")
      )
        family = "font";
      else if (role === N("ExtGState") && d.get(N("Type")) === role)
        family = "state";
      else return;
    } else if (family === "forms") {
      if (
        role !== N("XObject") ||
        !(d.lookup(N("Resources")) instanceof PDFDict) ||
        !(d.lookup(N("BBox")) instanceof PDFArray)
      )
        return;
    } else if (family === "images") {
      if (role !== N("XObject") && role !== N("Mask")) return;
      // A named colour space, including the base of Indexed, can have
      // different definitions in each page. Prefer a missed duplicate.
      const space = d.lookup(N("ColorSpace"));
      if (
        space &&
        (!(space instanceof PDFName) || !deviceSpaces.includes(space))
      )
        return;
    } else if (family !== "fonts" || role !== N("FontFile")) return;
    if (privateKeys.some((k) => d.has(N(k)))) return;
    const data = value instanceof PDFRawStream ? value.contents : undefined;
    const id =
      family +
      ":" +
      d.sizeInBytes() +
      ":" +
      (data ? mediaFingerprint(data, 4096) : "");
    const bucket = seen.get(id);
    const previous = bucket?.find(
      (e) =>
        sameValue(d, e.dict) &&
        (!data || (!!e.data && sameBytes(data, e.data))),
    );
    if (previous) duplicates.set(ref, previous.ref);
    // A crafted collision may cost one extra candidate comparison per entry.
    // Cap both retained candidates and work on deliberately similar streams.
    else if (bucket) {
      if (bucket.length < 16) bucket.push({ ref, dict: d, data });
    } else if (seen.size < 65_536) seen.set(id, [{ ref, dict: d, data }]);
  }
  return { duplicates, consider };
}
