#!/usr/bin/env node
import { sandboxProbe } from "sage-core";
import { sandboxPlaces, sandboxRows } from "./sage.mjs";

console.log(sandboxProbe(sandboxRows(process.env), process.env, sandboxPlaces(process.env)));
