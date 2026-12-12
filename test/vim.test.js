// Run with: node --test test/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createVim, pasteMoves, KEYS } = require('../vim.js');

// press(['d', '3', 'w']) or press('d3w'). "C-r" means Ctrl+R.
function press(keys, vim = createVim()) {
  const actions = [];
  for (const k of typeof keys === 'string' ? [...keys] : keys) {
    const ctrl = k.startsWith('C-') && k.length > 2;
    actions.push(...vim.handleKey({ key: ctrl ? k.slice(2) : k, ctrl }).actions);
  }
  return actions;
}
const rep = (k, n) => Array(n).fill(k);

test('motions and counts', () => {
  assert.deepEqual(press('3j'), rep('Down', 3));
  assert.deepEqual(press('10l'), rep('Right', 10));
  assert.deepEqual(press('w'), ['C-Right']);
  assert.deepEqual(press('2b'), rep('C-Left', 2));
  assert.deepEqual(press('e'), ['Right', 'C-Right', 'Left', 'Left']);
  assert.deepEqual(press('0'), ['Home']);
  assert.deepEqual(press('5$'), ['End', 'Left']);
  assert.deepEqual(press('$a'), ['End', 'Left', 'Right']); // append at end of line
  assert.deepEqual(press('v$'), ['S-Right', 'S-End']);
  assert.deepEqual(press('gg'), ['C-Home']);
  assert.deepEqual(press('G'), ['C-End']);
  assert.deepEqual(press('}'), ['C-Down']);
  assert.deepEqual(press(['C-d']), ['PageDown']);
});

test('delete', () => {
  assert.deepEqual(press('dw'), ['S-C-Right', '!cut']);
  assert.deepEqual(press('2d3w'), [...rep('S-C-Right', 6), '!cut']);
  assert.deepEqual(press('dd'), ['Home', 'S-Down', '!cut']);
  assert.deepEqual(press('3dd'), ['Home', ...rep('S-Down', 3), '!cut']);
  assert.deepEqual(press('dj'), ['Home', 'S-Down', 'S-Down', '!cut']);
  assert.deepEqual(press('dk'), ['Up', 'Home', 'S-Down', 'S-Down', '!cut']);
  assert.deepEqual(press('dG'), ['Home', 'S-C-End', '!cut']);
  assert.deepEqual(press('d$'), ['S-End', '!cut']);
  assert.deepEqual(press('de'), ['S-Right', 'S-C-Right', 'S-Left', '!cut']);
  assert.deepEqual(press('3x'), [...rep('S-Right', 3), '!cut']);
  assert.deepEqual(press('X'), ['S-Left', '!cut']);
  assert.deepEqual(press('D'), ['S-End', '!cut']);
});

test('Shift pressed between keys does not cancel an operator', () => {
  assert.deepEqual(press(['d', 'Shift', '$']), ['S-End', '!cut']);
});

test('change enters insert mode', () => {
  const vim = createVim();
  assert.deepEqual(press('cw', vim), ['S-Right', 'S-C-Right', 'S-Left', '!cut']);
  assert.equal(vim.mode, 'insert');
  assert.deepEqual(press('cc'), ['Home', 'S-End', '!cut']);
  assert.deepEqual(press('2cc'), ['Home', 'S-Down', 'S-End', '!cut']);
  assert.deepEqual(press('C'), ['S-End', '!cut']);
});

test('yank leaves the caret at the start and stays in normal mode', () => {
  const vim = createVim();
  assert.deepEqual(press('yy', vim), ['Home', 'S-Down', '!copy', 'Left']);
  assert.equal(vim.mode, 'normal');
  assert.deepEqual(press('yw'), ['S-C-Right', '!copy', 'Left']);
});

test('insert mode passes keys through; Esc steps back after typing', () => {
  const vim = createVim();
  press('i', vim);
  assert.equal(vim.mode, 'insert');
  assert.equal(vim.handleKey({ key: 'h' }).handled, false);
  assert.deepEqual(press(['Escape'], vim), ['Left']);
  assert.equal(vim.mode, 'normal');
  assert.deepEqual(press(['i', 'Escape']), []);
  assert.deepEqual(press(['A', 'x', 'C-[']), ['End', 'Left']);
  assert.deepEqual(press(['o']), ['End', 'Enter']);
  assert.deepEqual(press(['O']), ['Home', 'Enter', 'Up']);
});

