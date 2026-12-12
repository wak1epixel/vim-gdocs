# FOR FIREFOX ONLY

## Load it

1. in the search bar: `about:debugging`
2. click on `This Firefox`
3. **Load Temporary Add-on…** → pick `manifest.json` in this folder
4. Reload any open Google Docs tab

## Keys

| Mode | Keys |
|---|---|
| Modes | `i a I A o O`, `v V`, `Esc` / `Ctrl-[` |
| Motions | `h j k l`, `w b e`, `0 ^ $`, `gg G`, `{ }`, `Ctrl-d Ctrl-u` |
| Operators | `d c y` + motion, `dd cc yy`, `D C x X` |
| Other | `p P`, `u`, `Ctrl-r` |

A "line" is a line as shown on screen, like `gj`/`gk`. Yank and paste use the
system clipboard

## Files

- `vim.js`: the vim state machine (pure logic, no DOM)
- `content.js`: connects it to Docs' hidden typing iframe
- `test/`: run `node --test test/`
