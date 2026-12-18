// Clone / update repos into the local cache and discover skills (folders with SKILL.md).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CACHE_DIR } from './config.js';

const IGNORE_DIRS = new Set(['.git', 'node_modules', 'dist', 'build', '.next', '.cache', 'vendor']);
const MAX_DEPTH = 5;

export function repoCachePath(repo) {
  if (repo.local) return repo.url;
  return path.join(CACHE_DIR, repo.name.replace(/[\\/:]/g, '__'));
}

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  if (r.error) throw new Error(`Không chạy được git: ${r.error.message}`);
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}\n${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

/** Clone if missing, otherwise fetch + hard reset to remote branch. Returns commit sha. */
export function syncRepo(repo, { quiet = false } = {}) {
  const dir = repoCachePath(repo);
  if (repo.local) return safeHead(dir);
  if (!fs.existsSync(path.join(dir, '.git'))) {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    if (!quiet) console.log(`  ↓ clone ${repo.url}`);
    const args = ['clone', '--depth', '1'];
    if (repo.branch) args.push('--branch', repo.branch);
    args.push(repo.url, dir);
    git(args);
  } else {
    if (!quiet) console.log(`  ⟳ pull  ${repo.name}`);
    const branch = repo.branch || git(['rev-parse', '--abbrev-ref', 'HEAD'], dir);
    git(['fetch', '--depth', '1', 'origin', branch], dir);
    git(['reset', '--hard', 'FETCH_HEAD'], dir);
  }
  return safeHead(dir);
}

function safeHead(dir) {
  try { return git(['rev-parse', 'HEAD'], dir); } catch { return ''; }
}

export function headCommit(repo) {
  return safeHead(repoCachePath(repo));
}

export function ensureRepo(repo) {
  const dir = repoCachePath(repo);
  if (!fs.existsSync(dir)) syncRepo(repo);
  return dir;
}

/** Minimal frontmatter parser: name / description (supports folded `>` and `|`). */
export function parseFrontmatter(text) {
  const m = text.match(/^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/);
  if (!m) return {};
  const out = {};
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = lines[i].match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) continue;
    let [, key, val] = kv;
    if (/^[>|][-+]?$/.test(val)) {
      const buf = [];
      while (i + 1 < lines.length && /^\s+/.test(lines[i + 1])) buf.push(lines[++i].trim());
      val = buf.join(' ');
    }
    out[key] = val.replace(/^["']|["']$/g, '');
  }
  return out;
}

/** Find all skills in a repo. A skill = a directory containing SKILL.md. */
export function discoverSkills(repo) {
  const root = path.join(ensureRepo(repo), repo.subdir || '');
  const skills = [];
  const walk = (dir, depth) => {
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    const skillFile = entries.find((e) => e.isFile() && e.name.toLowerCase() === 'skill.md');
    if (skillFile) {
      const meta = parseFrontmatter(fs.readFileSync(path.join(dir, skillFile.name), 'utf8'));
      skills.push({
        repo: repo.name,
        name: meta.name || path.basename(dir),
        description: meta.description || '',
        dir,
        relPath: path.relative(root, dir).replace(/\\/g, '/') || '.',
      });
      return; // do not look for nested skills inside a skill
    }
    if (depth >= MAX_DEPTH) return;
    for (const e of entries) {
      if (e.isDirectory() && !IGNORE_DIRS.has(e.name)) walk(path.join(dir, e.name), depth + 1);
    }
  };
  walk(root, 0);
  return skills.sort((a, b) => a.name.localeCompare(b.name));
}
