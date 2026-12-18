#!/usr/bin/env node
import { sandboxProbe } from "../../core/index.mjs";
import { sandboxPlaces, sandboxRows } from "./sage.mjs";

console.log(sandboxProbe(sandboxRows(process.env), process.env, sandboxPlaces(process.env)));
