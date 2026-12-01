import {
  InactiveLink,
  newViewKey,
  openLedger,
  readEnvelope,
  viewerUrl
} from './sharing.mjs';
import { icon } from './ui.mjs';

export async function showSharing(api, openDialog) {
  openDialog(
    'Share portfolio',
    '<section id="share-tools"><p class="intro">Opening sharing settings…</p></section>'
  );
  const root = document.querySelector('#share-tools');
  const dialog = root.closest('dialog');
  let packet,
    timer,
    revision = 0;
  const visible = () => dialog.open && root.isConnected;
  dialog.addEventListener(
    'close',
    () => {
      clearTimeout(timer);
      root.replaceChildren();
    },
    { once: true }
  );

  const button = (id, label, cls = 'btn') =>
    '<button type="button" class="' +
    cls +
    '" data-share="' +
    id +
    '">' +
    label +
    '</button>';
  const intro =
    '<p class="intro">Anyone with this link can view portfolio performance, contributor balances and the full activity history, including notes. Only an owner connection can make changes.</p>';
  function status(message) {
    const line = root.querySelector('[role=status]');
    if (line) line.textContent = message;
  }
  function problem(message) {
    root.innerHTML =
      intro +
      '<p class="form-error" role="alert"></p><div class="form-actions">' +
      button('reload', 'Reload sharing settings') +
      '</div>';
    root.querySelector('[role=alert]').textContent = message;
  }
  function render() {
    const key = packet.settings.key;
    root.innerHTML =
      intro +
      (key
        ? '<label class="viewer-address">Viewer link<input type="url" readonly autocomplete="off" spellcheck="false"></label>'
        : '') +
      '<p class="share-status" role="status"></p><div class="form-actions">' +
      (key
        ? button('confirm-stop', 'Stop sharing', 'text-button') +
          button('copy', icon('copy', 16) + 'Copy link', 'btn primary')
        : button(
            'create',
            icon('share', 16) + 'Create viewer link',
            'btn primary'
          )) +
      '</div>';
    if (key) {
      root.querySelector('input').value = viewerUrl(key);
      root.querySelector('[data-share=copy]').disabled = true;
      status('Checking the live link…');
    } else status('Checking sharing status…');
  }
  async function check(current) {
    if (!visible() || current !== revision) return;
    const key = packet.settings.key;
    let ready = false;
    let message;
    try {
      const envelope = await readEnvelope();
      if (key) {
        await openLedger(envelope, key);
        ready = true;
        message =
          'Your link is live. It updates after you save portfolio changes.';
      } else {
        ready = envelope.version === 1 && envelope.disabled === true;
        message = ready ? 'Sharing is off.' : 'Turning off the previous link…';
      }
    } catch (e) {
      message =
        e instanceof InactiveLink
          ? 'GitHub is preparing your viewer link. You can close this window and return to Share.'
          : 'Could not check the live view. Retrying shortly…';
    }
    if (!visible() || current !== revision) return;
    const copy = root.querySelector('[data-share=copy]');
    if (copy) copy.disabled = !ready;
    status(message);
    if (!ready) timer = setTimeout(() => void check(current), 7000);
  }
  async function load() {
    const current = ++revision;
    clearTimeout(timer);
    try {
      const next = await api.readSharing();
      if (!visible() || current !== revision) return;
      packet = next;
      render();
      void check(current);
    } catch (e) {
      if (visible() && current === revision) problem(e.message);
    }
  }
  async function save(key) {
    const current = ++revision;
    clearTimeout(timer);
    root.querySelectorAll('button').forEach((el) => {
      el.disabled = true;
    });
    status(key ? 'Creating your viewer link…' : 'Turning off sharing…');
    try {
      const next = await api.saveSharing(packet.sha, { version: 1, key });
      if (!visible() || current !== revision) return;
      packet = next;
      render();
      void check(current);
    } catch (e) {
      if (visible() && current === revision) problem(e.message);
    }
  }
  root.addEventListener('click', async (event) => {
    const clicked = event.target.closest('[data-share]');
    if (!clicked || clicked.disabled) return;
    switch (clicked.dataset.share) {
      case 'reload':
      case 'keep':
        return load();
      case 'create':
        return save(newViewKey());
      case 'stop':
        return save(null);
      case 'confirm-stop':
        ++revision;
        clearTimeout(timer);
        root.innerHTML =
          '<p class="intro">Turn off updates for everyone with this link? It can still unlock archived versions from the time it was active. A new link gets a new address.</p><p role="status" class="share-status"></p><div class="form-actions">' +
          button('keep', 'Keep sharing') +
          button('stop', 'Turn off link', 'btn danger') +
          '</div>';
        root.querySelector('[data-share=keep]').focus();
        return;
      case 'copy': {
        const input = root.querySelector('input');
        try {
          await navigator.clipboard.writeText(input.value);
          status('Link copied. You can send it to your viewer.');
        } catch {
          input.focus();
          input.select();
          status(
            document.execCommand('copy')
              ? 'Viewer link copied.'
              : 'The link is selected. Use Copy on your device.'
          );
        }
      }
    }
  });
  await load();
}
