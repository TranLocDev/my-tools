import fs from 'node:fs';
import path from 'node:path';
import { loadConfig, saveConfig, parseRepoSpec, TARGETS, CONFIG_FILE, CACHE_DIR } from './config.js';
import { syncRepo, ensureRepo, discoverSkills, repoCachePath, headCommit } from './repos.js';
import { installSkill, removeSkill, readLock, writeLock, LOCK_NAME } from './installer.js';
import { checkbox, confirm, color as c } from './prompt.js';

const HELP = `
${c.bold('skm')} — quản lý repo skill & cài skill vào workspace của project

${c.bold('Cách dùng')}
  skm                                  Chọn skill (checkbox) và cài vào thư mục hiện tại
  skm install [skill...] [options]     Cài skill (không truyền tên → mở menu chọn)
  skm list                             Liệt kê skill đã cài trong project
  skm remove [skill...]                Gỡ skill khỏi project (không truyền tên → menu chọn)
  skm update                           Kéo repo mới nhất & cài lại các skill trong ${LOCK_NAME}
  skm skills [--repo <name>]           Liệt kê toàn bộ skill có sẵn trong các repo

  skm repo add <repo> [--branch b] [--name n]   Thêm repo (owner/repo, URL GitHub, URL git, thư mục local)
  skm repo list                                 Danh sách repo đã đăng ký
  skm repo remove <name>                        Xoá repo khỏi danh sách (và cache)
  skm repo sync [name]                          Clone / pull repo về cache

  skm targets                          Các agent đích được hỗ trợ
  skm config                           In đường dẫn file config

${c.bold('Options')}
  -d, --dir <path>        Thư mục project (mặc định: thư mục hiện tại)
  -t, --target <list>     Agent đích, phân tách bằng dấu phẩy (vd: claude,agents). Mặc định: config.defaultTargets
  -r, --repo <name>       Chỉ lấy skill từ repo này
      --all               Cài toàn bộ skill (theo --repo nếu có)
      --no-sync           Không pull repo trước khi cài
  -y, --yes               Không hỏi xác nhận

${c.bold('Ví dụ')}
  skm repo add benjitaylor/skills
  skm install -d D:/projects/web -t claude,agents
  skm install stageshow                # hoặc benjitaylor/skills:stageshow
  skm install --repo benjitaylor/skills --all -y
`;

function parseArgs(argv) {
  const args = { _: [], flags: {} };
  const alias = { d: 'dir', t: 'target', r: 'repo', y: 'yes', h: 'help', b: 'branch', n: 'name' };
  const boolFlags = new Set(['yes', 'all', 'help', 'no-sync']);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--') || (a.startsWith('-') && a.length === 2)) {
      let key = a.replace(/^-+/, '');
      let val;
      if (key.includes('=')) [key, val] = key.split(/=(.*)/s);
      key = alias[key] || key;
      if (val === undefined) val = boolFlags.has(key) ? true : argv[++i];
      args.flags[key] = val;
    } else args._.push(a);
  }
  return args;
}

function resolveTargets(flags, cfg) {
  const list = flags.target ? String(flags.target).split(',').map((s) => s.trim()).filter(Boolean) : cfg.defaultTargets;
  for (const t of list) if (!TARGETS[t]) throw new Error(`Target không hợp lệ: ${t}. Có: ${Object.keys(TARGETS).join(', ')}`);
  return list;
}

function resolveProject(flags) {
  const dir = path.resolve(flags.dir || process.cwd());
  if (!fs.existsSync(dir)) throw new Error(`Thư mục project không tồn tại: ${dir}`);
  return dir;
}

function pickRepos(cfg, flags) {
  if (!cfg.repos.length) throw new Error('Chưa có repo nào. Thêm bằng: skm repo add <owner/repo>');
  if (!flags.repo) return cfg.repos;
  const r = cfg.repos.filter((x) => x.name === flags.repo || x.name.endsWith('/' + flags.repo));
  if (!r.length) throw new Error(`Không tìm thấy repo: ${flags.repo}`);
  return r;
}

/** Sync (optional) + discover. Returns { skills, commits } */
function collect(repos, { sync }) {
  const commits = {};
  const skills = [];
  for (const repo of repos) {
    try {
      if (sync) commits[repo.name] = syncRepo(repo);
      else { ensureRepo(repo); commits[repo.name] = headCommit(repo); }
      skills.push(...discoverSkills(repo));
    } catch (e) {
      console.error(c.yellow(`  ⚠ ${repo.name}: ${e.message.split('\n')[0]}`));
    }
  }
  return { skills, commits };
}

function findSkill(skills, spec) {
  const [repo, name] = spec.includes(':') ? spec.split(/:(.*)/s) : [null, spec];
  const hits = skills.filter((s) => (s.name === name || s.relPath === name) && (!repo || s.repo === repo || s.repo.endsWith('/' + repo)));
  if (hits.length > 1) throw new Error(`"${spec}" có ở nhiều repo (${hits.map((h) => h.repo).join(', ')}). Dùng dạng repo:skill`);
  if (!hits.length) throw new Error(`Không tìm thấy skill: ${spec}`);
  return hits[0];
}

