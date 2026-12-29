import { expect, it } from "vitest";
import {
  cleanCsv,
  csvToJson,
  delimitedConvert,
  jsonToCsv,
  parseDelimited,
} from "@/engines/data";

function input(name: string, text: string) {
  return { name, bytes: Buffer.from(text) };
}

it("decodes a BOM and split UTF-8 on a subarray, preserving quoted escapes and empty cells", () => {
  const prefix = '\uFEFFkey;value;empty\n1;"';
  const padding = "a".repeat(256 * 1024 - Buffer.byteLength(prefix) - 2);
  const cell = padding + '😀 "हिंदी"\n雪';
  const src = prefix + padding + '😀 ""हिंदी""\n雪";\n2;;end';
  const backing = Buffer.from("before" + src + "after");
  const file = { name: "crop.csv", bytes: backing.subarray(6, -5) };
  const converted = csvToJson(file, {
    header: true,
    delimiter: ";",
    types: true,
  });
  expect(
    JSON.parse(new TextDecoder().decode(converted.outputs[0]!.bytes)),
  ).toEqual([
    { key: 1, value: cell, empty: "" },
    { key: 2, value: "", empty: "end" },
  ]);
  expect(backing.equals(Buffer.from("before" + src + "after"))).toBe(true);
});

it("preserves a split escaped quote and a multiline record in both delimiter conversions", () => {
  const prefix = 'id,text\r\n1,"';
  const padding = "x".repeat(256 * 1024 - prefix.length - 1);
  const tail = padding + '""quoted""\r\nline"\r\n2,last\r\n';
  const csv = prefix + tail;
  const tsv = 'id\ttext\r\n1\t"' + tail.replace("2,last", "2\tlast");
  const result = delimitedConvert(input("names.csv", csv), "\t");
  expect(Buffer.from(result.outputs[0]!.bytes).equals(Buffer.from(tsv))).toBe(
    true,
  );
  const back = delimitedConvert(input("names.tsv", tsv), ",");
  expect(Buffer.from(back.outputs[0]!.bytes).equals(Buffer.from(csv))).toBe(
    true,
  );
  expect(back.facts?.Rows).toBe(3);
});

it("cleans across chunks with one header, global duplicate checks and exact counts", () => {
  const src =
    "id,name,details\n1, Alpha ,first\n" +
    "2,Beta," +
    "a".repeat(300000) +
    "\n" +
    "1,Alpha,last\n,,drop me\n";
  const opts = {
    trim: true,
    dedupe: true,
    dropEmpty: true,
    columns: "name,id",
  };
  const result = cleanCsv(input("trim.csv", src), opts);
  expect(new TextDecoder().decode(result.outputs[0]!.bytes)).toBe(
    "name,id\r\nAlpha,1\r\nBeta,2\r\n",
  );
  expect(result.facts).toEqual({ "Rows in": 4, "Rows out": 2, Columns: 2 });
  expect(result.notes[1]).toBe("1 duplicate row removed.");
  const empty = cleanCsv(
    input("empty.csv", "id,name,other\n,,drop me\n"),
    opts,
  );
  expect(new TextDecoder().decode(empty.outputs[0]!.bytes)).toBe("name,id\r\n");
  expect(() => cleanCsv(input("x.csv", "id,value\n1,A"), opts)).toThrow(
    /No column named "name"/,
  );
});

it("keeps multiline records, split Unicode and row diagnostics across parser chunks", () => {
  const prefix = 'id,name\r\n1,first\r\n2,"';
  const src =
    prefix +
    "a".repeat(1024 * 1024 - prefix.length - 1) +
    '😀,line\r\nnext ""quote"""\r\n3,extra,tail\r\n4\r\n5,café\r\n';
  const full = parseDelimited(src, ",", true);
  const result = csvToJson(input("large.csv", src), {
    delimiter: ",",
    header: true,
    types: false,
  });
  expect(result.facts?.Rows).toBe(5);
  expect(result.notes[1]).toContain(full.errors.join("; "));
  expect(
    Buffer.from(result.outputs[0].bytes).equals(
      Buffer.from(JSON.stringify(full.rows, null, 2) + "\n"),
    ),
  ).toBe(true);
});

