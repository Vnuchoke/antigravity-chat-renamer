async function readStdin() {
  process.stdin.setEncoding('utf8');
  let data = '';
  for await (const chunk of process.stdin) {
    data += chunk;
  }
  return data;
}

function respond(obj) {
  process.stdout.write(`${JSON.stringify(obj)}\n`);
}

async function main() {
  let raw = '';
  try {
    raw = (await readStdin()).trim();
  } catch {
    respond({});
    return;
  }

  if (!raw) {
    respond({});
    return;
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    respond({});
    return;
  }

  if (!payload || typeof payload !== 'object') {
    respond({});
    return;
  }

  // Prevent infinite loop: Stop hook already forced a continuation in this turn.
  if (payload.continuationActive === true) {
    respond({});
    return;
  }

  // Trigger only on normal turn completion (skip cancellations, errors, limits).
  if (payload.terminationReason !== 'NO_TOOL_CALL') {
    respond({});
    return;
  }

  // Skip if the user prompt mentions the rename-ai skill.
  const lastUserInput = typeof payload.lastUserInput === 'string' ? payload.lastUserInput : '';
  if (/rename-ai/i.test(lastUserInput)) {
    respond({});
    return;
  }

  respond({
    decision: 'continue',
    reason:
      'Auto-rename hook: invoke the `rename-ai` skill (`skills/rename-ai/SKILL.md`) to update the current conversation title based on the conversation so far, and sync the Rename Chat side panel via `chat-renamer_renamer/record_rename_state`. Reply only with the single short confirmation line from the skill; do not repeat your previous response.',
  });
}

main().catch(() => respond({}));
