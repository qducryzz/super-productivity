# Maintain a project review note

Use a project note to record an objective, a small set of key results, and the latest verified evidence. The script updates the result sections in that note. The project notes panel remains the place to read the review and edit its definitions or human remarks.

## First approval

On a desktop build with **Goals and results** in the project menu, create and save the review there, then select **Allow automatic maintenance** when the definitions are ready. The desktop interface and the commands below share the same binding files. The external script still uses the local REST API and its private header file.

1. Choose one desktop device to edit this project's review note. Use the other synced devices to read it.
2. Run a desktop build that includes conditional note updates. An older installation can read the note, but it rejects automated updates until you upgrade it. Enable the local REST API and set up the private `~/.sp-api-header` file documented under Authentication. Keep the app running while the script connects. [Local REST API](../../docs/wiki/3.01-API.md#authentication)
3. Copy the Markdown template into a new note under the project. Replace the sample objective and metric definitions. Keep each progress section at `未验证` for first approval. Keep the markers, field names, and stable `KR-1`-style IDs. Use LF or CRLF throughout the note. [Template](template.md)
4. From this checkout, use Node.js 22 or later and run the following command in an interactive terminal. Use the exact IDs from the project's `GET /notes?projectId=…` result. Review the complete note and type the confirmation shown in the terminal.

```sh
node tools/project-okr/operator.mjs authorize PROJECT_ID NOTE_ID
```

The binding file lives in `~/.sp-project-okr` on this device. It retains the approved definition and progress fingerprints and one current snapshot or pending write. Keep the header file and binding directory private. The note itself stays part of the app's ordinary Markdown data and is included in the usual backups and sync when enabled.

## Agent commands

Expose only these two commands to the agent. Each reads one UTF-8 JSON request from stdin and prints one JSON result. In PowerShell, you can pass a request file with `Get-Content -Raw request.json | node tools/project-okr/cli.mjs read_review`.

```sh
node tools/project-okr/cli.mjs read_review < read-request.json
node tools/project-okr/cli.mjs update_progress < update-request.json
```

A read request contains `projectId` and `noteId`. A successful read returns the objective, KR definitions and observations, human text, and the maintenance state. Only a ready review has a writable `snapshotId`. Each new read replaces the previous snapshot.

Use the returned `snapshotId` for the update. Each entry supplies a known `krId`, a finite numeric `observation.value` or `observation.status` of `met` or `not_met`, an ISO 8601 `verifiedAt` with seconds and a time zone, at least one evidence reference, and a short plain-text explanation. Enter percentage values directly, for example `2.3` for `2.3%`. Give evidence a nonempty `label` and a locatable `ref`. If the report has a stable path, include the run ID or version in the label or reference so a fresh observation can be traced to the correct report. The script checks structure and repeated evidence. Confirm what the evidence shows before submitting an update.

```json
{
  "projectId": "project-example",
  "noteId": "note-example",
  "snapshotId": "returned-snapshot-id",
  "updates": [
    {
      "krId": "KR-1",
      "observation": { "value": 2.3 },
      "verifiedAt": "2026-11-16T10:00:00+08:00",
      "evidence": [{ "label": "Core regression run 42", "ref": "test-run:42" }],
      "explanation": "The core regression run measured a 2.3% failure rate."
    }
  ]
}
```

- `applied` means the running app saved the full candidate and a follow-up read confirmed it. Disk persistence and sync complete separately.
- `unchanged` means the request produced no write. An identical retry or an observation already recorded with the same evidence leaves the verification time unchanged.
- `blocked` includes a reason. For `note_conflict` or `stale_snapshot`, read again and reassess against the current content. For `unsupported_conditional_write`, upgrade the desktop app before trying again. For `binding_busy`, let the other operation finish and read again.
- `outcome_unknown` means the script could not confirm a possible write. Read again to reconcile against the recorded candidate. If the outcome remains unresolved, inspect the complete note and confirm it with the operator command. The script never resends a pending write.

## Human changes and recovery

Use **Pause automatic maintenance** in the desktop review to stop new external updates. A definition change or manual correction in the review also pauses maintenance. Use **Review and resume maintenance** to confirm the saved version. If a previous write is unresolved, review the complete saved note in **Review the pending write** before accepting its current results.

Write remarks outside the marked sections. When a definition or automatic result changes, the script pauses maintenance. Review the new note and run the same interactive `authorize` command to approve the current state. If a metric's type, measurement, baseline, comparison, target or acceptance criteria change, first restore that KR's progress section to the template's `未验证` state. If the local record is missing or corrupt, reset every KR to `未验证` before approval. Approval changes the local binding without writing to the note. Read again before submitting new evidence.

To stop maintaining a note, remove the local binding in an interactive terminal. The note remains in the project.

```sh
node tools/project-okr/operator.mjs forget PROJECT_ID NOTE_ID
```
