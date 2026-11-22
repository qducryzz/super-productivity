import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  authorize,
  forget,
  inspectMaintenance,
  pauseMaintenance,
  read_review,
  update_progress,
} from './review.mjs';
import { digest, parseReview as parseToolReview } from './format.mjs';
import {
  parseReview,
  readReviewRemarks,
  saveManualProgress,
  saveReviewDefinition,
  saveReviewRemarks,
} from '../../electron/shared-with-frontend/project-okr-format.mjs';
import { localRest, restSettings } from './local-rest.mjs';
import {
  LOCAL_REST_API_HOST,
  LOCAL_REST_API_MAX_BODY_BYTES,
  LOCAL_REST_API_PORT,
  LOCAL_REST_API_TIMEOUT_MS,
} from '../../electron/shared-with-frontend/local-rest-api.model.ts';

const template = (
  await readFile(new URL('./template.md', import.meta.url), 'utf8')
).replaceAll('\r\n', '\n');
const binding = { projectId: 'project', noteId: 'note' };
const authorization = 'Bearer fixture';
const update = (krId, observation, label = 'Run 1', ref = 'report:1') => ({
  krId,
  observation,
  verifiedAt: '2026-11-16T10:00:00+08:00',
  evidence: [{ label, ref }],
  explanation: 'Confirmed with the report.',
});
const first = update('KR-1', { value: 0.9 });
const second = update('KR-2', { status: 'met' });

test('the standalone tool matches the existing app REST limits and address', () => {
  assert.deepEqual(restSettings, {
    host: LOCAL_REST_API_HOST,
    port: LOCAL_REST_API_PORT,
    timeoutMs: LOCAL_REST_API_TIMEOUT_MS,
    maxBodyBytes: LOCAL_REST_API_MAX_BODY_BYTES,
  });
});

test('only a test process uses the isolated bindings directory', () => {
  const isolated = join(tmpdir(), 'sp-disposable-okr-bindings');
  const script = `
    import { reviewBindingDirectory } from ${JSON.stringify(new URL('./config.mjs', import.meta.url).href)};
    process.stdout.write(reviewBindingDirectory());
  `;
  for (const [environment, expected] of [
    ['production', join(homedir(), '.sp-project-okr')],
    ['test', isolated],
  ]) {
    const child = spawnSync(process.execPath, ['--input-type=module', '--eval', script], {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: environment, SP_OKR_TEST_BINDINGS_DIR: isolated },
    });
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stdout, expected);
  }
});

