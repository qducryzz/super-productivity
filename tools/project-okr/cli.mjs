#!/usr/bin/env node
import { stdin, stdout } from 'node:process';
import { localContext } from './config.mjs';
import { bodyLimit } from './local-rest.mjs';
import { read_review, update_progress } from './review.mjs';

const blocked = (reason) => ({
  status: 'blocked',
  projectId: null,
  noteId: null,
  reason,
});
const [command, ...extra] = process.argv.slice(2);
let result;
if (extra.length || !['read_review', 'update_progress'].includes(command)) {
  result = blocked('unsupported_operation');
} else {
  const chunks = [];
  let bytes = 0;
  let input;
  try {
    for await (const chunk of stdin) {
      bytes += chunk.length;
      if (bytes > bodyLimit) throw new Error();
      chunks.push(chunk);
    }
    input = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)),
    );
  } catch {
    result = blocked(bytes > bodyLimit ? 'request_too_large' : 'invalid_request');
  }
  if (!result) {
    const operation = command === 'read_review' ? read_review : update_progress;
    result = await operation(input, localContext());
  }
}
stdout.write(`${JSON.stringify(result)}\n`);
