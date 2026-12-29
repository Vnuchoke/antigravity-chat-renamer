import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const CLI_PATH = join(REPO_ROOT, 'dist', 'conv-cli.mjs');
const PKG_VERSION = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8')).version;

const CSRF = 'test-csrf-token-123';
let server;
let baseAddress;
const requests = [];
let mockHandler = () => ({ status: 404, body: { error: 'unhandled' } });

function runCli(args, { input, env = {} } = {}) {
  const fullEnv = {
    ...process.env,
    ANTIGRAVITY_LS_ADDRESS: baseAddress,
    ANTIGRAVITY_CSRF_TOKEN: CSRF,
    ANTIGRAVITY_CONVERSATION_ID: 'conv-default',
    ...env,
  };

  return new Promise((resolveRun, rejectRun) => {
    const child = spawn(process.execPath, [CLI_PATH, ...args], {
      env: fullEnv,
      cwd: tmpdir(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    const stdoutChunks = [];
    const stderrChunks = [];
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      rejectRun(new Error(`conv-cli timed out for args: ${args.join(' ')}`));
    }, 10_000);

    child.stdout.on('data', (chunk) => stdoutChunks.push(chunk));
    child.stderr.on('data', (chunk) => stderrChunks.push(chunk));
    child.on('error', (err) => {
      clearTimeout(timer);
      rejectRun(err);
    });
    child.on('close', (status) => {
      clearTimeout(timer);
      resolveRun({
        status,
        stdout: Buffer.concat(stdoutChunks).toString('utf8'),
        stderr: Buffer.concat(stderrChunks).toString('utf8'),
      });
    });

    if (input !== undefined) {
      child.stdin.write(input, 'utf8');
    }
    child.stdin.end();
  });
}

function parseJson(str) {
  return JSON.parse(str.trim());
}

before(async () => {
  server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString('utf8');
    const body = rawBody ? JSON.parse(rawBody) : {};
    requests.push({
      url: req.url,
      method: req.method,
      headers: req.headers,
      body,
    });

    const reply = mockHandler(req.url, body, req.headers);
    res.writeHead(reply.status ?? 200, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(typeof reply.body === 'string' ? reply.body : JSON.stringify(reply.body ?? {}));
  });

  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const addr = server.address();
  baseAddress = `127.0.0.1:${addr.port}`;
});

after(async () => {
  if (server) {
    server.closeAllConnections?.();
    await new Promise((resolveClose) => server.close(resolveClose));
  }
});

