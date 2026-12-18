#!/usr/bin/env node
import { sandboxProbe } from "../../core/index.mjs";
import { sandboxPlaces, tool } from "./sage.mjs";

console.log(sandboxProbe(tool.sandboxRows(process.env), process.env, sandboxPlaces(process.env)));
