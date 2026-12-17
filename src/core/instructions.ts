// One Damerau edit, restricted to unambiguous vocabulary. Never rewrite values or file names.
function near(a: string, b: string) {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) return near(b, a);
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] &&
      a[i + 1] === b[i] &&
      a.slice(i + 2) === b.slice(i + 2))
  );
}
const keywords =
  "move remove delete slide slides page pages merge combine compress under resize convert background backgrounds image images reverse swap alternate position insert place inside before after duplicate presentation presentations blank".split(
    " ",
  );
const synonyms = new Map(
  Object.entries({
    nd: "and",
    tht: "that",
    wrd: "word",
    plus: "and",
    also: "and",
    pls: "please",
    mv: "move",
    shift: "move",
    relocate: "move",
    reorder: "move",
    del: "remove",
    drop: "remove",
    delete: "remove",
    erase: "remove",
    join: "merge",
    combine: "merge",
    pg: "page",
    pgs: "pages",
    ppt: "presentation",
    ppts: "presentations",
    interleave: "alternate",
    exchange: "swap",
    thru: "through",
    till: "through",
    pos: "position",
    front: "beginning",
    top: "beginning",
    bg: "background",
    smaller: "below",
    optimise: "compress",
    optimize: "compress",
    shrink: "compress",
    pic: "image",
    pics: "images",
    bgs: "backgrounds",
  }),
);
const numbers =
  "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(
    " ",
  );
const ordinal =
  "zeroth first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth".split(
    " ",
  );
const tens =
  "zero ten twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
