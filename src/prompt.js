// Tiny zero-dependency interactive prompts (checkbox list with search, confirm).
import readline from 'node:readline';

const c = {
  dim: (s) => `\x1b[2m${s}\x1b[22m`,
  bold: (s) => `\x1b[1m${s}\x1b[22m`,
  cyan: (s) => `\x1b[36m${s}\x1b[39m`,
  green: (s) => `\x1b[32m${s}\x1b[39m`,
  yellow: (s) => `\x1b[33m${s}\x1b[39m`,
};
export { c as color };

function truncate(s, n) {
  s = String(s || '').replace(/\s+/g, ' ');
  return s.length > n ? s.slice(0, Math.max(0, n - 1)) + '…' : s;
}

const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
// Keep each rendered line within one terminal row so re-rendering stays aligned.
function fit(line, cols) {
  const plain = line.replace(ANSI, '');
  return plain.length < cols ? line : truncate(plain, cols - 1);
}

/**
 * Multi-select checkbox.
 * items: [{ label, hint?, group?, checked?, value }]
 * Keys: ↑/↓ move, space toggle, a toggle all (visible), type to filter, backspace, enter confirm, esc cancel.
 * Resolves to array of selected values, or null if cancelled.
 */
export function checkbox(title, items) {
  if (!process.stdin.isTTY) {
    return Promise.reject(new Error('Cần terminal tương tác (TTY). Hãy truyền tên skill trực tiếp hoặc --all.'));
  }
  return new Promise((resolve) => {
    const state = items.map((it) => ({ ...it, checked: !!it.checked }));
    let cursor = 0;
    let filter = '';
    let scroll = 0;
    let renderedLines = 0;
    const out = process.stdout;

    const visible = () => {
      const f = filter.toLowerCase();
      return state.filter((it) => !f || `${it.group} ${it.label} ${it.hint}`.toLowerCase().includes(f));
    };

    const render = () => {
      const cols = out.columns || 100;
      const pageSize = Math.max(5, Math.min(20, (out.rows || 30) - 8));
      const list = visible();
      if (cursor >= list.length) cursor = Math.max(0, list.length - 1);
      if (cursor < scroll) scroll = cursor;
      if (cursor >= scroll + pageSize) scroll = cursor - pageSize + 1;

      const lines = [];
      lines.push(`${c.cyan('?')} ${c.bold(title)}`);
      lines.push(c.dim(`  ↑↓ di chuyển · space chọn · enter chọn mục đang trỏ nếu chưa tick · a chọn tất cả · gõ để lọc · enter xác nhận · esc huỷ`));
      lines.push(`  ${c.yellow('Lọc:')} ${filter}${c.dim('▏')}   ${c.dim(`${state.filter((s) => s.checked).length} đã chọn`)}`);
      let lastGroup = null;
      const page = list.slice(scroll, scroll + pageSize);
      page.forEach((it, i) => {
        const idx = scroll + i;
        if (it.group && it.group !== lastGroup) {
          lines.push(c.dim(`  ── ${it.group}`));
          lastGroup = it.group;
        }
        const pointer = idx === cursor ? c.cyan('❯') : ' ';
        const box = it.checked ? c.green('◉') : '◯';
        const label = idx === cursor ? c.cyan(it.label) : it.label;
        const hint = it.hint ? c.dim(' — ' + truncate(it.hint, cols - it.label.replace(ANSI, '').length - 10)) : '';
        lines.push(` ${pointer} ${box} ${label}${hint}`);
      });
      if (!list.length) lines.push(c.dim('   (không có kết quả)'));
      if (list.length > pageSize) lines.push(c.dim(`   ${scroll + 1}-${Math.min(list.length, scroll + pageSize)} / ${list.length}`));

      if (renderedLines) {
        readline.moveCursor(out, 0, -renderedLines);
        readline.cursorTo(out, 0);
        readline.clearScreenDown(out);
      }
      out.write(lines.map((l) => fit(l, cols)).join('\n') + '\n');
      renderedLines = lines.length;
    };

    const finish = (result) => {
      process.stdin.removeListener('keypress', onKey);
      if (process.stdin.isTTY) process.stdin.setRawMode(false);
      process.stdin.pause();
      out.write('\x1b[?25h');
      resolve(result);
    };

    const onKey = (str, key = {}) => {
      const list = visible();
      if (key.ctrl && key.name === 'c') { finish(null); return; }
      switch (key.name) {
        case 'escape': if (filter) { filter = ''; break; } finish(null); return;
        case 'return': {
          const picked = state.filter((s) => s.checked);
          // Nothing ticked → take the highlighted item, like most CLI pickers.
          if (!picked.length && list[cursor]) picked.push(list[cursor]);
          finish(picked.map((s) => s.value));
          return;
        }
        case 'up': cursor = (cursor - 1 + list.length) % Math.max(1, list.length); break;
        case 'down': cursor = (cursor + 1) % Math.max(1, list.length); break;
        case 'pageup': cursor = Math.max(0, cursor - 10); break;
        case 'pagedown': cursor = Math.min(list.length - 1, cursor + 10); break;
        case 'space': if (list[cursor]) list[cursor].checked = !list[cursor].checked; break;
        case 'backspace': filter = filter.slice(0, -1); cursor = 0; break;
        default:
          if (str === 'a' && !filter) {
            const all = list.every((s) => s.checked);
            list.forEach((s) => { s.checked = !all; });
          } else if (str && str.length === 1 && str >= ' ' && !key.ctrl && !key.meta) {
            filter += str; cursor = 0; scroll = 0;
          }
      }
      render();
    };

    readline.emitKeypressEvents(process.stdin);
    process.stdin.setRawMode(true);
    process.stdin.resume();
    process.stdin.on('keypress', onKey);
    out.write('\x1b[?25l');
    render();
  });
}

export function confirm(question, def = true) {
  if (!process.stdin.isTTY) return Promise.resolve(def);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  return new Promise((resolve) => {
    rl.question(`${c.cyan('?')} ${question} ${c.dim(def ? '(Y/n)' : '(y/N)')} `, (ans) => {
      rl.close();
      ans = ans.trim().toLowerCase();
      resolve(ans ? ans.startsWith('y') || ans === 'c' || ans === 'có' : def);
    });
  });
}