const fixture = async (t, content = template) => {
  const directory = await mkdtemp(join(tmpdir(), 'sp-okr-'));
  t.after(async () => {
    for (const file of await readdir(directory)) {
      await rm(join(directory, file), { force: true });
    }
    await rmdir(directory);
  });
  const state = { content, projectId: binding.projectId, requests: [], applied: 0 };
  const server = createServer(async (req, res) => {
    assert.equal(req.url, '/notes/note');
    assert.equal(req.headers.authorization, authorization);
    const send = (status, body) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    const error = (status, code, details) =>
      send(status, {
        ok: false,
        error: {
          code,
          details,
          message: 'private note contents never returned through an error',
        },
      });
    const success = () =>
      send(200, {
        ok: true,
        data: { id: binding.noteId, projectId: state.projectId, content: state.content },
      });
    if (req.method === 'GET') {
      if (state.failRead) {
        res.destroy();
      } else if (state.deleted) {
        error(404, 'NOTE_NOT_FOUND');
      } else {
        success();
      }
      return;
    }
    assert.equal(req.method, 'PATCH');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    state.requests.push(body);
    assert.deepEqual(Object.keys(body).sort(), ['content', 'expected']);
    if (state.oldEndpoint) {
      error(400, 'UNSUPPORTED_FIELD', { fields: ['expected'] });
      return;
    }
    if (
      body.expected.content !== state.content ||
      body.expected.projectId !== state.projectId
    ) {
      error(409, 'NOTE_CONFLICT');
      return;
    }
    state.content = body.content;
    state.applied += 1;
    if (state.afterApply) await state.afterApply();
    if (state.dropResponse) res.destroy();
    else success();
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const { port } = server.address();
  const ctx = { directory, rest: localRest(authorization, port) };
  const approve = (confirm = () => true) => authorize(binding, ctx, confirm);
  const read = () => read_review(binding, ctx);
  const submit = (snapshotId, ...updates) =>
    update_progress({ ...binding, snapshotId, updates }, ctx);
  return { state, ctx, port, approve, read, submit };
};

test('one batch keeps CRLF and every byte outside selected regions', async (t) => {
  const original = template
    .replaceAll('\n', '\r\n')
    .replace('## 人工备注', '## 人工备注  ');
  const { state, approve, read, submit } = await fixture(t, original);
  assert.equal((await approve()).status, 'approved');
  const initial = await read();
  assert.equal(initial.keyResults[0].progress.value, null);
  assert.equal(initial.keyResults[1].progress.status, 'unverified');
  assert.equal(initial.keyResults[1].progress.verifiedAt, null);
  const result = await submit(initial.snapshotId, first, {
    ...second,
    evidence: [
      { label: 'Report `2026`： **raw**', ref: 'https://example.test/a_b?run=1&name=x' },
    ],
  });
  assert.deepEqual(result, {
    status: 'applied',
    ...binding,
    updatedKrIds: ['KR-1', 'KR-2'],
  });
  assert.equal(state.applied, 1);
  assert.equal(state.requests[0].expected.content, original);
  const mask = (text) =>
    text.replace(
      /(<!-- sp-okr:progress:(KR-[0-9]+):start -->\r\n)[\s\S]*?(<!-- sp-okr:progress:\2:end -->)/g,
      '$1$3',
    );
  assert.equal(mask(state.content), mask(original));
  assert.equal(state.content.replaceAll('\r\n', '').includes('\n'), false);
  const stored = await read();
  assert.equal(stored.humanNotes, initial.humanNotes);
  assert.deepEqual(stored.keyResults[1].progress.evidence, [
    { label: 'Report `2026`： **raw**', ref: 'https://example.test/a_b?run=1&name=x' },
  ]);
});

test('rejects whole invalid batches and prohibits all other fields', async (t) => {
  const { state, approve, read, submit, ctx } = await fixture(t);
  await approve();
  const { snapshotId } = await read();
  const badUpdates = [
    { ...second, krId: 'KR-3' },
    { ...second, observation: { value: 0 } },
    { ...second, explanation: '<!-- sp-okr:definition:start -->' },
    { ...second, evidence: [{ label: 'proof', ref: 'page\n# new section' }] },
    { ...second, verifiedAt: '2026-02-31T10:00:00Z' },
    { ...second, verifiedAt: '2026-11-16T10:00:00' },
    { ...second, verifiedAt: '2026-11-16T10:00:00+25:00' },
    { ...second, evidence: [] },
    { ...second, target: 100 },
    first,
  ];
  for (const bad of badUpdates) {
    assert.equal((await submit(snapshotId, first, bad)).reason, 'invalid_update');
  }
  for (const field of ['content', 'projectCompleted', 'objective']) {
    assert.equal(
      (
        await update_progress(
          { ...binding, snapshotId, updates: [first], [field]: 'replace' },
          ctx,
        )
      ).reason,
      'invalid_request',
    );
  }
  assert.equal((await submit(snapshotId)).status, 'unchanged');
  assert.equal(state.requests.length, 0);
  assert.equal(state.content, template);
});

test('records regression, rejects stale time and keeps both forms of retry write-free', async (t) => {
  const { state, approve, read, submit } = await fixture(t);
  await approve();
  const { snapshotId } = await read();
  assert.equal((await submit(snapshotId, first, second)).status, 'applied');
  assert.equal((await submit(snapshotId, first, second)).status, 'unchanged');
  assert.equal((await submit(snapshotId, first)).reason, 'stale_snapshot');
  const next = await read();
  assert.equal((await submit(snapshotId, first, second)).reason, 'stale_snapshot');
  assert.equal(
    (await submit(next.snapshotId, { ...first, verifiedAt: '2026-11-17T00:00:00Z' }))
      .status,
    'unchanged',
  );
  assert.equal(
    (await submit(next.snapshotId, { ...first, observation: { value: 2 } })).reason,
    'new_evidence_required',
  );
  assert.equal(
    (
      await submit(next.snapshotId, {
        ...first,
        evidence: [{ label: 'Old source', ref: 'report:old' }],
        verifiedAt: '2026-11-16T01:59:59Z',
      })
    ).reason,
    'stale_evidence',
  );
  assert.equal(state.applied, 1);
  assert.equal(
    (
      await submit(
        next.snapshotId,
        update('KR-1', { value: 2.3 }, 'Run 2', 'report:2'),
        update('KR-2', { status: 'not_met' }, 'Run 2', 'report:2'),
      )
    ).status,
    'applied',
  );
  const regressed = await read();
  assert.equal(regressed.keyResults[0].progress.value, 2.3);
  assert.equal(regressed.keyResults[0].progress.previous.value, 0.9);
  assert.equal(regressed.keyResults[1].progress.status, 'not_met');
  const unchangedNumber = update(
    'KR-1',
    { value: 2.3 },
    'Run 3, same report path',
    'report:2',
  );
  assert.equal((await submit(regressed.snapshotId, unchangedNumber)).status, 'applied');
  assert.match((await read()).keyResults[0].progress.explanation, /数值未变/);
  assert.equal(state.applied, 3);
  assert.equal(state.requests.length, 3);
});

test('new human remarks are preserved, and a change after read causes a conflict', async (t) => {
  const { state, approve, read, submit } = await fixture(t);
  await approve();
  const stale = await read();
  state.content += '\nMy new notes.\n';
  assert.equal((await submit(stale.snapshotId, first)).reason, 'note_conflict');
  assert.equal(state.applied, 0);
  const fresh = await read();
  assert.equal(fresh.maintenanceState, 'ready');
  assert.match(fresh.humanNotes, /My new notes/);
  assert.equal((await submit(fresh.snapshotId, first)).status, 'applied');
  assert.match(state.content, /My new notes/);
  const untouched =
    /<!-- sp-okr:progress:KR-2:start -->[\s\S]+?<!-- sp-okr:progress:KR-2:end -->/;
  assert.equal(state.content.match(untouched)[0], template.match(untouched)[0]);
  const approvedContent = state.content;
  state.content = state.content.replace('Run 1', 'Human amended proof');
  const paused = await read();
  assert.equal(paused.reason, 'manual_takeover');
  assert.equal(paused.snapshotId, undefined);
  state.content = approvedContent;
  assert.equal((await read()).maintenanceState, 'paused');
  assert.equal((await approve()).status, 'approved');
  assert.equal((await read()).maintenanceState, 'ready');
});

test('a changed metric needs a reset before human reauthorization', async (t) => {
  const { state, approve, read, submit } = await fixture(t);
  await approve();
  const fresh = await read();
  await submit(fresh.snapshotId, first, second);
  state.content = state.content.replace('目标值：1', '目标值：2');
  const paused = await read();
  assert.equal(paused.reason, 'definition_changed');
  assert.equal(paused.definitionApproved, false);
  assert.equal(paused.keyResults[0].definition.target, 2);
  assert.equal(
    (
      await approve(({ previousDefinition, mustReset }) => {
        assert.match(previousDefinition, /目标值：1/);
        assert.deepEqual(mustReset, ['KR-1']);
        return true;
      })
    ).reason,
    'reset_required',
  );
  const section =
    /<!-- sp-okr:progress:KR-1:start -->[\s\S]+?<!-- sp-okr:progress:KR-1:end -->/;
  state.content = state.content.replace(section, template.match(section)[0]);
  assert.equal((await approve(() => false)).reason, 'operator_cancelled');
  assert.equal((await approve()).status, 'approved');
  const reapproved = await read();
  assert.equal(reapproved.keyResults[0].progress.verifiedAt, null);
  assert.equal(reapproved.keyResults[1].progress.status, 'met');
  assert.equal(state.applied, 1);
});

test('state corruption, deletion, moves, unexpected markers and oversized requests stop maintenance', async (t) => {
  const { state, approve, read, submit, ctx } = await fixture(t);
  assert.equal((await read()).reason, 'unregistered');
  state.content = template.replace('\n', '\r\n');
  assert.equal((await approve()).reason, 'invalid_note_format');
  state.content = template;
  await approve();
  const [file] = await readdir(ctx.directory);
  await writeFile(join(ctx.directory, file), '{"broken":"private"}');
  const broken = await read();
  assert.equal(broken.reason, 'invalid_local_state');
  assert.doesNotMatch(JSON.stringify(broken), /private/);
  assert.equal((await approve()).status, 'approved');
  state.content = template.replace('<!-- sp-okr:v1 -->', '<!-- sp-okr:v2 -->');
  assert.equal((await read()).reason, 'invalid_note_format');
  state.content = template;
  await approve();
  state.projectId = 'somewhere-else';
  assert.equal((await read()).reason, 'note_moved');
  state.projectId = binding.projectId;
  await approve();
  state.deleted = true;
  assert.equal((await read()).reason, 'note_not_found');
  state.deleted = false;
  state.content += '\n' + '界'.repeat(180_000);
  await approve();
  assert.equal((await submit((await read()).snapshotId, first)).reason, 'note_too_large');
  assert.equal(state.requests.length, 0);
});

test('the pre-conditional endpoint is never retried without expected', async (t) => {
  const { state, approve, read, submit } = await fixture(t);
  await approve();
  state.oldEndpoint = true;
  assert.equal(
    (await submit((await read()).snapshotId, first)).reason,
    'unsupported_conditional_write',
  );
  assert.equal(state.content, template);
  assert.equal(state.requests.length, 1);
  assert.equal(state.applied, 0);
});

test('a lost response confirms at most once, and a mismatch remains unresolved', async (t) => {
  const { state, approve, read, submit } = await fixture(t);
  await approve();
  state.dropResponse = true;
  const initial = await read();
  assert.equal((await submit(initial.snapshotId, first)).status, 'applied');
  const retry = await read();
  state.afterApply = () => {
    state.content += '\nChanged again during response.\n';
  };
  assert.equal((await submit(retry.snapshotId, second)).status, 'outcome_unknown');
  assert.equal((await read()).reason, 'outcome_unknown');
  assert.equal((await submit(retry.snapshotId, second)).status, 'outcome_unknown');
  assert.equal(state.requests.length, 2);
  assert.equal((await approve()).status, 'approved');
  assert.equal((await read()).keyResults[1].progress.status, 'met');
});

test('a killed process releases the binding and leaves the one pending update recoverable', async (t) => {
  const { state, approve, read, ctx, port } = await fixture(t);
  await approve();
  const { snapshotId } = await read();
  const input = { ...binding, snapshotId, updates: [first] };
  const reachedPatch = Promise.withResolvers();
  const continuePatch = Promise.withResolvers();
  state.afterApply = () => {
    reachedPatch.resolve();
    return continuePatch.promise;
  };
  state.dropResponse = true;
  const child = spawn(
    process.execPath,
    [
      '--input-type=module',
      '--eval',
      `
    import { update_progress } from ${JSON.stringify(new URL('./review.mjs', import.meta.url).href)};
    import { localRest } from ${JSON.stringify(new URL('./local-rest.mjs', import.meta.url).href)};
    await update_progress(${JSON.stringify(input)}, {
      directory: ${JSON.stringify(ctx.directory)}, rest: localRest(${JSON.stringify(authorization)}, ${port}),
    });
  `,
    ],
    { stdio: 'ignore' },
  );
  const exited = once(child, 'exit');
  try {
    await Promise.race([
      reachedPatch.promise,
      exited.then(() => assert.fail('Child exited before PATCH')),
    ]);
    assert.equal((await read()).reason, 'binding_busy');
    child.kill('SIGKILL');
    await exited;
  } finally {
    child.kill();
    continuePatch.resolve();
  }
  assert.equal((await update_progress(input, ctx)).status, 'applied');
  assert.equal((await update_progress(input, ctx)).status, 'unchanged');
  assert.equal((await read()).keyResults[0].progress.value, 0.9);
  assert.equal(state.requests.length, 1);
  assert.equal((await readdir(ctx.directory)).length, 1);
});

test('concurrent callers serialize and forgetting clears only the local state', async (t) => {
  const { state, approve, read, submit, ctx } = await fixture(t);
  await approve();
  const { snapshotId } = await read();
  const outcomes = await Promise.all([
    submit(snapshotId, first),
    submit(snapshotId, second),
  ]);
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), ['applied', 'blocked']);
  assert.equal(state.requests.length, 1);
  const lastContent = state.content;
  assert.equal((await forget(binding, ctx, () => true)).status, 'unregistered');
  assert.deepEqual(await readdir(ctx.directory), []);
  assert.equal((await read()).reason, 'unregistered');
  assert.equal(state.content, lastContent);
  const cli = spawnSync(process.execPath, [
    fileURLToPath(new URL('./cli.mjs', import.meta.url)),
    'authorize',
  ]);
  assert.match(cli.stdout.toString(), /unsupported_operation/);
});

