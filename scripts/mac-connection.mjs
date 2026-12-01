import http from 'node:http';
import { randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { applyChange, calculate } from '../site/ledger.mjs';
import { sharingSettings } from '../site/sharing.mjs';
import { OWNER, DATA_REPO, LOCAL, PAGES } from '../site/config.mjs';

const files = fileURLToPath(new URL('../site/', import.meta.url)),
  local = new URL(LOCAL);
if (process.env.GHXST_LOCAL_PORT) local.port = process.env.GHXST_LOCAL_PORT;
const branch = process.env.GHXST_DATA_BRANCH || 'main';
const origins = new Set([local.origin]);
const sessions = new Map(),
  acceptedHost = local.host;
const contents = 'repos/' + OWNER + '/' + DATA_REPO + '/contents/';
const headers = {
  'Cache-Control': 'no-store',
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY'
};
function gh(method, filename, data) {
  return new Promise((resolve, reject) => {
    const args = [
      'api',
      '-X',
      method,
      contents +
        filename +
        (method === 'GET' ? '?ref=' + encodeURIComponent(branch) : ''),
      '--header',
      'Accept: application/vnd.github+json'
    ];
    if (data) args.push('--input', '-');
    const child = execFile(
      process.env.GHXST_GH || 'gh',
      args,
      {
        timeout: 18000,
        maxBuffer: 6 * 1024 * 1024,
        env: { ...process.env, GH_PROMPT_DISABLED: '1' }
      },
      (error, out, stderr) => {
        if (error) {
          const conflict = /HTTP (409|422)/.test(stderr);
          reject(
            Object.assign(
              new Error(
                conflict
                  ? 'The ledger changed. Refresh and review your inputs before saving.'
                  : 'GitHub could not open or save the private ledger. Check the Mac connection and retry.'
              ),
              { status: conflict ? 409 : 502 }
            )
          );
        } else {
          try {
            resolve(JSON.parse(out));
          } catch {
            reject(
              new Error('The private ledger returned an unreadable response.')
            );
          }
        }
      }
    );
    child.stdin.on('error', () => {});
    child.stdin.end(data ? JSON.stringify(data) : undefined);
  });
}
async function readLedger() {
  const file = await gh('GET', 'ledger.json');
  const state = JSON.parse(
    Buffer.from(file.content, 'base64').toString('utf8')
  );
  calculate(state);
  return { state, sha: file.sha };
}
async function readSharing() {
  const file = await gh('GET', 'sharing.json');
  const settings = sharingSettings(
    JSON.parse(Buffer.from(file.content, 'base64').toString('utf8'))
  );
  return { settings, sha: file.sha };
}
function issueToken(origin) {
  for (const [key, s] of sessions)
    if (s.expires < Date.now()) sessions.delete(key);
  const token = randomBytes(32).toString('base64url');
  sessions.set(token, { origin, expires: Date.now() + 12 * 60 * 60 * 1000 });
  return token;
}
async function body(req) {
  let text = '';
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 8000)
      throw Object.assign(new Error('The entry is too large.'), {
        status: 413
      });
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('The entry could not be read.');
  }
}
function send(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
const server = http.createServer(async (req, res) => {
  for (const [k, v] of Object.entries(headers)) res.setHeader(k, v);
  if (req.headers.host !== acceptedHost)
    return send(res, 403, { error: 'Use the local tracker address.' });
  const url = new URL(req.url, LOCAL),
    origin = req.headers.origin;
  if (origin && !origins.has(origin))
    return send(res, 403, { error: 'This origin is unavailable.' });
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
  if (
    req.method === 'OPTIONS' &&
    ['/api/ledger', '/api/sharing'].includes(url.pathname) &&
    origins.has(origin)
  ) {
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Allow-Private-Network': 'true',
      'Access-Control-Max-Age': '600'
    });
    return res.end();
  }
  try {
    if (req.method === 'GET' && ['/', '/open'].includes(url.pathname)) {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; frame-src " +
          PAGES +
          "; frame-ancestors 'none'; base-uri 'none'"
      });
      return res.end(
        '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="mac-session" content="' +
          issueToken(local.origin) +
          '"><title>Portfolio · Ghxst Capital Management</title><style>html,body{height:100%;margin:0;background:#101310;color:#e6ecdf;font:16px system-ui}iframe{display:block;width:100%;height:100%;border:0}aside{position:fixed;bottom:1rem;left:1rem;padding:1rem;background:#253024;border-radius:.6rem}a{color:#b7fa78}</style></head><body><iframe title="Ghxst portfolio on GitHub Pages" allow="clipboard-write" src="' +
          PAGES +
          '#mac" referrerpolicy="no-referrer"></iframe><aside hidden>The hosted dashboard is taking longer to open. <a href="/local">Open the local dashboard</a></aside><script type="module" src="/paired-window.mjs"></script></body></html>'
      );
    }
    if (req.method === 'GET' && url.pathname === '/paired-window.mjs') {
      res.writeHead(200, { 'Content-Type': 'text/javascript' });
      return res.end(
        await readFile(new URL('./paired-window.mjs', import.meta.url))
      );
    }
    if (req.method === 'GET' && url.pathname === '/local') {
      res.writeHead(303, {
        Location: local.origin + '/app/#pair=' + issueToken(local.origin)
      });
      return res.end();
    }
    if (req.method === 'GET' && url.pathname.startsWith('/app/')) {
      const requested = url.pathname.slice(5) || 'index.html';
      if (!/^[a-z0-9.-]+$/.test(requested) || requested.startsWith('.'))
        return send(res, 404, {});
      const type = {
        '.html': 'text/html',
        '.mjs': 'text/javascript',
        '.css': 'text/css',
        '.svg': 'image/svg+xml',
        '.woff2': 'font/woff2'
      }[path.extname(requested)];
      if (!type) return send(res, 404, {});
      let file;
      try {
        file = await readFile(path.join(files, requested));
      } catch {
        return send(res, 404, {});
      }
      res.writeHead(200, { 'Content-Type': type });
      return res.end(file);
    }
    if (!['/api/ledger', '/api/sharing'].includes(url.pathname))
      return send(res, 404, {});
    const token = req.headers.authorization?.match(
        /^Bearer ([-_A-Za-z0-9]+)$/
      )?.[1],
      session = sessions.get(token);
    // Same-origin GET requests may omit Origin. Cross-origin requests must match the paired page.
    if (
      !session ||
      session.expires < Date.now() ||
      session.origin !== (origin || local.origin)
    )
      return send(res, 401, { error: 'Reconnect to the portfolio.' });
    const sharing = url.pathname === '/api/sharing';
    if (req.method === 'GET')
      return send(res, 200, await (sharing ? readSharing() : readLedger()));
    if (req.method !== 'POST') return send(res, 405, {});
    if (!req.headers['content-type']?.startsWith('application/json'))
      return send(res, 415, {});
    const { sha, change, settings } = await body(req);
    if (sharing) {
      const next = sharingSettings(settings);
      const current = await readSharing();
      if (sha !== current.sha)
        return send(res, 409, {
          error:
            'Sharing changed on another device. Reopen Share to see the current link.'
        });
      const file = await gh('PUT', 'sharing.json', {
        message: 'Update viewer access',
        branch,
        sha,
        content: Buffer.from(JSON.stringify(next, null, 2) + '\n').toString(
          'base64'
        )
      });
      return send(res, 200, { settings: next, sha: file.content.sha });
    }
    const current = await readLedger();
    const updated = applyChange(current.state, change);
    if (JSON.stringify(updated) === JSON.stringify(current.state))
      return send(res, 200, current);
    if (sha !== current.sha)
      return send(res, 409, {
        error: 'New entries have arrived. Refresh and review before saving.'
      });
    const file = await gh('PUT', 'ledger.json', {
      message: 'Update portfolio ledger',
      branch,
      sha,
      content: Buffer.from(JSON.stringify(updated, null, 2) + '\n').toString(
        'base64'
      )
    });
    return send(res, 200, { state: updated, sha: file.content.sha });
  } catch (e) {
    return send(res, e.status || 400, { error: e.message });
  }
});
server.listen(Number(local.port), local.hostname, () =>
  console.log('Ghxst connection ready on ' + local.origin)
);
