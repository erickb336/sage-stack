import { test } from "node:test";
import { readShard, runsInEachShard } from "./test-commands.mjs";

export function splitTest(defaults = {}) {
  const text = process.env.TEST_SHARD ?? "1/1", [n, m] = readShard(text) ?? [];
  if (!m) throw new Error(`TEST_SHARD takes <n>/<m> with 1 <= n <= m, not "${text}"`);
  if (m > 1 && !runsInEachShard(process.argv[1])) throw new Error(`${process.argv[1]} uses splitTest, but the runner gives this file to one shard only, so most of its tests would not run. Fix: in the test file itself, add the line import { splitTest } from "./test-split.mjs";`);
  let count = 0;
  return (name, ...rest) => {
    const fn = rest.pop();
    return count++ % m === n - 1 ? test(name, { ...defaults, ...rest[0] }, fn) : undefined;
  };
}
