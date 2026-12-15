#!/usr/bin/env node
import { sandboxProbe } from "../../core/index.mjs";
import { tool } from "./sage.mjs";

console.log(sandboxProbe(tool.sandboxRows(process.env), process.env));