async function cmdInstall(args, cfg) {
  const { flags } = args;
  const projectDir = resolveProject(flags);
  const repos = pickRepos(cfg, flags);
  let targets = resolveTargets(flags, cfg);

  console.log(c.dim(`Đồng bộ ${repos.length} repo...`));
  const { skills, commits } = collect(repos, { sync: !flags['no-sync'] });
  if (!skills.length) throw new Error('Không tìm thấy skill nào (thư mục chứa SKILL.md).');

  const lock = readLock(projectDir);
  let selected;
  if (args._.length) selected = args._.map((s) => findSkill(skills, s));
  else if (flags.all) selected = skills;
  else {
    selected = await checkbox(`Chọn skill để cài vào ${projectDir}`, skills.map((s) => ({
      label: s.name + (lock.skills[s.name] ? c.green(' (đã cài)') : ''),
      hint: s.description,
      group: s.repo,
      value: s,
    })));
    if (!selected) return console.log('Đã huỷ.');
    if (!selected.length) return console.log('Không có skill nào được chọn.');
    if (!flags.target) {
      const t = await checkbox('Cài cho agent nào?', Object.entries(TARGETS).map(([k, v]) => ({
        label: k, hint: v.label, value: k, checked: targets.includes(k),
      })));
      if (!t) return console.log('Đã huỷ.');
      if (t.length) targets = t;
    }
  }
  if (!selected.length) return console.log('Không có skill nào được chọn.');

  console.log(`\n${c.bold('Sẽ cài')} ${selected.length} skill vào ${c.cyan(projectDir)}`);
  for (const s of selected) console.log(`  • ${s.name} ${c.dim(`(${s.repo})`)}`);
  console.log(`  → ${targets.map((t) => TARGETS[t].dir).join(', ')}`);
  if (!flags.yes && !(await confirm('Tiếp tục?'))) return console.log('Đã huỷ.');

  for (const s of selected) {
    const entry = installSkill(projectDir, s, targets, commits[s.repo]);
    lock.skills[entry.name] = entry;
    console.log(`  ${c.green('✔')} ${entry.name}`);
  }
  writeLock(projectDir, lock);
  console.log(c.dim(`\nĐã ghi ${LOCK_NAME}. Chạy "skm update" để cập nhật sau này.`));
}

function cmdList(args) {
  const projectDir = resolveProject(args.flags);
  const entries = Object.values(readLock(projectDir).skills);
  if (!entries.length) return console.log(`Chưa có skill nào trong ${projectDir}`);
  console.log(c.bold(`Skill trong ${projectDir}:`));
  for (const e of entries) {
    console.log(`  • ${c.cyan(e.name)} ${c.dim(`${e.repo}/${e.path} @${(e.commit || '').slice(0, 7)} → ${e.targets.join(',')}`)}`);
  }
}

async function cmdRemove(args) {
  const { flags } = args;
  const projectDir = resolveProject(flags);
  const lock = readLock(projectDir);
  let names = args._;
  if (!names.length) {
    names = await checkbox('Chọn skill để gỡ', Object.values(lock.skills).map((e) => ({
      label: e.name, hint: e.repo, value: e.name,
    })));
    if (!names) return console.log('Đã huỷ.');
  }
  if (!names.length) return console.log('Không có gì để gỡ.');
  if (!flags.yes && !(await confirm(`Gỡ ${names.join(', ')}?`, false))) return console.log('Đã huỷ.');
  for (const n of names) {
    const e = lock.skills[n];
    const targets = e ? e.targets : resolveTargets(flags, loadConfig());
    removeSkill(projectDir, n, targets);
    delete lock.skills[n];
    console.log(`  ${c.green('✔')} đã gỡ ${n}`);
  }
  writeLock(projectDir, lock);
}

function cmdUpdate(args, cfg) {
  const projectDir = resolveProject(args.flags);
  const lock = readLock(projectDir);
  const entries = Object.values(lock.skills);
  if (!entries.length) return console.log(`Không có ${LOCK_NAME} hoặc chưa cài skill nào.`);
  const repoNames = [...new Set(entries.map((e) => e.repo))];
  const repos = repoNames.map((n) => cfg.repos.find((r) => r.name === n)).filter(Boolean);
  const missing = repoNames.filter((n) => !cfg.repos.some((r) => r.name === n));
  if (missing.length) console.log(c.yellow(`  ⚠ Repo chưa đăng ký, bỏ qua: ${missing.join(', ')} (dùng "skm repo add")`));
  const { skills, commits } = collect(repos, { sync: !args.flags['no-sync'] });
  for (const e of entries) {
    const s = skills.find((x) => x.repo === e.repo && (x.relPath === e.path || x.name === e.name));
    if (!s) { console.log(c.yellow(`  ⚠ ${e.name}: không còn trong ${e.repo}`)); continue; }
    const changed = e.commit !== commits[e.repo];
    lock.skills[e.name] = installSkill(projectDir, s, e.targets, commits[e.repo]);
    console.log(`  ${c.green('✔')} ${e.name} ${c.dim(changed ? `${(e.commit || '').slice(0, 7)} → ${(commits[e.repo] || '').slice(0, 7)}` : '(không đổi)')}`);
  }
  writeLock(projectDir, lock);
}

