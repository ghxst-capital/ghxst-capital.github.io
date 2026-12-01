import { calculate } from './ledger.mjs';
import { PAGES, VIEW_FEED } from './config.mjs';

const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });
const additionalData = utf8.encode('ghxst-capital/read-only-portfolio/v1');

function base64url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary)
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '');
}
function bytes(value) {
  return Uint8Array.from(
    atob(value.replaceAll('-', '+').replaceAll('_', '/')),
    (ch) => ch.charCodeAt(0)
  );
}
export const newViewKey = () =>
  base64url(crypto.getRandomValues(new Uint8Array(32)));
export function validKey(value) {
  return (
    typeof value === 'string' &&
    /^[a-zA-Z0-9_-]{43}$/.test(value) &&
    base64url(bytes(value)) === value
  );
}
export function sharingSettings(value) {
  if (value?.version !== 1 || (value.key !== null && !validKey(value.key)))
    throw new Error('The sharing settings could not be read.');
  return { version: 1, key: value.key };
}
export function viewerUrl(key) {
  if (!validKey(key)) throw new Error('The viewer link is incomplete.');
  const url = new URL(PAGES);
  url.searchParams.set('view', 'portfolio');
  url.hash = key;
  return url.href;
}

// Only the fields displayed by the dashboard can enter a viewer publication.
// Future private account metadata must stay in the owner repository.
export function viewerLedger(source) {
  calculate(source);
  return {
    version: 1,
    people: source.people.map(({ id, name }) => ({ id, name })),
    entries: source.entries.map(
      ({ id, date, type, person, amount, value, note }) => ({
        id,
        date,
        type,
        person,
        amount,
        value,
        note
      })
    )
  };
}
function importKey(key, use) {
  if (!validKey(key)) throw new Error('The viewer link is incomplete.');
  return crypto.subtle.importKey('raw', bytes(key), 'AES-GCM', false, [use]);
}
export async function sealLedger(source, key) {
  const plain = utf8.encode(JSON.stringify(viewerLedger(source)));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData },
    await importKey(key, 'encrypt'),
    plain
  );
  return {
    version: 1,
    iv: base64url(iv),
    ciphertext: base64url(new Uint8Array(ciphertext))
  };
}
export class InactiveLink extends Error {
  constructor() {
    super(
      'This link is inactive. Ask the portfolio owner for the current viewer link.'
    );
  }
}
export async function openLedger(envelope, key) {
  if (
    envelope?.version !== 1 ||
    typeof envelope.ciphertext !== 'string' ||
    typeof envelope.iv !== 'string' ||
    !/^[a-zA-Z0-9_-]{16}$/.test(envelope.iv)
  )
    throw new InactiveLink();
  let plain;
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes(envelope.iv), additionalData },
      await importKey(key, 'decrypt'),
      bytes(envelope.ciphertext)
    );
  } catch {
    throw new InactiveLink();
  }
  return viewerLedger(JSON.parse(fromUtf8.decode(plain)));
}
let retryAt = 0;
function limitMessage() {
  return new Error(
    'GitHub is limiting refreshes. Try again after ' +
      new Date(retryAt).toLocaleTimeString([], {
        hour: 'numeric',
        minute: '2-digit'
      }) +
      '.'
  );
}
export async function readEnvelope() {
  if (Date.now() < retryAt) throw limitMessage();
  const url = new URL(VIEW_FEED);
  url.searchParams.set('check', String(Date.now()));
  let response;
  try {
    response = await fetch(url, {
      method: 'GET',
      credentials: 'omit',
      redirect: 'error',
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github.raw+json' },
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(12000)
    });
  } catch {
    throw new Error(
      'Could not check for updates. Check your internet connection and retry.'
    );
  }
  if (response.status === 404) throw new InactiveLink();
  if (
    response.status === 429 ||
    (response.status === 403 &&
      response.headers.get('x-ratelimit-remaining') === '0')
  ) {
    retryAt = Math.max(
      Date.now() + 60000,
      Number(response.headers.get('x-ratelimit-reset')) * 1000 || 0
    );
    throw limitMessage();
  }
  if (!response.ok)
    throw new Error(
      'The shared portfolio is temporarily unavailable. Try again shortly.'
    );
  return response.json();
}
export function viewerConnection(key) {
  // This client has only an anonymous public GET and a local decryption key.
  // It has no private GitHub credential, pairing channel, or write method.
  return {
    mode: 'viewer',
    async read() {
      if (!validKey(key)) throw new InactiveLink();
      const envelope = await readEnvelope();
      return { state: await openLedger(envelope, key), sha: envelope.iv };
    }
  };
}