test('the shared parser accepts a pre-frontend approval record without changing its fingerprints', async (t) => {
  const { ctx, read } = await fixture(t);
  const original = parseReview(template);
  const recordedApproval = {
    definitionText: original.definitionSection.fullText,
    definitionHash: 'b0d5c7e9b7829d3e90e641cde0f1b1cbfdbc2b7102c58d1d5539f2bf95592178',
    metrics: {
      'KR-1': '293f2d1cf1d09b0eafad274c81de3e90b620d9a55914cec3645efdeed1190456',
      'KR-2': '64bad30b0f68119f15313df691dcbd2c9cef5caeecbd75f65b55def4460fef1d',
    },
    progress: {
      'KR-1': 'd48412190e0d75ae8a1cbad0d3f1da28f02c670dbbf40d7a53999ad40d2867bd',
      'KR-2': 'ae24b184aa9524aad1db5c0454a7c6698a616a0a3f8d2af47702f428bb269e64',
    },
  };
  await writeFile(
    join(ctx.directory, `${digest(binding.noteId)}.json`),
    JSON.stringify({
      version: 1,
      ...binding,
      approved: recordedApproval,
      pause: null,
      snapshot: null,
      pending: null,
    }),
  );
  const result = await read();
  assert.equal(result.maintenanceState, 'ready');
  assert.equal(result.definitionApproved, true);
  assert.ok(result.snapshotId);
});