describe('dist/conv-cli.mjs', () => {
  it('supports --version without env vars', async () => {
    const res = await runCli(['--version'], {
      env: { ANTIGRAVITY_LS_ADDRESS: '', ANTIGRAVITY_CSRF_TOKEN: '' },
    });
    assert.equal(res.status, 0);
    const out = parseJson(res.stdout);
    assert.equal(out.ok, true);
    assert.equal(out.version, PKG_VERSION);
  });

  it('exits 3 with MISSING_ENV when address or CSRF token is missing', async () => {
    const r1 = await runCli(['get'], { env: { ANTIGRAVITY_LS_ADDRESS: '' } });
    assert.equal(r1.status, 3);
    assert.equal(parseJson(r1.stderr).code, 'MISSING_ENV');

    const r2 = await runCli(['get'], { env: { ANTIGRAVITY_CSRF_TOKEN: '' } });
    assert.equal(r2.status, 3);
    assert.equal(parseJson(r2.stderr).code, 'MISSING_ENV');
  });

  it('gets a conversation and accepts http:// URL scheme', async () => {
    requests.length = 0;
    mockHandler = (url, body) => {
      assert.equal(url, '/product.v1.ConversationService/GetConversation');
      return {
        body: {
          id: body.conversationId,
          annotations: { title: 'Hello World', tags: ['docs'], pinned: true, starred: false, archived: false },
          state: { summary: 'A test chat', runState: 'IDLE', updateTime: '2026-01-01T00:00:00Z' },
        },
      };
    };

    const res = await runCli(['get', '--conv-id', 'conv-42'], {
      env: { ANTIGRAVITY_LS_ADDRESS: `http://${baseAddress}/` },
    });
    assert.equal(res.status, 0);
    const out = parseJson(res.stdout);
    assert.equal(out.ok, true);
    assert.equal(out.conversationId, 'conv-42');
    assert.equal(out.title, 'Hello World');
    assert.equal(out.pinned, true);
    assert.deepEqual(out.tags, ['docs']);
    assert.equal(requests[0].headers['x-antigravity-csrf-token'], CSRF);
    assert.equal(requests[0].headers['connect-protocol-version'], '1');
  });

  it('renames via --title-b64 preserving Cyrillic, emoji, quotes, $, backticks, sanitizing BiDi/newlines, and capping 120 chars', async () => {
    let lastUpdatedTitle = '';
    mockHandler = (url, body) => {
      if (url.endsWith('/GetConversation')) {
        return { body: { id: body.conversationId, annotations: { title: 'Old' } } };
      }
      lastUpdatedTitle = body.annotations.title;
      return { body: { id: body.conversationId, annotations: { title: lastUpdatedTitle } } };
    };

    const tricky = '🚀 Фикс \'auth\' ‘a’ ’b’ "prod" $HOME `id`\r\n\t\u202Eок';
    const b64 = Buffer.from(tricky, 'utf8').toString('base64');
    const res = await runCli(['rename', '--title-b64', b64]);
    assert.equal(res.status, 0);
    const out = parseJson(res.stdout);
    assert.equal(out.previousTitle, 'Old');
    assert.equal(out.newTitle, '🚀 Фикс \'auth\' ‘a’ ’b’ "prod" $HOME `id` ок');
    assert.equal(lastUpdatedTitle.includes('\u202E'), false);
    assert.equal(lastUpdatedTitle.includes('\n'), false);

    // 120 code-point cap with emoji.
    const longB64 = Buffer.from('🚀'.repeat(140), 'utf8').toString('base64');
    const rCap = await runCli(['rename', '--title-b64', longB64]);
    assert.equal(rCap.status, 0);
    assert.equal(Array.from(parseJson(rCap.stdout).newTitle).length, 120);
  });

  it('renames via --stdin and --clear', async () => {
    mockHandler = (url, body) => {
      if (url.endsWith('/GetConversation')) {
        return { body: { id: body.conversationId, annotations: { title: 'Before' } } };
      }
      return { body: { id: body.conversationId, annotations: { title: body.annotations.title } } };
    };

    const rStdin = await runCli(['rename', '--stdin'], { input: 'Title from stdin 🚀\n' });
    assert.equal(rStdin.status, 0);
    assert.equal(parseJson(rStdin.stdout).newTitle, 'Title from stdin 🚀');

    const rClear = await runCli(['rename', '--clear']);
    assert.equal(rClear.status, 0);
    assert.equal(parseJson(rClear.stdout).newTitle, '');
  });

  it('exits 4 with CONV_MISMATCH on --expected-conv-id mismatch', async () => {
    const res = await runCli(['rename', '--title', 'Nope', '--conv-id', 'actual-id', '--expected-conv-id', 'other-id']);
    assert.equal(res.status, 4);
    assert.equal(parseJson(res.stderr).code, 'CONV_MISMATCH');
  });

  it('exits 2 with SANDBOX_BLOCKED on HTTP 403 or "Port ... not allowed for HTTP"', async () => {
    mockHandler = () => ({ status: 403, body: { error: 'forbidden' } });
    const r403 = await runCli(['get']);
    assert.equal(r403.status, 2);
    assert.equal(parseJson(r403.stderr).code, 'SANDBOX_BLOCKED');

    mockHandler = () => ({ status: 400, body: 'Port 54321 not allowed for HTTP' });
    const rPort = await runCli(['get']);
    assert.equal(rPort.status, 2);
    assert.equal(parseJson(rPort.stderr).code, 'SANDBOX_BLOCKED');
  });

  it('organizes metadata (--tags, --pin, --star, --archive, --group, --clear-group)', async () => {
    let sentAnnotations = null;
    mockHandler = (url, body) => {
      assert.equal(url, '/product.v1.ConversationService/UpdateConversation');
      sentAnnotations = body.annotations;
      return { body: { id: body.conversationId, annotations: sentAnnotations } };
    };

    const r1 = await runCli([
      'organize',
      '--tags',
      'bug, auth, bug',
      '--pin',
      '--star',
      '--archive',
      '--group',
      'grp-alpha',
    ]);
    assert.equal(r1.status, 0);
    assert.deepEqual(sentAnnotations, {
      tags: ['bug', 'auth'],
      pinned: true,
      starred: true,
      archived: true,
      conversationGroupId: 'grp-alpha',
    });

    const r2 = await runCli(['organize', '--clear-group']);
    assert.equal(r2.status, 0);
    assert.deepEqual(sentAnnotations, { conversationGroupId: '' });
  });

  it('lists conversations with --root-only, --tag, and --all multi-page pagination', async () => {
    const pages = [];
    mockHandler = (url, body) => {
      assert.equal(url, '/product.v1.ConversationService/ListConversations');
      pages.push(body);
      if (!body.pageToken) {
        return {
          body: {
            conversations: [{ id: 'c1', annotations: { title: 'One', tags: ['bug'] } }],
            nextPageToken: 'tok-2',
          },
        };
      }
      return {
        body: {
          conversations: [{ id: 'c2', annotations: { title: 'Two', tags: ['bug'] } }],
          nextPageToken: '',
        },
      };
    };

    const res = await runCli(['list', '--root-only', '--tag', 'bug', '--all']);
    assert.equal(res.status, 0);
    const out = parseJson(res.stdout);
    assert.equal(out.count, 2);
    assert.deepEqual(
      out.conversations.map((c) => c.conversationId),
      ['c1', 'c2'],
    );
    assert.equal(pages.length, 2);
    assert.equal(pages[0].parentConversationId, '');
    assert.deepEqual(pages[0].tags, ['bug']);
    assert.equal(pages[1].pageToken, 'tok-2');
  });

  it('handles batch-update --stdin with partial success and error isolation', async () => {
    mockHandler = (url, body) => {
      if (body.conversationId === 'bad-rpc') {
        return { status: 500, body: { error: 'boom' } };
      }
      return { body: { id: body.conversationId, annotations: body.annotations } };
    };

    const batch = [
      { conversationId: 'ok-1', title: 'Renamed One', tags: ['feature'] },
      { conversationId: '', title: 'Missing ID' },
      { conversationId: 'bad-rpc', title: 'Will Fail' },
      { conversationId: 'empty-fields' },
      { conversationId: 'ok-2', pinned: true },
    ];
    const res = await runCli(['batch-update', '--stdin'], { input: JSON.stringify(batch) });
    assert.equal(res.status, 0);
    const out = parseJson(res.stdout);
    assert.equal(out.ok, true);
    assert.equal(out.total, 5);
    assert.equal(out.succeeded, 2);
    assert.equal(out.failed, 3);
    assert.equal(out.results[0].ok, true);
    assert.equal(out.results[1].ok, false);
    assert.equal(out.results[2].ok, false);
    assert.equal(out.results[2].code, 'HTTP_ERROR');
    assert.equal(out.results[3].ok, false);
    assert.equal(out.results[4].ok, true);
  });
});
