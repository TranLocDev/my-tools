// Global config: list of skill repos + defaults. Stored in ~/.skm/config.json
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const HOME_DIR = process.env.SKM_HOME || path.join(os.homedir(), '.skm');
export const CONFIG_FILE = path.join(HOME_DIR, 'config.json');
export const CACHE_DIR = path.join(HOME_DIR, 'repos');

const here = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_REPOS_FILE = path.join(here, '..', 'repos.default.json');

// Where each agent looks for project-level skills.
export const TARGETS = {
  claude: { dir: '.claude/skills', label: 'Claude Code (.claude/skills)' },
  agents: { dir: '.agents/skills', label: 'Universal / Codex / Cursor (.agents/skills)' },
  cursor: { dir: '.cursor/skills', label: 'Cursor (.cursor/skills)' },
  github: { dir: '.github/skills', label: 'GitHub Copilot (.github/skills)' },
  windsurf: { dir: '.windsurf/skills', label: 'Windsurf (.windsurf/skills)' },
};

function defaultConfig() {
  let repos = [];
  try {
    repos = JSON.parse(fs.readFileSync(DEFAULT_REPOS_FILE, 'utf8')).repos || [];
  } catch {}
  return { defaultTargets: ['claude'], repos };
}

export function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    const cfg = defaultConfig();
    saveConfig(cfg);
    return cfg;
  }
  const cfg = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  cfg.repos ||= [];
  cfg.defaultTargets ||= ['claude'];
  return cfg;
}

export function saveConfig(cfg) {
  fs.mkdirSync(HOME_DIR, { recursive: true });
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(cfg, null, 2) + '\n');
}

/**
 * Accepts: owner/repo, https://github.com/owner/repo(.git), git@host:owner/repo.git,
 * https://github.com/owner/repo/tree/<branch>/<subpath>, or a local folder path.
 */
export function parseRepoSpec(spec) {
  spec = spec.trim();
  if (fs.existsSync(spec) && fs.statSync(spec).isDirectory()) {
    const abs = path.resolve(spec);
    return { name: path.basename(abs), url: abs, branch: '', local: true };
  }
  let m = spec.match(/^https?:\/\/github\.com\/([^/]+)\/([^/#?]+?)(?:\.git)?(?:\/tree\/([^/]+)(?:\/(.+))?)?\/?$/);
  if (m) {
    return { name: `${m[1]}/${m[2]}`, url: `https://github.com/${m[1]}/${m[2]}.git`, branch: m[3] || '', subdir: m[4] || '' };
  }
  m = spec.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?$/);
  if (m) return { name: `${m[1]}/${m[2]}`, url: `https://github.com/${m[1]}/${m[2]}.git`, branch: '' };
  m = spec.match(/[:/]([^/:]+)\/([^/]+?)(?:\.git)?\/?$/);
  if (m) return { name: `${m[1]}/${m[2]}`, url: spec, branch: '' };
  throw new Error(`Không hiểu repo: ${spec}`);
}
