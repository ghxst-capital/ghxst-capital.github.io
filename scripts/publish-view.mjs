import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  InactiveLink,
  openLedger,
  sealLedger,
  sharingSettings,
  viewerLedger
} from '../site/sharing.mjs';

const [privateDir, publicDir] = process.argv.slice(2);
if (!privateDir || !publicDir || resolve(privateDir) === resolve(publicDir))
  throw new Error(
    'Provide separate private source and public output directories.'
  );
const json = async (file) => JSON.parse(await readFile(file, 'utf8'));
const { key } = sharingSettings(
  await json(resolve(privateDir, 'sharing.json'))
);
const output = resolve(publicDir, 'portfolio.json');
let previous;
try {
  previous = await json(output);
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
let envelope = { version: 1, disabled: true };
if (key) {
  const state = viewerLedger(await json(resolve(privateDir, 'ledger.json')));
  if (previous && !previous.disabled) {
    try {
      const same =
        JSON.stringify(await openLedger(previous, key)) ===
        JSON.stringify(state);
      if (same) process.exit(0);
    } catch (e) {
      if (!(e instanceof InactiveLink)) throw e;
    }
  }
  envelope = await sealLedger(state, key);
}
if (JSON.stringify(previous) !== JSON.stringify(envelope))
  await writeFile(output, JSON.stringify(envelope) + '\n');
