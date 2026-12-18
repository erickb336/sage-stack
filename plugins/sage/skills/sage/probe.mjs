#!/usr/bin/env node
import { sandboxProbe } from "../../core/index.mjs";
import { sandboxRows } from "./sage.mjs";

console.log(sandboxProbe(sandboxRows(process.env), process.env, ["SANDBOX_RUNTIME", "CODEX_SANDBOX"]));
