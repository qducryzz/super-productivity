#!/usr/bin/env node
import { stdin, stdout } from 'node:process';
import { createInterface } from 'node:readline/promises';
import { localContext } from './config.mjs';
import { authorize, forget } from './review.mjs';

// Keep control characters from Markdown out of terminal commands and escapes.
const display = (text) =>
  text.replace(/[^\P{C}\r\n\t]/gu, (char) => `\\u{${char.codePointAt(0).toString(16)}}`);

const [command, projectId, noteId, ...extra] = process.argv.slice(2);
if (
  !stdin.isTTY ||
  !stdout.isTTY ||
  extra.length ||
  !projectId ||
  !noteId ||
  !['authorize', 'forget'].includes(command)
) {
  console.error(
    'From an interactive terminal, run: node tools/project-okr/operator.mjs authorize|forget PROJECT_ID NOTE_ID',
  );
  process.exitCode = 1;
} else {
  const terminal = createInterface({ input: stdin, output: stdout });
  try {
    const binding = { projectId, noteId };
    const ctx = localContext();
    const result =
      command === 'authorize'
        ? await authorize(
            binding,
            ctx,
            async ({ content, previousDefinition, pending, code, mustReset }) => {
              stdout.write(`\nCurrent complete note\n\n${display(content)}\n\n`);
              if (previousDefinition && !content.includes(previousDefinition)) {
                stdout.write(
                  `Previously approved definition\n\n${display(previousDefinition)}\n\n`,
                );
              }
              if (pending) {
                stdout.write(
                  'A previous write is unresolved. Verify the full note before accepting its current state.\n',
                );
              }
              if (mustReset.length) {
                stdout.write(
                  `Reset to 未验证 in the note before approving: ${mustReset.join(', ')}\n`,
                );
                return true;
              }
              stdout.write(
                'Verify the definitions and recorded progress, and confirm this is the designated writing device.\n',
              );
              return (
                (await terminal.question(
                  `Type approve ${code} to accept this note: `,
                )) === `approve ${code}`
              );
            },
          )
        : await forget(
            binding,
            ctx,
            async () =>
              (await terminal.question(
                'Type forget to remove the local binding and any pending write record: ',
              )) === 'forget',
          );
    stdout.write(`${result.status}${result.reason ? `: ${result.reason}` : ''}\n`);
    if (result.status === 'blocked') process.exitCode = 1;
  } finally {
    terminal.close();
  }
}
