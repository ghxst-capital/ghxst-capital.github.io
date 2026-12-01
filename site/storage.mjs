import { applyChange, calculate } from './ledger.mjs';
import { ENDPOINT, LOCAL, SHARING_ENDPOINT } from './config.mjs';
import { sharingSettings } from './sharing.mjs';

const encoder = new TextEncoder(),
  decoder = new TextDecoder();
export function encodeState(s) {
  const bytes = encoder.encode(JSON.stringify(s, null, 2) + '\n');
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192)
    binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
}
function decode(content) {
  return JSON.parse(
    decoder.decode(Uint8Array.from(atob(content), (ch) => ch.charCodeAt(0)))
  );
}
export function decodeState(content) {
  const state = decode(content);
  calculate(state);
  return state;
}
const NETWORK = 'Could not reach the ledger. Check your connection and retry.';
export function pairedConnection() {
  return new Promise((resolve, reject) => {
    const hello = () =>
      window.parent.postMessage({ type: 'ghxst-connect' }, LOCAL);
    const retry = setInterval(hello, 500);
    const timeout = setTimeout(() => {
      clearInterval(retry);
      window.removeEventListener('message', onMessage);
      reject(
        new Error(
          'The Mac session could not open. Use the local dashboard to reconnect.'
        )
      );
    }, 10000);
    function onMessage(e) {
      if (
        e.source !== window.parent ||
        e.origin !== LOCAL ||
        e.data?.type !== 'ghxst-paired' ||
        !e.ports[0]
      )
        return;
      clearTimeout(timeout);
      clearInterval(retry);
      window.removeEventListener('message', onMessage);
      const port = e.ports[0],
        requests = new Map();
      port.onmessage = ({ data }) => {
        const pending = requests.get(data.id);
        if (!pending) return;
        requests.delete(data.id);
        clearTimeout(pending.timer);
        if (data.error) pending.reject(new Error(data.error));
        else pending.resolve(data.packet);
      };
      function call(action, details = {}) {
        return new Promise((resolve, reject) => {
          const id = crypto.randomUUID(),
            timer = setTimeout(() => {
              requests.delete(id);
              reject(new Error(NETWORK));
            }, 25000);
          requests.set(id, { resolve, reject, timer });
          port.postMessage({ id, action, ...details });
        });
      }
      resolve({
        mode: 'mac',
        read: () => call('read'),
        save: (packet, change) => call('save', { sha: packet.sha, change }),
        readSharing: () => call('readSharing'),
        saveSharing: (sha, settings) =>
          call('saveSharing', { sha, settings: sharingSettings(settings) }),
        close: () => port.close()
      });
    }
    window.addEventListener('message', onMessage);
    hello();
  });
}
export function connection(mode, token) {
  const macOrigin =
    globalThis.location?.hostname === '127.0.0.1'
      ? globalThis.location.origin
      : LOCAL;
  async function request(url, options = {}) {
    let response;
    try {
      response = await fetch(url, {
        ...options,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(22000),
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
          ...options.headers
        }
      });
    } catch {
      throw new Error(
        mode === 'mac'
          ? 'The Mac connection is unavailable. Open the local dashboard or reconnect to this Mac.'
          : NETWORK
      );
    }
    if (!response.ok) {
      if (
        response.status === 409 ||
        (response.status === 422 && mode === 'github')
      )
        throw new Error(
          url.includes('sharing')
            ? 'Sharing changed on another device. Reopen Share to see the current link.'
            : 'The ledger changed. Refresh the latest entries, review your inputs and save again.'
        );
      if ([401, 403, 404].includes(response.status))
        throw new Error(
          mode === 'mac'
            ? 'Your Mac session has expired. Reconnect to open the portfolio.'
            : 'GitHub could not open the private ledger. Check the token, repository selection and Contents permission.'
        );
      let detail;
      try {
        detail = await response.json();
      } catch {}
      throw new Error(mode === 'mac' && detail?.error ? detail.error : NETWORK);
    }
    return response.json();
  }
  async function read() {
    if (mode === 'mac') {
      const packet = await request(macOrigin + '/api/ledger');
      calculate(packet.state);
      return packet;
    }
    const file = await request(ENDPOINT + '?ref=main');
    return { state: decodeState(file.content), sha: file.sha };
  }
  async function save(packet, change) {
    const state = applyChange(packet.state, change);
    if (mode === 'mac')
      return request(macOrigin + '/api/ledger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha: packet.sha, change })
      });
    if (JSON.stringify(state) === JSON.stringify(packet.state)) return packet;
    const response = await request(ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Update portfolio ledger',
        content: encodeState(state),
        sha: packet.sha,
        branch: 'main'
      })
    });
    return { state, sha: response.content.sha };
  }
  async function readSharing() {
    if (mode === 'mac') return request(macOrigin + '/api/sharing');
    const file = await request(SHARING_ENDPOINT + '?ref=main');
    return { settings: sharingSettings(decode(file.content)), sha: file.sha };
  }
  async function saveSharing(sha, value) {
    const settings = sharingSettings(value);
    if (mode === 'mac')
      return request(macOrigin + '/api/sharing', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sha, settings })
      });
    const file = await request(SHARING_ENDPOINT, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Update viewer access',
        branch: 'main',
        sha,
        content: encodeState(settings)
      })
    });
    return { settings, sha: file.content.sha };
  }
  return { read, save, readSharing, saveSharing, mode };
}
