import "./test-env.mjs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { noonZone, refuseLocalText } from "./board-film.mjs";

test("T1166: a frame that shows a local path or the login name stops the film", () => {
  const words = ["/tmp/sage-film-x", "/home/someone", "someone"];
  assert.throws(() => refuseLocalText("Now\nSaved in /home/someone/project", words), /local text "\/home\/someone"/);
  assert.throws(() => refuseLocalText("chief someone · C1", words), /local text "someone"/);
  assert.doesNotThrow(() => refuseLocalText("Now\nchief Claude · C1\nT10 · Sample sync design", words));
});

test("F-T1664-1: at each UTC hour, the board is filmed in a time zone that exists, where it is noon", () => {
  for (let hour = 0; hour < 24; hour++) {
    const now = new Date(Date.UTC(2026, 11, 28, hour, 10)), timeZone = noonZone(now);
    assert.equal(new Intl.DateTimeFormat("en-GB", { timeZone, hour: "2-digit", minute: "2-digit" }).format(now), "12:10", `${hour}:10 UTC in ${timeZone}`);
  }
});
