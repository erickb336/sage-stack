import { writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

const calls = (globalThis.TEST_LIST_CALLS ??= []);
export const test = (name, ...rest) => {
  calls.push({ name, options: rest.length > 1 ? rest[0] : undefined, fn: typeof rest.at(-1) === "function" });
};
export const [before, after, beforeEach, afterEach] = Array(4).fill(() => {});

if (!import.meta.url.endsWith("?recorder")) {
  registerHooks({ resolve: (specifier, context, next) => (specifier === "node:test" ? { url: `${import.meta.url}?recorder`, shortCircuit: true } : next(specifier, context)) });
  process.on("exit", () => writeFileSync(process.env.TEST_LIST_OUT, JSON.stringify(calls)));
}
