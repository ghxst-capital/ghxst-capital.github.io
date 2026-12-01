// The GitHub-hosted dashboard never receives the Mac session credential.
const frame = document.querySelector('iframe');
const origin = new URL(frame.src).origin;
const token = document.querySelector('meta[name="mac-session"]').content;
const fallback = document.querySelector('aside');
const timer = setTimeout(() => {
  fallback.hidden = false;
}, 12000);
window.addEventListener('message', (event) => {
  if (
    event.source !== frame.contentWindow ||
    event.origin !== origin ||
    event.data?.type !== 'ghxst-connect'
  )
    return;
  clearTimeout(timer);
  fallback.hidden = true;
  const channel = new MessageChannel();
  channel.port1.onmessage = async ({ data }) => {
    if (
      !data ||
      typeof data.id !== 'string' ||
      !['read', 'save', 'readSharing', 'saveSharing'].includes(data.action)
    )
      return;
    try {
      const sharing =
        data.action === 'readSharing' || data.action === 'saveSharing';
      const write = data.action === 'save' || data.action === 'saveSharing';
      const options = {
        method: write ? 'POST' : 'GET',
        headers: { Authorization: 'Bearer ' + token },
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(22000)
      };
      if (write) {
        options.headers['Content-Type'] = 'application/json';
        options.body = JSON.stringify(
          sharing
            ? { sha: data.sha, settings: data.settings }
            : { sha: data.sha, change: data.change }
        );
      }
      const response = await fetch(
        sharing ? '/api/sharing' : '/api/ledger',
        options
      );
      const payload = await response.json();
      channel.port1.postMessage({
        id: data.id,
        ...(response.ok
          ? { packet: payload }
          : {
              error: payload.error || 'The private ledger could not be opened.'
            })
      });
    } catch {
      channel.port1.postMessage({
        id: data.id,
        error:
          'The Mac connection could not reach the ledger. Check the connection and retry.'
      });
    }
  };
  frame.contentWindow.postMessage({ type: 'ghxst-paired' }, origin, [
    channel.port2
  ]);
});
