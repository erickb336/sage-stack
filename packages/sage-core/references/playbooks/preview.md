# Local sample

1. **How the chief knows:** the owner asks for a local prototype or an edit to one. Use the existing plugin in Claude Code, Codex desktop or Codex terminal. Check the direct owner turn and any pause before acting.
2. **Agents prepare:** none. The chief alone makes one preview call after setup. See the command below.
3. **The owner's moment:** give the link and the observed choice directly in chat. No task, gate or message tool call. Reserve message kind `design` for the normal design review of a separate app task.
   - If the owner does not answer: keep the sample and change nothing.
4. **After the answer:** check the owner's request against the table below. A new revision never replaces an earlier file.
5. **The owner learns:** a sample lets you try an idea without changing the app. No choice or praise grants an approval.

| What the owner says | What the chief does |
| --- | --- |
| Make a local prototype | Make one sample. |
| Change or revert one clearly identified sample in this chat | Make one revision. |
| An unclear edit after a change of topic, two possible samples, or both a preview and a product change | Ask one question and wait. Do nothing without an answer. |
| Use a service, real data, a device, a custom program or publication | Explain the limit. Offer a simulation with invented data or an ordinary task. Wait. |
| Pause | Stop within its scope until the owner resumes. A quote, an old conversation or a cross-thread message gives no permission. |
| Looks good | No action, even with Autopilot. |
| Build it in the app | Frame a fresh task from the normal base. Use the interaction as a requirement only. Keep the lead, design and approval where required, reviews, QA, checks, clean cycles, owner authorization and merge check. Never copy a sample into the app or use it to settle a gate, verdict or finding. |

After setup, use one call for a clear request. No team, task or gate. Use the chief session of this shared project. If the session has no chief row yet, the first preview adds it, as any chief write does. Do not pick up work to make a sample. Use the project's absolute folder. In Claude Code run the usual state command with your chief id and one single-quoted JSON argument to `preview --json` (write an apostrophe inside JSON as `\u0027`). In Codex call the `preview` MCP tool with `project` and the JSON string `json`.

Use `turn` for the active direct owner message reference, up to 128 letters, digits or `._:-`. Where no message id is available, give a reference such as the session id and turn number. This is your assertion. It gives no production rights. Give each new request a fresh `key`. Keys, screen ids and choice ids take 1 to 64 letters, digits or `_-`. Use invented examples only. The tool cannot tell a real name from a made-up one.

```json
{"op":"new","turn":"chat.7","key":"shipping1","sample":{"start":"send","screens":[{"id":"send","title":"How do you want it?","choices":[{"id":"pickup","label":"Pick up","next":"ready"},{"id":"deliver","label":"Deliver","next":"ready"}]},{"id":"ready","title":"Check your choice"}]},"check":{"query":"","visible":["pickup","deliver"],"choose":"pickup","selected":"pickup","destination":"ready"}}
```

- Use up to six screens. Each has `id`, `title`, optional `text` (400 characters) and up to 40 `choices`. An item has `id`, `label`, optional `detail` and optional `next` (a screen id). Without `next` it selects in place. A list can have `search` set to `label` or `both` for label and detail. Labels, titles, queries and details take up to 100 characters. Use plain text. The request limit is 48 KiB and the sample limit is 32 KiB.
- Give one `check` from the start screen. Give the query (empty for no filter), expected visible choice ids in order, choice to try, expected selected id and expected destination. The tool checks the same action that runs in the file.
- For `op` set to `revise`, replace `sample` with `preview` (the returned id), `base` (the digest to edit), `latest` (the expected current digest) and `edit`. Keep a full `check`. Use one edit, such as `{"screen":"send","choice":"deliver","next":"send"}`, `{"screen":"send","search":"both"}`, `{"screen":"send","replace":<whole screen with the same id>}` or `{"revert":true}` to restore the base.
- After a lost reply, read by original key with `{"op":"read","turn":"chat.8","key":"shipping1"}`. To get the latest and earlier links instead, give a new key and add `preview` with the sample id. A repeated save with the same key and content returns the same result. Changed content needs a new key. Stop on a refusal or failure. State why and give the last ready path if known. Do not retry. A direct owner correction can start a new request.

Give the absolute file link and readable path at once, with the earlier link for a change. Use the system browser if an embedded browser cannot open files. Say “Selection logic checked” and report the observed choice and destination. Never claim a browser check or a speed gain from this result.