test('device-local maintenance inspection preserves snapshots and pause invalidates them', async (t) => {
  const { ctx, approve, read, submit } = await fixture(t);
  assert.equal((await inspectMaintenance(binding, ctx)).status, 'unregistered');
  await approve();
  const { snapshotId } = await read();
  assert.equal((await inspectMaintenance(binding, ctx)).status, 'ready');
  assert.equal((await submit(snapshotId, first)).status, 'applied');
  const next = await read();
  assert.equal((await pauseMaintenance(binding, ctx)).status, 'paused');
  assert.equal((await submit(next.snapshotId, second)).reason, 'manual_pause');
  assert.equal((await approve()).status, 'approved');
  assert.equal((await read()).maintenanceState, 'ready');
});

test('structured editing preserves remarks and unrelated progress, and a zero-result draft fails closed', () => {
  const original = template.replaceAll('\n', '\r\n');
  const review = parseReview(original);
  const bothVerified = saveManualProgress(
    saveManualProgress(original, review, first.krId, first),
    parseReview(saveManualProgress(original, review, first.krId, first)),
    second.krId,
    second,
  );
  const verified = parseReview(bothVerified);
  const next = saveReviewDefinition(bothVerified, verified.objective, [
    { krId: 'KR-1', definition: { ...verified.keyResults[0].definition, target: 3 } },
    verified.keyResults[1],
  ]);
  const updated = parseReview(next);
  assert.equal(updated.keyResults[0].progress.value, null);
  assert.equal(updated.keyResults[1].progress.status, 'met');
  assert.equal(
    updated.progressSections.get('KR-2').fullText,
    verified.progressSections.get('KR-2').fullText,
  );
  assert.equal(readReviewRemarks(next, updated), readReviewRemarks(original, review));
  const withRemarks = saveReviewRemarks(next, updated, 'Remarks\nSecond line.');
  assert.equal(
    readReviewRemarks(withRemarks, parseReview(withRemarks)),
    'Remarks\r\nSecond line.',
  );
  const draft = saveReviewDefinition(withRemarks, updated.objective, []);
  assert.equal(parseReview(draft, { allowDraft: true }).keyResults.length, 0);
  assert.throws(() => parseToolReview(draft), { reason: 'invalid_note_format' });
  const initialDraft = saveReviewDefinition(null, updated.objective, []);
  assert.equal(parseReview(initialDraft, { allowDraft: true }).keyResults.length, 0);
  assert.equal(
    parseToolReview(
      saveReviewDefinition(initialDraft, updated.objective, [verified.keyResults[0]]),
    ).keyResults.length,
    1,
  );
});
