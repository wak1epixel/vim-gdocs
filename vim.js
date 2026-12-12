// vim.js: the vim state machine. Pure logic with no DOM access, so it can be
// unit tested in Node. It turns your keypresses into actions for content.js:
//   "Left", "S-C-Right", ...   a key to send to Docs (S- = Shift, C- = Ctrl)
//   "!copy"                    copy the selection to the system clipboard
//   "!cut"                     copy the selection, then delete it
//   "!paste:after|before|over" paste from the system clipboard
//
// A "line" is a line as displayed on screen (like gj/gk), because Google Docs
// has no documented PC shortcut for moving by whole paragraphs. Never emit
// Ctrl+Shift+Up/Down: on PC, Docs uses it to MOVE the paragraph up or down.
(function () {
  'use strict';

  // Keys we may send to Docs: name -> [keyCode, KeyboardEvent.key, KeyboardEvent.code]
  const KEYS = {
    Left: [37, 'ArrowLeft', 'ArrowLeft'],
    Right: [39, 'ArrowRight', 'ArrowRight'],
    Up: [38, 'ArrowUp', 'ArrowUp'],
    Down: [40, 'ArrowDown', 'ArrowDown'],
    Home: [36, 'Home', 'Home'],
    End: [35, 'End', 'End'],
    PageUp: [33, 'PageUp', 'PageUp'],
    PageDown: [34, 'PageDown', 'PageDown'],
    Delete: [46, 'Delete', 'Delete'],
    Enter: [13, 'Enter', 'Enter'],
    z: [90, 'z', 'KeyZ'],
  };

  const rep = (keys, n) => Array.from({ length: n }, () => keys).flat();
  const shifted = (keys) => keys.map((k) => 'S-' + k);

  // Charwise motions. `move` moves the caret. `select` extends the selection an
  // operator acts on; it defaults to `move` with Shift held. `once` = no count.
  const MOTIONS = {
    h: { move: ['Left'], dir: -1 },
    l: { move: ['Right'], dir: 1 },
    w: { move: ['C-Right'], dir: 1 },
    b: { move: ['C-Left'], dir: -1 },
    // Ctrl+Right lands on the start of the next word, so step back onto the
    // last letter of this one. When selecting, include that letter.
    e: { move: ['Right', 'C-Right', 'Left', 'Left'], select: ['S-Right', 'S-C-Right', 'S-Left'], dir: 1 },
    0: { move: ['Home'], dir: -1, once: true },
    '^': { move: ['Home'], dir: -1, once: true },
    // Like nvim, land ON the last letter (End puts the caret after it), so "$a"
    // appends at the end of the line. Operators still select through the end.
    $: { move: ['End', 'Left'], select: ['S-End'], dir: 1, once: true },
  };
  const motionKeys = (m, n, select) =>
    rep(select ? m.select || shifted(m.move) : m.move, m.once ? 1 : n);

  // Select whole lines for an operator. With `change` (for c), stop before the
  // last line break so an empty line is left to type into, like vim's cc.
  function lineRange(kind, n, change) {
    if (kind === 'cur') {
      return change ? ['Home', ...rep(['S-Down'], n - 1), 'S-End'] : ['Home', ...rep(['S-Down'], n)];
    }
    if (kind === 'j') return lineRange('cur', n + 1, change);
    if (kind === 'k') return [...rep(['Up'], n), ...lineRange('cur', n + 1, change)];
    if (kind === 'G') return ['Home', 'S-C-End'];
    return change ? ['End', 'S-C-Home'] : ['Down', 'Home', 'S-C-Home']; // gg
  }

  // Where to put the caret before pasting. Text ending in a newline is
  // linewise (a whole line was yanked), so it goes on its own line.
  function pasteMoves(where, linewise) {
    if (where === 'after') return linewise ? ['Down', 'Home'] : ['Right'];
    if (where === 'before') return linewise ? ['Home'] : [];
    return []; // over: replace the visual selection
  }

  const MODIFIERS = new Set(['Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'CapsLock']);
  const HARMLESS = /^(Arrow|Page|Home$|End$|F\d)/; // non-character keys Docs may keep

  function createVim() {
    let mode = 'normal'; // normal | insert | visual | vline
    let count = '';
    let op = null; // pending operator: d, c or y
    let opCount = '';
    let g = false; // pending g prefix
    let vnet = 0; // visual: net direction the selection grew (>= 0 means rightward)
    let typedChar = false; // insert: was the last key a typed character?

    const PASS = { handled: false, actions: [] };
    const done = (actions = []) => ({ handled: true, actions });
    const reset = () => { count = ''; op = null; opCount = ''; g = false; };
    const total = () => (parseInt(count, 10) || 1) * (parseInt(opCount, 10) || 1);
    const enter = (m) => { mode = m; typedChar = false; vnet = 0; };

    // Collapse a visual selection, leaving the caret where vim's cursor would be.
    function collapse() {
      if (mode === 'visual') return vnet >= 0 ? ['Right', 'Left'] : ['Left'];
      if (mode === 'vline') return vnet >= 0 ? ['Right', 'Up'] : ['Left'];
      return [];
    }

    function handleKey({ key, ctrl = false, alt = false, meta = false }) {
      if (MODIFIERS.has(key)) return PASS; // Shift before $ must not cancel "d"
      const esc = key === 'Escape' || (ctrl && key === '[');

      if (mode === 'insert') {
        if (!esc) {
          typedChar = key.length === 1 && !ctrl && !alt && !meta;
          return PASS;
        }
        // Vim's cursor steps back onto the last typed character.
        const actions = typedChar ? ['Left'] : [];
        enter('normal');
        return done(actions);
      }

      if (esc) {
        reset();
        const actions = collapse();
        enter('normal');
        return done(actions);
      }
      if (alt || meta) { reset(); return PASS; }
      if (ctrl) return ctrlKey(key.toLowerCase());
      if (key.length !== 1) { reset(); return HARMLESS.test(key) ? PASS : done(); }

      if (/[0-9]/.test(key) && !g && (key !== '0' || (op ? opCount : count))) {
        if (op) opCount += key;
        else count += key;
        return done();
      }

      let k = key;
      if (g) {
        g = false;
        if (k !== 'g') { reset(); return done(); }
        k = 'gg';
      } else if (k === 'g') {
        g = true;
        return done();
      }

      return done(mode === 'normal' ? normalKey(k) : visualKey(k));
    }

    function ctrlKey(k) {
      const n = total();
      reset();
      const keys = (ks) => (mode === 'normal' ? ks : shifted(ks));
      if (k === 'd') return done(rep(keys(['PageDown']), n));
      if (k === 'u') return done(rep(keys(['PageUp']), n));
      if (k === 'r') return done(mode === 'normal' ? rep(['S-C-z'], n) : []); // never reload the page
      return PASS; // let Docs' own shortcuts (Ctrl+B, Ctrl+F, ...) through
    }

    function normalKey(k) {
      const n = total();
      if (op) return operatorKey(k, n);
      if (k === 'd' || k === 'c' || k === 'y') { op = k; return []; } // keeps the count
      reset();

      const m = MOTIONS[k];
      if (m) return motionKeys(m, n, false);
      switch (k) {
        case 'j': return rep(['Down'], n);
        case 'k': return rep(['Up'], n);
        case 'gg': return ['C-Home'];
        case 'G': return ['C-End'];
        case '{': return rep(['C-Up'], n);
        case '}': return rep(['C-Down'], n);
        case 'i': enter('insert'); return [];
        case 'a': enter('insert'); return ['Right'];
        case 'I': enter('insert'); return ['Home'];
        case 'A': enter('insert'); return ['End'];
        case 'o': enter('insert'); return ['End', 'Enter'];
        case 'O': enter('insert'); return ['Home', 'Enter', 'Up'];
        case 'x': return [...rep(['S-Right'], n), '!cut'];
        case 'X': return [...rep(['S-Left'], n), '!cut'];
        case 'D': return ['S-End', '!cut'];
        case 'C': enter('insert'); return ['S-End', '!cut'];
        case 'p': return ['!paste:after'];
        case 'P': return ['!paste:before'];
        case 'u': return rep(['C-z'], n);
        case 'v': enter('visual'); return ['S-Right']; // vim's visual includes the char under the cursor
        case 'V': enter('vline'); return ['Home', 'S-Down'];
        default: return []; // unmapped: swallow so it doesn't type into the doc
      }
    }

    function operatorKey(k, n) {
      const o = op;
      reset();
      let range;
      if (k === o) range = lineRange('cur', n, o === 'c'); // dd, cc, yy
      else if (k === 'j' || k === 'k' || k === 'G' || k === 'gg') range = lineRange(k, n, o === 'c');
      else if (o === 'c' && k === 'w') range = motionKeys(MOTIONS.e, n, true); // cw acts like ce
      else if (MOTIONS[k]) range = motionKeys(MOTIONS[k], n, true);
      else return []; // not a supported motion: cancel

      if (o === 'y') return [...range, '!copy', 'Left'];
      if (o === 'c') enter('insert');
      return [...range, '!cut'];
    }

    function visualKey(k) {
      const n = total();
      reset();
      const m = MOTIONS[k];
      if (m) { vnet += m.dir; return motionKeys(m, n, true); }
      let actions;
      switch (k) {
        case 'j': vnet += 1; return rep(['S-Down'], n);
        case 'k': vnet -= 1; return rep(['S-Up'], n);
        case 'gg': vnet = -1; return ['S-C-Home'];
        case 'G': vnet = 1; return ['S-C-End'];
        case 'd': case 'x': enter('normal'); return ['!cut'];
        case 'c': case 's': enter('insert'); return ['!cut'];
        case 'y': enter('normal'); return ['!copy', 'Left'];
        case 'p': case 'P': enter('normal'); return ['!paste:over'];
        case 'v':
        case 'V':
          if ((k === 'v') !== (mode === 'visual')) { mode = k === 'v' ? 'visual' : 'vline'; return []; }
          actions = collapse();
          enter('normal');
          return actions;
        default: return []; // includes { and }: no safe way to select by paragraph
      }
    }

    return {
      handleKey,
      get mode() { return mode; },
      get pending() { return count + (op || '') + opCount + (g ? 'g' : ''); },
    };
  }

  const api = { createVim, pasteMoves, KEYS };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.DocsVim = api;
})();
