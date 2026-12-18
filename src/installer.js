// Copy skills into a project workspace and track them in skills.lock.json
import fs from 'node:fs';
import path from 'node:path';
import { TARGETS } from './config.js';

export const LOCK_NAME = 'skills.lock.json';
const SKIP = new Set(['.git', 'node_modules', '.DS_Store']);

export function readLock(projectDir) {
  const f = path.join(projectDir, LOCK_NAME);
  if (!fs.existsSync(f)) return { skills: {} };
  const lock = JSON.parse(fs.readFileSync(f, 'utf8'));
  lock.skills ||= {};
  return lock;
}

export function writeLock(projectDir, lock) {
  const sorted = Object.fromEntries(Object.entries(lock.skills).sort(([a], [b]) => a.localeCompare(b)));
  fs.writeFileSync(path.join(projectDir, LOCK_NAME), JSON.stringify({ version: 1, skills: sorted }, null, 2) + '\n');
}

export function skillDest(projectDir, target, name) {
  const t = TARGETS[target];
  if (!t) throw new Error(`Target không hợp lệ: ${target}. Có: ${Object.keys(TARGETS).join(', ')}`);
  return path.join(projectDir, t.dir, name);
}

function safeName(name) {
  return name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '') || 'skill';
}

/** Install one skill into all targets. Overwrites the previous copy. */
export function installSkill(projectDir, skill, targets, commit) {
  const name = safeName(skill.name);
  for (const target of targets) {
    const dest = skillDest(projectDir, target, name);
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.cpSync(skill.dir, dest, {
      recursive: true,
      filter: (src) => !SKIP.has(path.basename(src)),
    });
  }
  return {
    name,
    repo: skill.repo,
    path: skill.relPath,
    commit: commit || '',
    targets,
    installedAt: new Date().toISOString(),
  };
}

export function removeSkill(projectDir, name, targets) {
  for (const target of targets) {
    fs.rmSync(skillDest(projectDir, target, name), { recursive: true, force: true });
  }
}