function cmdSkills(args, cfg) {
  const { skills } = collect(pickRepos(cfg, args.flags), { sync: false });
  let last = null;
  for (const s of skills.sort((a, b) => a.repo.localeCompare(b.repo) || a.name.localeCompare(b.name))) {
    if (s.repo !== last) { console.log(c.bold(`\n${s.repo}`)); last = s.repo; }
    const desc = s.description.length > 100 ? s.description.slice(0, 99) + '…' : s.description;
    console.log(`  • ${c.cyan(s.name)} ${c.dim(desc)}`);
  }
}

function cmdRepo(args, cfg) {
  const [sub, spec] = args._;
  const { flags } = args;
  switch (sub) {
    case 'add': {
      if (!spec) throw new Error('Thiếu repo. Vd: skm repo add owner/repo');
      const repo = parseRepoSpec(spec);
      if (flags.branch) repo.branch = flags.branch;
      if (flags.name) repo.name = flags.name;
      if (cfg.repos.some((r) => r.name === repo.name)) throw new Error(`Repo ${repo.name} đã tồn tại`);
      syncRepo(repo);
      const skills = discoverSkills(repo);
      cfg.repos.push(repo);
      saveConfig(cfg);
      console.log(`${c.green('✔')} Đã thêm ${repo.name} — ${skills.length} skill: ${skills.map((s) => s.name).join(', ')}`);
      break;
    }
    case 'list':
    case 'ls':
    case undefined:
      if (!cfg.repos.length) return console.log('Chưa có repo nào.');
      for (const r of cfg.repos) {
        const cached = fs.existsSync(repoCachePath(r));
        console.log(`  • ${c.cyan(r.name)} ${c.dim(r.url + (r.branch ? `#${r.branch}` : '') + (r.subdir ? ` /${r.subdir}` : ''))} ${cached ? '' : c.yellow('(chưa clone)')}`);
      }
      break;
    case 'remove':
    case 'rm': {
      const idx = cfg.repos.findIndex((r) => r.name === spec);
      if (idx < 0) throw new Error(`Không tìm thấy repo: ${spec}`);
      const [r] = cfg.repos.splice(idx, 1);
      saveConfig(cfg);
      if (!r.local) fs.rmSync(repoCachePath(r), { recursive: true, force: true });
      console.log(`${c.green('✔')} Đã xoá ${r.name}`);
      break;
    }
    case 'sync':
    case 'pull': {
      const repos = spec ? cfg.repos.filter((r) => r.name === spec) : cfg.repos;
      for (const r of repos) {
        try { console.log(`  ${c.green('✔')} ${r.name} @${syncRepo(r).slice(0, 7)}`); }
        catch (e) { console.error(c.yellow(`  ⚠ ${r.name}: ${e.message.split('\n')[0]}`)); }
      }
      break;
    }
    default:
      throw new Error(`Lệnh repo không hợp lệ: ${sub}`);
  }
}

export async function main(argv) {
  const [cmd, ...rest] = argv;
  const args = parseArgs(rest);
  if (cmd === '-h' || cmd === '--help' || cmd === 'help' || args.flags.help) return console.log(HELP);
  const cfg = loadConfig();
  switch (cmd) {
    case undefined:
    case 'i':
    case 'install':
    case 'add':
      return cmdInstall(cmd === undefined ? parseArgs(argv) : args, cfg);
    case 'list':
    case 'ls':
      return cmdList(args);
    case 'remove':
    case 'rm':
    case 'uninstall':
      return cmdRemove(args);
    case 'update':
    case 'up':
      return cmdUpdate(args, cfg);
    case 'skills':
      return cmdSkills(args, cfg);
    case 'repo':
    case 'repos':
      return cmdRepo(args, cfg);
    case 'targets':
      for (const [k, v] of Object.entries(TARGETS)) console.log(`  ${c.cyan(k.padEnd(9))} ${v.label}`);
      console.log(c.dim(`\nMặc định: ${cfg.defaultTargets.join(',')} (sửa trong ${CONFIG_FILE})`));
      return;
    case 'config':
      console.log(`Config: ${CONFIG_FILE}\nCache:  ${CACHE_DIR}`);
      return;
    default:
      if (cmd.startsWith('-')) return cmdInstall(parseArgs(argv), cfg);
      throw new Error(`Lệnh không hợp lệ: ${cmd}. Xem "skm --help"`);
  }
}