function normalize(token: string) {
  if (token.startsWith("@")) return token;
  const w = token.toLowerCase();
  if (synonyms.has(w)) return synonyms.get(w)!;
  if (
    !/^[a-z]{4,}$/.test(w) ||
    keywords.includes(w) ||
    numbers.includes(w) ||
    ordinal.includes(w) ||
    tens.includes(w) ||
    [
      "more",
      "file",
      "copy",
      "order",
      "over",
      "into",
      "make",
      "take",
      "then",
      "place",
      "from",
      "them",
      "last",
      "keep",
      "only",
      "this",
      "after",
      "with",
      "never",
      "don't",
      "instead",
    ].includes(w)
  )
    return w;
  const matches = keywords.filter((k) => near(w, k));
  return matches.length === 1 ? (synonyms.get(matches[0]) ?? matches[0]) : w;
}
function numeric(w: string) {
  const i = Math.max(numbers.indexOf(w), ordinal.indexOf(w));
  return i >= 0 ? i : tens.indexOf(w.replace(/ieth$/, "y")) * 10;
}
export function clauses(text: string) {
  if (text.length > 500) throw Error("Split this request into shorter steps.");
  const words =
    text
      .replace(/^(?:can|could|would) you (?:please )?/i, "")
      .replace(/\?$/, "")
      .trim()
      .replace(/[.!]+$/, "")
      .match(/@"[^"]+"|@[^\s,;]+|[,;]|[^\s,;]+/g) ?? [];
  const tokens = words.flatMap((t) =>
    t.startsWith("@")
      ? [t]
      : t
          .replace(/([a-z])-([a-z])/gi, "$1 $2")
          .split(" ")
          .map(normalize),
  );
  const parts: { raw: string; sequential: boolean }[] = [];
  let clause: string[] = [],
    sequential = false;
  function emit() {
    if (clause.length) {
      parts.push({ raw: clause.join(" "), sequential });
      clause = [];
      sequential = false;
    }
  }
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (
      (t === "keep" || t === "preserve") &&
      ["slide", "page", "slides", "pages"].includes(tokens[i + 1])
    ) {
      emit();
      clause.push("keep");
      continue;
    }
    if (
      [
        "not",
        "never",
        "don't",
        "dont",
        "don’t",
        "except",
        "without",
        "preserve",
        "keep",
        "avoid",
        "no",
      ].includes(t)
    )
      throw Error(
        "Which items should stay unchanged? Specify only the items to change.",
      );
    if (["please", "actually", "instead", "the", "kindly"].includes(t))
      continue;
    if (["and", "then", ",", ";"].includes(t)) {
      if (clause[0] === "swap" && !clause.includes("with")) {
        clause.push("with");
        continue;
      }
      if (clause[0] === "alternate" && !clause.includes("with")) {
        clause.push("with");
        continue;
      }
      if (clause[0] === "take" && tokens[i + 1] === "put") {
        i++;
        continue;
      }
      if (clause.includes("copy") && tokens[i + 1] === "place") {
        i++;
        continue;
      }
      emit();
      sequential ||= t === "then";
      continue;
    }
    let n = numeric(t);
    if (
      n >= 20 &&
      numeric(tokens[i + 1] ?? "") > 0 &&
      numeric(tokens[i + 1]) < 10
    )
      n += numeric(tokens[++i]);
    clause.push(n > 0 ? String(n) : t);
  }
  emit();
  let intent = "";
  return parts.map(({ raw, sequential }) => {
    if (raw.startsWith("take "))
      raw = raw.replace(/^take /, "move ").replace(/ it at /, " to ");
    if (
      /^(?:\d|last\b|selected\b|slides?\b|pages?\b)/.test(raw) &&
      ["move", "remove"].includes(intent)
    )
      raw = intent + " " + raw;
    intent = raw.split(" ")[0];
    return { raw, sequential };
  });
}
export function action(s: string) {
  s = s
    .replace(/^take /, "move ")
    .replace(/^put /, "move ")
    .replace(/^make a copy of /, "duplicate ")
    .replace(/ (?:at|into) (?:position )?/, " to ")
    .replace(/ it to /, " to ");
  const pair = (v: string) =>
    v
      .replace(/\b(?:slides?|pages?|position|it) ?\b/g, "")
      .trim()
      .split(" ")
      .filter(Boolean);
  const [op, ...args] = pair(s);
  switch (op) {
    case "remove":
      if (
        args.length === 1 &&
        /^(?:\d+(?:st|nd|rd|th)?|last|selected)$/.test(args[0])
      )
        return {
          op,
          start: args[0] === "selected" ? "selected" : value(args[0]),
        };
      break;
    case "keep":
      if (args.length === 1) return { op, at: value(args[0]) };
      break;
    case "swap":
      if (args.length === 3 && args[1] === "with")
        return { op, a: value(args[0]), b: value(args[2]) };
      break;
    case "alternate": {
      const refs = args.filter(
        (a) =>
          !["from", "presentations", "presentation", "files", "with"].includes(
            a,
          ),
      );
      if (refs.length === 2)
        return { op, a: value(refs[0]), b: value(refs[1]) };
      break;
    }
    case "duplicate":
    case "copy":
      if (args.length === 3 && args[1] === "to")
        return { op: "copy", from: value(args[0]), to: value(args[2]) };
      break;
    case "move":
      if (args.length === 2 && args[0] === "to")
        return { op, from: "selected", to: value(args[1]) };
      if (args.length === 3 && args[1] === "to")
        return {
          op,
          from: args[0] === "selected" ? "selected" : value(args[0]),
          to: value(args[2]),
        };
      break;
    case "reverse":
      if (args.every((a) => ["all", "order"].includes(a))) return { op };
      break;
    case "insert":
    case "add": {
      const n = args[0] === "a" || args[0] === "blank" ? 1 : Number(args[0]);
      if (args.at(-3) === "blank" && args.at(-2) === "after")
        return { op: "blank", count: n, after: value(args.at(-1)!) };
      break;
    }
  }
  if (/^(?:undo|redo)(?: that| last change)?$/.test(s)) return { op };
  if (/^(?:put|pack|save|move) (?:them|it|result) in (?:a )?zip$/.test(s))
    return { op: "zip" };
}
function value(s: string) {
  if (s === "last" || s === "end") return "last";
  if (["start", "beginning"].includes(s)) return 1;
  if (!/^[1-9]\d*(?:st|nd|rd|th)?$/.test(s))
    throw Error("Which numbered position do you mean?");
  return parseInt(s, 10);
}