it("keeps auto-detected TSV and CRLF when a chunk ends between CR and LF", () => {
  const src =
    "name\tcode\r\n" + "a".repeat(1024 * 1024 - 11 - 3) + "\t1\r\nlast\t2\r\n";
  const expected = parseDelimited(src, "", true);
  expect(expected.rows).toEqual([
    { name: "a".repeat(1024 * 1024 - 11 - 3), code: "1" },
    { name: "last", code: "2" },
  ]);
  const result = csvToJson(input("boundary.tsv", src), {
    delimiter: "",
    header: true,
    types: false,
  });
  expect(result.notes).toHaveLength(1);
  expect(
    Buffer.from(result.outputs[0].bytes).equals(
      Buffer.from(JSON.stringify(expected.rows, null, 2) + "\n"),
    ),
  ).toBe(true);
});

it("keeps quoted Unicode, numbers, text identifiers and multiline cells across batches", () => {
  const rows = Array.from({ length: 8193 }, (_, i) => ({
    id: i,
    name: 'Ada, "Café"\r\n' + i,
    active: i % 2 === 0,
    code: "00041",
  }));
  const csv =
    "id,name,active,code\r\n" +
    rows
      .map(
        (r) =>
          r.id +
          ',"Ada, ""Café""\r\n' +
          r.id +
          '",' +
          r.active +
          "," +
          r.code +
          "\r\n",
      )
      .join("");
  const file = input("people.csv", csv);
  const json = JSON.stringify(rows, null, 2) + "\n";
  const converted = csvToJson(file, {
    header: true,
    delimiter: ",",
    types: true,
  });
  expect(converted.facts?.Rows).toBe(rows.length);
  expect(
    Buffer.from(converted.outputs[0]!.bytes).equals(Buffer.from(json)),
  ).toBe(true);
  expect(file.bytes.equals(Buffer.from(csv))).toBe(true);
  const back = jsonToCsv(input("people.json", json), ",");
  expect(Buffer.from(back.outputs[0]!.bytes).equals(Buffer.from(csv))).toBe(
    true,
  );
  expect(back.facts).toEqual({ Rows: rows.length, Columns: 4 });
});

it("keeps warnings in order and never coerces extra cells", () => {
  const file = input("bad.csv", "x;y\n1;false;3;true\n2\n0;1e-3\n");
  const converted = csvToJson(file, {
    header: true,
    delimiter: ";",
    types: true,
  });
  expect(
    JSON.parse(new TextDecoder().decode(converted.outputs[0]!.bytes)),
  ).toEqual([
    { x: 1, y: false, __parsed_extra: ["3", "true"] },
    { x: 2 },
    { x: 0, y: 0.001 },
  ]);
  expect(converted.notes[1]).toMatch(
    /Row 1: Too many fields.*Row 2: Too few fields/,
  );
  expect(() =>
    csvToJson(input("none.csv", "x,y\n"), {
      header: true,
      delimiter: ",",
      types: true,
    }),
  ).toThrow(/No rows/);
});

it("preserves headerless rows, typing options, auto-detected tabs and the final newline", () => {
  const file = input("values.tsv", "00042\tfalse\n3\ttrue\n");
  for (const types of [true, false]) {
    const { outputs } = csvToJson(file, {
      header: false,
      delimiter: "",
      types,
    });
    const rows = types
      ? [
          ["00042", false],
          [3, true],
        ]
      : [
          ["00042", "false"],
          ["3", "true"],
        ];
    expect(new TextDecoder().decode(outputs[0]!.bytes)).toBe(
      JSON.stringify(rows, null, 2) + "\n",
    );
  }
});

it("uses one ordered schema across sparse batches, including entirely empty objects", () => {
  const rows = Array.from({ length: 8192 }, () => ({}));
  rows[0] = { a: 1, b: null };
  rows[8191] = { nested: { c: "end" }, tags: [1, 2] };
  const { outputs } = jsonToCsv(
    input("sparse.json", JSON.stringify(rows)),
    "\t",
  );
  const expected =
    "a\tb\tnested.c\ttags\r\n1\t\t\t\r\n" +
    "\t\t\t\r\n".repeat(8190) +
    "\t\tend\t[1,2]\r\n";
  expect(new TextDecoder().decode(outputs[0]!.bytes)).toBe(expected);
  for (const [src, expected] of [
    ["[]", "\r\n"],
    ["[{},{}]", "\r\n\r\n"],
  ]) {
    const out = jsonToCsv(input("empty.json", src), ",");
    expect(new TextDecoder().decode(out.outputs[0]!.bytes)).toBe(expected);
  }
});
