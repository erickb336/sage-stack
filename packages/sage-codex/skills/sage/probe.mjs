#!/usr/bin/env node
import { sandboxProbe } from "sage-core";
import { tool } from "./sage.mjs";

console.log(sandboxProbe(tool.sandboxRows(process.env), process.env, ["SANDBOX_RUNTIME", "CODEX_SANDBOX"]));