test('undo, redo, paste', () => {
  assert.deepEqual(press('2u'), ['C-z', 'C-z']);
  assert.deepEqual(press(['C-r']), ['S-C-z']);
  assert.deepEqual(press('p'), ['!paste:after']);
  assert.deepEqual(press('P'), ['!paste:before']);
  assert.deepEqual(pasteMoves('after', true), ['Down', 'Home']);
  assert.deepEqual(pasteMoves('after', false), ['Right']);
  assert.deepEqual(pasteMoves('before', true), ['Home']);
});

test('normal mode: Docs shortcuts pass, typing is swallowed', () => {
  const vim = createVim();
  assert.equal(vim.handleKey({ key: 'b', ctrl: true }).handled, false); // Ctrl+B bold
  assert.equal(vim.handleKey({ key: 'ArrowLeft' }).handled, false);
  assert.deepEqual(vim.handleKey({ key: 'Enter' }), { handled: true, actions: [] });
  assert.deepEqual(vim.handleKey({ key: 'q' }), { handled: true, actions: [] });
  assert.equal(createVim().handleKey({ key: 'r', ctrl: true, }).handled, true); // never reload
});

test('an unsupported motion cancels the operator', () => {
  const vim = createVim();
  assert.deepEqual(press('dq', vim), []);
  assert.equal(vim.pending, '');
  assert.deepEqual(press('j', vim), ['Down']);
});

test('pending keys are shown', () => {
  const vim = createVim();
  press('2d3', vim);
  assert.equal(vim.pending, '2d3');
});

test('visual mode', () => {
  const vim = createVim();
  assert.deepEqual(press('ved', vim), ['S-Right', 'S-Right', 'S-C-Right', 'S-Left', '!cut']);
  assert.equal(vim.mode, 'normal');
  assert.deepEqual(press('vjy'), ['S-Right', 'S-Down', '!copy', 'Left']);
  assert.deepEqual(press(['v', 'j', 'Escape']), ['S-Right', 'S-Down', 'Right', 'Left']);
  assert.deepEqual(press(['v', 'b', 'b', 'Escape']), ['S-Right', 'S-C-Left', 'S-C-Left', 'Left']);
  assert.deepEqual(press('vp'), ['S-Right', '!paste:over']);
  const v2 = createVim();
  assert.deepEqual(press('vc', v2), ['S-Right', '!cut']);
  assert.equal(v2.mode, 'insert');
});

test('visual line mode', () => {
  assert.deepEqual(press('Vjd'), ['Home', 'S-Down', 'S-Down', '!cut']);
  assert.deepEqual(press(['V', 'Escape']), ['Home', 'S-Down', 'Right', 'Up']);
  const vim = createVim();
  press('Vv', vim);
  assert.equal(vim.mode, 'visual');
});

// Every action must be something content.js can perform, and no key sequence
// may ever send Ctrl+Shift+Up/Down (which moves paragraphs in Docs on PC).
test('exhaustive: only known actions, never Ctrl+Shift+Up/Down', () => {
  const alphabet = [...'hjklwbe0^${}gGiaIAoOxXDCpPuvVdcys2q', 'Escape', 'Enter', 'ArrowLeft', 'C-d', 'C-u', 'C-r', 'C-['];
  const commands = new Set(['!copy', '!cut', '!paste:after', '!paste:before', '!paste:over']);
  const check = (a, seq) => {
    if (commands.has(a)) return;
    const mods = a.split('-');
    const name = mods.pop();
    assert.ok(name in KEYS, `unknown key ${a} from ${seq}`);
    assert.ok(mods.every((m) => m === 'S' || m === 'C'), `bad modifier ${a} from ${seq}`);
    assert.ok(!/^S-C-(Up|Down)$/.test(a), `forbidden ${a} from ${seq}`);
  };
  let n = 0;
  for (const a of alphabet) for (const b of alphabet) for (const c of alphabet) {
    const seq = [a, b, c];
    for (const act of press(seq)) check(act, seq.join(' '));
    n++;
  }
  assert.ok(n > 50000);
});
