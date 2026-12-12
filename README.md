# Docs Vim

Vim motions for Google Docs in Firefox. Personal use.

## Load it

1. Open `about:debugging#/runtime/this-firefox`
2. **Load Temporary Add-on…** → pick `manifest.json` in this folder
3. Reload any open Google Docs tab

Temporary add-ons are removed when Firefox restarts. To keep it, sign it as an
unlisted (private) add-on with `web-ext sign --channel=unlisted`.

## Keys

| Mode | Keys |
|---|---|
| Modes | `i a I A o O`, `v V`, `Esc` / `Ctrl-[` |
| Motions (take counts) | `h j k l`, `w b e`, `0 ^ $`, `gg G`, `{ }`, `Ctrl-d Ctrl-u` |
| Operators | `d c y` + motion, `dd cc yy`, `D C x X` |
| Other | `p P`, `u`, `Ctrl-r` |

A "line" is a line as shown on screen, like `gj`/`gk`. Yank and paste use the
system clipboard, like LazyVim's `clipboard=unnamedplus`.

## Files

- `vim.js`: the vim state machine (pure logic, no DOM)
- `content.js`: connects it to Docs' hidden typing iframe
- `test/`: run `node --test test/`
