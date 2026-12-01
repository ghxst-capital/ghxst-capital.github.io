import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { calculate } from '../site/ledger.mjs';
import { SHARING_ENDPOINT } from '../site/config.mjs';
import { connection, encodeState } from '../site/storage.mjs';
import {
  InactiveLink,
  newViewKey,
  openLedger,
  sealLedger,
  sharingSettings,
  validKey,
  viewerConnection,
  viewerLedger,
  viewerUrl
} from '../site/sharing.mjs';

const ledger = {
  version: 1,
  externalAccount: 'private-account-metadata',
  people: [
    { id: 'first', name: 'Member One', privateId: 'hidden-profile' },
    { id: 'second', name: 'Member Two' }
  ],
  entries: [
    {
      id: 'a',
      date: '2025-01-01',
      type: 'opening',
      person: 'first',
      amount: 10000,
      value: 10000,
      note: 'Opening contribution'
    },
    {
      id: 'b',
      date: '2025-01-02',
      type: 'deposit',
      person: 'second',
      amount: 5000,
      value: 14000,
      note: 'Second contribution',
      privateRef: 'hidden-receipt'
    }
  ]
};

test('authorized viewers see the same accounting, contributors, entries and notes', () => {
  const state = viewerLedger(ledger);
  assert.deepEqual(
    state.people.map((p) => p.name),
    ['Member One', 'Member Two']
  );
  assert.deepEqual(
    state.entries.map((e) => e.note),
    ledger.entries.map((e) => e.note)
  );
  const model = calculate(state),
    owner = calculate(ledger);
  assert.equal(model.periodReturn, owner.periodReturn);
  assert.equal(model.gain, -1000);
  assert.deepEqual(
    model.people.map((p) => p.value),
    owner.people.map((p) => p.value)
  );
  assert.doesNotMatch(JSON.stringify(state), /hidden-|private-account/);
});
test('viewer keys are canonical and travel only in the URL fragment', () => {
  const key = newViewKey(),
    url = new URL(viewerUrl(key));
  assert.equal(url.origin, 'https://ghxst-capital.github.io');
  assert.equal(url.hash.slice(1), key);
  url.hash = '';
  assert.ok(!url.href.includes(key));
  assert.equal(validKey('a'.repeat(42) + 'B'), false);
  for (const malformed of [
    undefined,
    {},
    { version: 1 },
    { version: 1, key: 'wrong' }
  ])
    assert.throws(() => sharingSettings(malformed));
});
test('only the matching viewer key opens the authenticated encrypted publication', async () => {
  const key = newViewKey();
  const first = await sealLedger(ledger, key),
    second = await sealLedger(ledger, key);
  assert.notEqual(first.iv, second.iv);
  assert.notEqual(first.ciphertext, second.ciphertext);
  assert.deepEqual(Object.keys(first).sort(), ['ciphertext', 'iv', 'version']);
  assert.ok(!JSON.stringify(first).includes(key));
  assert.deepEqual(await openLedger(first, key), viewerLedger(ledger));
  await assert.rejects(openLedger(first, newViewKey()), InactiveLink);
  await assert.rejects(
    openLedger(
      {
        ...first,
        ciphertext:
          (first.ciphertext[0] === 'A' ? 'B' : 'A') + first.ciphertext.slice(1)
      },
      key
    ),
    InactiveLink
  );
  await assert.rejects(
    openLedger({ version: 1, disabled: true }, key),
    InactiveLink
  );
});
test('a viewer can make anonymous public GET requests only', async (t) => {
  const key = newViewKey(),
    sealed = await sealLedger(ledger, key);
  let requests = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    requests++;
    assert.equal(url.origin, 'https://api.github.com');
    assert.equal(
      url.pathname,
      '/repos/nikspiks-101/ghxst-portfolio-views/contents/portfolio.json'
    );
    assert.equal(options.method, 'GET');
    assert.equal(options.credentials, 'omit');
    assert.equal(options.referrerPolicy, 'no-referrer');
    assert.ok(!JSON.stringify([url.href, options]).includes(key));
    assert.deepEqual(options.headers, {
      Accept: 'application/vnd.github.raw+json'
    });
    return Response.json(sealed);
  });
  const viewer = viewerConnection(key);
  assert.deepEqual(Object.keys(viewer).sort(), ['mode', 'read']);
  assert.deepEqual((await viewer.read()).state, viewerLedger(ledger));
  await assert.rejects(viewerConnection('broken').read(), InactiveLink);
  assert.equal(requests, 1);
});
test('token-based owners use versioned private settings with conflict detection', async (t) => {
  const owner = connection('github', 'test-owner');
  let settings = { version: 1, key: null },
    sha = 'original';
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.github.com');
    assert.equal(options.headers.Authorization, 'Bearer test-owner');
    if (!options.method) {
      assert.equal(url, SHARING_ENDPOINT + '?ref=main');
      return Response.json({ content: encodeState(settings), sha });
    }
    assert.equal(url, SHARING_ENDPOINT);
    assert.equal(options.method, 'PUT');
    const body = JSON.parse(options.body);
    assert.equal(body.branch, 'main');
    if (body.sha !== sha) return Response.json({}, { status: 409 });
    settings = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
    sha = 'next';
    return Response.json({ content: { sha } });
  });
  const before = await owner.readSharing(),
    key = newViewKey();
  const after = await owner.saveSharing(before.sha, { version: 1, key });
  assert.equal(after.settings.key, key);
  assert.deepEqual(await owner.readSharing(), after);
  await assert.rejects(
    owner.saveSharing(before.sha, { version: 1, key: null }),
    /Sharing changed/
  );
  assert.equal((await owner.readSharing()).settings.key, key);
});
test('publisher refreshes changes, rotates access, and removes an inactive feed', async (t) => {
  const temp = await mkdtemp(join(tmpdir(), 'ghxst-publish-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const source = join(temp, 'source'),
    feed = join(temp, 'feed');
  await Promise.all([mkdir(source), mkdir(feed)]);
  const put = (name, object) =>
    writeFile(join(source, name), JSON.stringify(object));
  const update = () =>
    execFileSync(process.execPath, [
      fileURLToPath(new URL('../scripts/publish-view.mjs', import.meta.url)),
      source,
      feed
    ]);
  const output = async () =>
    JSON.parse(await readFile(join(feed, 'portfolio.json'), 'utf8'));
  const key = newViewKey();
  await put('ledger.json', ledger);
  await put('sharing.json', { version: 1, key });
  update();
  const first = await output();
  update();
  assert.deepEqual(await output(), first);
  const changed = structuredClone(ledger);
  changed.entries.at(-1).value += 100;
  await put('ledger.json', changed);
  update();
  assert.equal(
    (await openLedger(await output(), key)).entries.at(-1).value,
    14100
  );
  const newKey = newViewKey();
  await put('sharing.json', { version: 1, key: newKey });
  update();
  await assert.rejects(openLedger(await output(), key), InactiveLink);
  assert.deepEqual(
    await openLedger(await output(), newKey),
    viewerLedger(changed)
  );
  await put('sharing.json', { version: 1, key: null });
  update();
  assert.deepEqual(await output(), { version: 1, disabled: true });
});
