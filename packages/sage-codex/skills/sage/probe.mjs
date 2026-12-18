#!/usr/bin/env node
import { sandboxProbe } from "sage-core";
import { sandboxPlaces, tool } from "./sage.mjs";

console.log(sandboxProbe(tool.sandboxRows(process.env), process.env, sandboxPlaces(process.env)));
