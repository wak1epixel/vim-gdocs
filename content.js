// content.js: connects vim.js to Google Docs.
// Docs draws the page on a <canvas>, and your typing goes to a hidden iframe.
// We catch keys in that iframe before Docs sees them, run them through vim.js,
// and replay the resulting actions to Docs as synthetic key and clipboard events.
(function () {
  'use strict';

  const { createVim, pasteMoves, KEYS } = globalThis.DocsVim;
  const vim = createVim();
  const swallowed = new Set(); // keys whose keyup we must also hide from Docs
  let frame = null;
  let frameDoc = null;

  const badge = document.createElement('div');
  badge.id = 'docs-vim-mode';
  document.documentElement.append(badge);

  function showMode() {
    const label = { normal: 'NORMAL', insert: 'INSERT', visual: 'VISUAL', vline: 'V-LINE' }[vim.mode];
    badge.textContent = vim.pending ? `${label}  ${vim.pending}` : label;
    badge.dataset.mode = vim.mode;
    document.documentElement.classList.toggle('docs-vim-block-caret', vim.mode !== 'insert');
  }

  const editable = () => frameDoc.activeElement || frameDoc.body;

  function sendKey(spec) {
    const mods = spec.split('-');
    const name = mods.pop();
    const [keyCode, key, code] = KEYS[name];
    const shiftKey = mods.includes('S');
    const init = {
      key: shiftKey && key.length === 1 ? key.toUpperCase() : key,
      code,
      keyCode,
      which: keyCode,
      shiftKey,
      ctrlKey: mods.includes('C'),
      bubbles: true,
      cancelable: true,
    };
    const el = editable();
    el.dispatchEvent(new KeyboardEvent('keydown', init));
    el.dispatchEvent(new KeyboardEvent('keyup', init));
  }

  // Ask Docs to copy its selection. Returns the plain text Docs copied ('' if
  // nothing was selected), or null if we couldn't see it.
  function copy() {
    let text = null;
    const peek = (e) => {
      try { text = e.clipboardData.getData('text/plain'); } catch (err) { text = null; }
    };
    frame.contentWindow.addEventListener('copy', peek); // bubble phase: runs after Docs fills it
    const ok = frameDoc.execCommand('copy');
    frame.contentWindow.removeEventListener('copy', peek);
    if (!ok) console.warn('[docs-vim] the browser refused to copy');
    return text;
  }

  async function readClipboard() {
    try {
      const clip = { plain: '', html: '' };
      for (const item of await navigator.clipboard.read()) {
        if (item.types.includes('text/plain')) clip.plain = await (await item.getType('text/plain')).text();
        if (item.types.includes('text/html')) clip.html = await (await item.getType('text/html')).text();
      }
      return clip;
    } catch (err) {
      console.warn('[docs-vim] could not read the clipboard', err);
      return null;
    }
  }

  // A real browser paste: Docs gets a genuine paste event, as with Ctrl+V.
  // Returns whether the paste event actually fired.
  function realPaste() {
    let fired = false;
    const seen = () => { fired = true; };
    frame.contentWindow.addEventListener('paste', seen, true);
    try { frameDoc.execCommand('paste'); } catch (err) { /* not allowed: fall back below */ }
    frame.contentWindow.removeEventListener('paste', seen, true);
    return fired;
  }

  // Fallback: hand Docs a simulated paste event carrying the clipboard contents.
  function simulatedPaste(clip) {
    const data = new DataTransfer();
    if (clip.html) data.setData('text/html', clip.html); // keeps formatting copied from Docs
    data.setData('text/plain', clip.plain);
    editable().dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
  }

  async function paste(where) {
    const clip = await readClipboard();
    run(pasteMoves(where, clip ? /\n$/.test(clip.plain) : false));
    if (realPaste()) return;
    if (clip && (clip.plain || clip.html)) simulatedPaste(clip);
  }

  function run(actions) {
    for (const a of actions) {
      if (a === '!copy') copy();
      else if (a === '!cut') { if (copy() !== '') sendKey('Delete'); } // empty selection: delete nothing
      else if (a.startsWith('!paste:')) paste(a.slice('!paste:'.length)); // async, always last
      else sendKey(a);
    }
  }

  function onKeyDown(e) {
    if (!e.isTrusted) return; // our own synthetic keys: let Docs have them
    const { handled, actions } = vim.handleKey({ key: e.key, ctrl: e.ctrlKey, alt: e.altKey, meta: e.metaKey });
    if (handled) {
      e.preventDefault();
      e.stopImmediatePropagation();
      swallowed.add(e.code);
      run(actions);
    }
    showMode();
  }

  function onKeyUp(e) {
    if (e.isTrusted && swallowed.delete(e.code)) {
      e.preventDefault();
      e.stopImmediatePropagation();
    }
  }

  // Docs creates the typing iframe after the page loads and may replace it,
  // so keep checking. Listening on the iframe's window in the capture phase
  // puts us ahead of every listener Docs has.
  function attach() {
    const f = document.querySelector('iframe.docs-texteventtarget-iframe');
    const doc = f && f.contentDocument;
    if (!doc || doc === frameDoc) return;
    frame = f;
    frameDoc = doc;
    f.contentWindow.addEventListener('keydown', onKeyDown, true);
    f.contentWindow.addEventListener('keyup', onKeyUp, true);
  }

  showMode();
  attach();
  setInterval(attach, 1000);
})();
