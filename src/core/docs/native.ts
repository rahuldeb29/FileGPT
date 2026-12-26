import { DOC_OPS } from "./ops";
import { registry } from "../registry/registry";

export const nativeOps = [
  ...DOC_OPS.filter(
    (o) =>
      (o.runtime === "worker" && o.id !== "archive-extract") ||
      o.runtime === "media" ||
      o.runtime === "segmentation" ||
      [
        "pdf-protect",
        "pdf-unlock",
        "pdf-to-word",
        "pdf-to-text",
        "pdf-to-excel",
      ].includes(o.id),
  ).map((o) => ({
    id: o.id,
    name: o.name,
    accepts: o.accepts,
    min: o.minFiles,
    max: Math.min(20, o.maxFiles),
    params: o.params,
  })),
  ...registry
    .list()
    .filter((o) =>
      [
        "resize",
        "convert-jpeg",
        "convert-webp",
        "convert-png",
        "compress-target",
      ].includes(o.id),
    )
    .map((o) => ({
      id: o.id,
      name: o.label,
      accepts: o.accepts,
      min: 1,
      max: 20,
      params: o.params,
    })),
];
