import assert from "node:assert/strict";

export function checkReplyStops(stop, misses, render) {
  const progress = render("01-progress-note.json");
  const report = render("03-report.json");
  const incident = render("06-incident.json");
  const confirm = render("13-confirm.json");
  const without = (text, part) => {
    const changed = text.replace("### " + part, "");
    assert.notEqual(text, changed, part);
    return changed;
  };
  for (const reply of [
    "---\n\nThe export failed.\n\nTwo checks remain.\n- Check the file.\n- Try the copy.",
    "Nothing has changed. T12 waits for G7.",
    without(progress, "Where"), without(progress, "Changes"),
    without(report, "Changes"), without(incident, "Seen before"),
    "INCIDENT\n\nThe export stopped. The copy is safe.",
    "PROGRESS\n\n### Next\n\nReview.\n\n### Where\n\nExport.\n\nChanges: T12 passed.\n\n### Needs you\n\nNothing.",
    "REPORT\n\n**Where**\n\nT12.\n\n├─ The copy is safe.",
  ]) assert.equal(stop(reply), undefined, reply);
  assert.ok(misses().every((m) => m.stopped === false));

  for (const [reply, problem] of [
    [without(confirm, "If not"), "missing: If not"],
    ["The design is ready. Start the build?", "hidden ask"],
    ["T12 passed. Merge it now?", "hidden ask"],
    ["PROGRESS\n\nT12 passed. Merge it now?", "hidden ask"],
    ["The board runs again. http://127.0.0.1:4/app/#pair=abc", "pairing link"],
    ["REPORT\n\nT12 passed. http://127.0.0.1:4/app/#pair=abc", "pairing link"],
  ]) {
    assert.equal(stop(reply)?.decision, "block", reply);
    const last = misses().at(-1);
    assert.ok(last.stopped && last.problems.includes(problem), reply);
    assert.equal(stop(reply, true), undefined, "only one stop");
    assert.equal(misses().at(-1).stopped, false);
  }
  assert.equal(stop("The design is ready.\n\n### Needs you\n\nStart the build?"), undefined);
}
