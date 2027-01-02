import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { aggregateHistory, parseLog } from "../scripts/lib/authored-languages.mjs";
import { jsImports, rankTools, scoreTools } from "../scripts/lib/authored-tools.mjs";

const toolMap = JSON.parse(readFileSync(new URL("../scripts/tool-map.json", import.meta.url), "utf8"));
const now = Date.parse("2027-01-02T12:00:00Z") / 1000;
const today = now - 12 * 3600;

test("example imports in JS comments do not create tool activity", () => {
  const sample = [
    '  // import Example from "commented-out"',
    '/** Example:',
    ' * require("docs-only")',
    ' */',
    'import { value } from "real-package/subpath"',
    'const lib = await import("@sample/lib")',
  ].join("\n");
  assert.deepEqual(jsImports(sample), ["real-package", "@sample/lib"]);
  const scanner = readFileSync(new URL("../scripts/lib/authored-tools.mjs", import.meta.url), "utf8");
  assert.ok(!jsImports(scanner).includes("react"));
});

test("only tool activity expires at the UTC boundary, including across years", () => {
  const start = today - 29 * 86400;
  const commits = parseLog([
    "@@a " + (start - 1), "600\t2\tApp.swift", "400\t0\told.py",
    "@@b " + start, "100\t1\tApp.swift",
    "@@c " + today, "25\t0\tApp.swift", "30\t0\tvendor/file.py",
    "@@d " + now, "5\t0\tApp.swift",
    "@@e " + now, "8001\t0\tbulk.swift",
    "@@f " + (now + 1), "3\t0\tfuture.py",
  ].join("\n"), "C");
  const { totals, recent, skippedImports, countedCommits } = aggregateHistory([{ commits }, { commits }], 8000, now);
  assert.deepEqual(Object.fromEntries(totals), { Swift: 730, Python: 403 });
  assert.equal(skippedImports, 1);
  assert.equal(countedCommits, 5);
  assert.deepEqual(recent[0].files, new Map([["App.swift", new Map([[29, 100], [0, 30]])]]));
  assert.equal(recent[1].files.size, 0);
});

test("pooling same-day additions across repositories avoids inflating scores", () => {
  const scores = scoreTools([
    new Map([["SwiftUI", new Map([[0, 36], [14, 100]])]]),
    new Map([["SwiftUI", new Map([[0, 64]])]]),
  ]);
  assert.deepEqual(scores.get("SwiftUI"), { score: 15, lines: 200, activeDays: 2, repositories: 2 });
});

test("the four sections cover every tool once and rank recent, sustained work first", () => {
  const groups = Object.values(toolMap.sections).flat();
  assert.equal(groups.length, new Set(groups).size);
  assert.deepEqual(new Set(groups), new Set(toolMap.tools.map((tool) => tool.group)));
  const scores = scoreTools([new Map([
    ["React", new Map([[14, 400]])],
    ["SwiftUI", new Map([[0, 100], [1, 100]])],
    ["UIKit", new Map([[0, 99]])],
    ["AI SDK", new Map([[0, 100]])],
    ["PyTorch", new Map([[28, 400]])],
    ["OpenCV", new Map([[0, 500]])],
    ["LeRobot", new Map([[0, 144]])],
    ["yfinance", new Map([[0, 100]])],
    ["pandas", new Map([[0, 100]])],
  ])]);
  const config = { minLines: 100, perGroup: 2, exclude: ["OpenCV"] };
  const stack = rankTools(scores, toolMap, config);
  assert.deepEqual(stack.map((group) => [group.name, ...group.tools.map((tool) => tool.name)]), [
    ["AI & ML", "LeRobot", "AI SDK"],
    ["Data", "pandas", "yfinance"],
    ["Apps", "SwiftUI", "React"],
  ]);
  assert.deepEqual(rankTools(new Map(), toolMap, config), []);
});
