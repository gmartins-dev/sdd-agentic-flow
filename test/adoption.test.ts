import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, test } from 'node:test';

import {
  ADOPTION_MODES,
  adoptionModeForScope,
  applyAdoption,
  inspectAdoption,
  normalizeSpecsRoot,
  removeManagedExcludeBlocksFromFile,
  removeUntrackedProjectAssets,
} from '../src/adoption';
import { configureIntent } from '../src/configure';
import { readInstallConfig } from '../src/install-domain';
import { collectPurgeTargets, purgeKnownSafState } from '../src/uninstall';

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'saf-adoption-'));
after(() => fs.rmSync(temporary, { recursive: true, force: true }));

function project(name: string, specsRoot = 'specs/features'): string {
  const cwd = path.join(temporary, name);
  fs.mkdirSync(cwd, { recursive: true });
  execFileSync('git', ['init'], { cwd, stdio: 'ignore' });
  fs.writeFileSync(path.join(cwd, '.git', 'info', 'exclude'), 'foreign-pattern\n', 'utf8');
  fs.mkdirSync(path.join(cwd, '.sdd-agentic-flow'), { recursive: true });
  fs.writeFileSync(
    path.join(cwd, '.sdd-agentic-flow', 'config.yml'),
    `schema: saf-config/v3\n\nspecs:\n  root: ${specsRoot}\n`,
    'utf8',
  );
  return cwd;
}

test('adoption presets keep skill scope independent and are explicit', () => {
  assert.deepEqual(ADOPTION_MODES, ['personal', 'specs-shared', 'team']);
  assert.equal(adoptionModeForScope('personal'), 'user');
  assert.equal(adoptionModeForScope('specs-shared'), 'user');
  assert.equal(adoptionModeForScope('team'), 'project');
});

test('specs.root is repository-relative and traversal-safe', () => {
  assert.equal(normalizeSpecsRoot(temporary, 'specs/features').ok, true);
  assert.equal(normalizeSpecsRoot(temporary, '/tmp/specs').ok, false);
  assert.equal(normalizeSpecsRoot(temporary, 'specs/../outside').ok, false);
});

test('personal uses a custom specs root and never edits .gitignore', () => {
  const cwd = project('custom-root', 'docs/specs');
  const gitignore = path.join(cwd, '.gitignore');
  fs.writeFileSync(gitignore, 'foreign-ignore\n', 'utf8');
  applyAdoption(cwd, 'personal', path.join(cwd, 'home'));
  const exclude = fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8');
  assert.match(exclude, /docs\/specs\//);
  assert.equal(fs.readFileSync(gitignore, 'utf8'), 'foreign-ignore\n');
});

test('personal excludes state and the exact specs root in separate SAF blocks', () => {
  const cwd = project('personal');
  const home = path.join(cwd, 'home');
  configureIntent({ homeDir: home, cwd, scope: 'user', packs: ['full'], adoptionMode: 'personal' });
  const content = fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8');
  assert.match(content, /managed excludes: specs/);
  assert.match(content, /specs\/features\//);
  assert.match(content, /managed excludes: state/);
  assert.match(content, /\.sdd-agentic-flow\//);
  assert.match(content, /foreign-pattern/);
  assert.equal(
    readInstallConfig(home)?.projects[Object.keys(readInstallConfig(home)?.projects || {})[0] || '']
      ?.adoption_mode,
    'personal',
  );
});

test('specs-shared exposes specs while hiding toolkit state', () => {
  const cwd = project('specs-shared');
  applyAdoption(cwd, 'specs-shared', path.join(cwd, 'home'));
  const content = fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8');
  assert.doesNotMatch(content, /managed excludes: specs[\s\S]*specs\/features/);
  assert.match(content, /managed excludes: state/);
  assert.match(content, /foreign-pattern/);
});

test('team keeps official project assets visible and hides generated state', () => {
  const cwd = project('team');
  const result = applyAdoption(cwd, 'team', path.join(cwd, 'home'));
  const content = fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8');
  assert.equal(result.expected.includes('.agents/skills/'), false);
  assert.doesNotMatch(content, /\.agents\/skills\//);
  assert.match(content, /\.sdd-agentic-flow\/\*/);
  assert.match(content, /!\.sdd-agentic-flow\/config\.yml/);
  assert.match(content, /foreign-pattern/);
});

test('switching Team specs to shared removes a single local rule even with CRLF', () => {
  const cwd = project('crlf');
  const file = path.join(cwd, '.git/info/exclude');
  applyAdoption(cwd, 'team', temporary, 'local');
  const local = fs.readFileSync(file, 'utf8');
  fs.writeFileSync(file, local.replaceAll('\n', '\r\n'));
  applyAdoption(cwd, 'team', temporary, 'shared');
  const shared = fs.readFileSync(file, 'utf8');
  assert.doesNotMatch(shared, /specs\/features/);
  assert.match(shared, /foreign-pattern/);
  assert.equal(local.split('specs/features/').length, 2);
});

test('new Team profiles keep specs local unless explicitly shared', () => {
  const cwd = project('team-local');
  const home = path.join(cwd, 'home');
  configureIntent({
    homeDir: home,
    cwd,
    scope: 'project',
    adoptionMode: 'team',
    specsVisibility: 'local',
  });
  const result = inspectAdoption(cwd, home);
  assert.equal(result.specsVisibility, 'local');
  assert.ok(result.expected.some((entry) => entry.endsWith('specs/features/')));
  assert.match(fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8'), /specs\/features\//);
  const ignored = execFileSync(
    'git',
    ['check-ignore', '--no-index', '--', 'specs/features/checkout/spec.md'],
    { cwd, encoding: 'utf8' },
  );
  assert.match(ignored, /specs\/features\/checkout\/spec\.md/);
});

test('tracked specs block a reconciled local visibility result', () => {
  const cwd = project('tracked-specs');
  const home = path.join(cwd, 'home');
  const spec = path.join(cwd, 'specs/features/checkout/spec.md');
  fs.mkdirSync(path.dirname(spec), { recursive: true });
  fs.writeFileSync(spec, '# tracked\n', 'utf8');
  execFileSync('git', ['add', 'specs/features/checkout/spec.md'], { cwd });
  configureIntent({
    homeDir: home,
    cwd,
    scope: 'project',
    adoptionMode: 'team',
    specsVisibility: 'local',
  });
  const result = inspectAdoption(cwd, home);
  assert.equal(result.sourceControlVisibilityDrift, true);
  assert.match(result.warning || '', /tracked SAF specs/);
});

test('tracked transient SAF state blocks local visibility while preserving durable config', () => {
  const cwd = project('tracked-transient');
  const home = path.join(cwd, 'home');
  const report = path.join(cwd, '.sdd-agentic-flow/reports/old.md');
  fs.mkdirSync(path.dirname(report), { recursive: true });
  fs.writeFileSync(report, 'historical\n', 'utf8');
  fs.writeFileSync(
    path.join(cwd, '.sdd-agentic-flow/config.yml'),
    'schema: saf-config/v3\n',
    'utf8',
  );
  execFileSync('git', ['add', '.sdd-agentic-flow/reports/old.md', '.sdd-agentic-flow/config.yml'], {
    cwd,
  });
  configureIntent({
    homeDir: home,
    cwd,
    scope: 'project',
    adoptionMode: 'team',
    specsVisibility: 'local',
  });
  const result = inspectAdoption(cwd, home);
  assert.deepEqual(result.trackedTransientState, ['.sdd-agentic-flow/reports/old.md']);
  assert.equal(result.sourceControlVisibilityDrift, true);
  assert.match(result.warning || '', /generated state/);
});

test('shared specs roots inside generated state are rejected', () => {
  const cwd = project('reserved-specs-root', '.sdd-agentic-flow/specs');
  const result = applyAdoption(cwd, 'team', path.join(cwd, 'home'), 'shared');
  assert.match(result.warning || '', /outside \.sdd-agentic-flow/);
  assert.equal(result.changed, false);
});

test('known-state purge removes an incompatible control file without deleting user content', () => {
  const root = path.join(temporary, 'known-reset');
  const home = path.join(root, 'home');
  const target = path.join(home, '.agents/skills/saf-route/SKILL.md');
  const intent = path.join(home, '.sdd-agentic-flow/install.yml');
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, 'managed\n', 'utf8');
  fs.mkdirSync(path.dirname(intent), { recursive: true });
  fs.writeFileSync(intent, 'schema: saf-install-intent/v99\n', 'utf8');
  const result = purgeKnownSafState(root, home, { quiet: true });
  assert.equal(result.ok, true);
  assert.equal(fs.existsSync(intent), false);
  assert.equal(fs.existsSync(path.join(home, '.agents/skills/saf-route')), false);
});

test('Git treats project and specs names literally while preserving Team patterns', () => {
  const root = project('literal');
  const cwd = path.join(root, 'apps', '[ui]');
  fs.mkdirSync(path.join(cwd, '.sdd-agentic-flow'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.sdd-agentic-flow/config.yml'), 'specs:\n  root: "!drafts"\n');
  applyAdoption(cwd, 'team', temporary, 'local');
  const ignored = execFileSync(
    'git',
    [
      'check-ignore',
      '--no-index',
      '--',
      '!drafts/a',
      '.sdd-agentic-flow/local',
      '.sdd-agentic-flow/config.yml',
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(ignored, '!drafts/a\n.sdd-agentic-flow/local\n');
});

test('subprojects anchor specs and local state to the SAF project root', () => {
  const root = path.join(temporary, 'monorepo');
  const cwd = path.join(root, 'apps', 'payments');
  fs.mkdirSync(cwd, { recursive: true });
  execFileSync('git', ['init'], { cwd: root, stdio: 'ignore' });
  fs.mkdirSync(path.join(cwd, '.sdd-agentic-flow'), { recursive: true });
  fs.writeFileSync(
    path.join(cwd, '.sdd-agentic-flow', 'config.yml'),
    'schema: saf-config/v3\n\nspecs:\n  root: docs/specs\n',
    'utf8',
  );
  const home = path.join(root, 'home');
  applyAdoption(cwd, 'personal', home);
  const content = fs.readFileSync(path.join(root, '.git', 'info', 'exclude'), 'utf8');
  assert.match(content, /apps\/payments\/docs\/specs\//);
  assert.match(content, /apps\/payments\/\.sdd-agentic-flow\//);
  assert.doesNotMatch(content, /^docs\/specs\//m);
});

test('unclassified intent reports no drift and does not change visibility', () => {
  const cwd = project('unclassified');
  const before = fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8');
  const result = inspectAdoption(cwd, path.join(cwd, 'home'));
  assert.equal(result.mode, 'unclassified');
  assert.deepEqual(result.drift, []);
  assert.equal(fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8'), before);
});

test('missing Git metadata is non-fatal and does not create an exclude file', () => {
  const cwd = path.join(temporary, 'no-git');
  fs.mkdirSync(cwd, { recursive: true });
  const result = applyAdoption(cwd, 'personal', path.join(cwd, 'home'));
  assert.equal(result.changed, false);
  assert.match(result.warning || '', /Git metadata/);
});

test('invalid Git metadata is preserved without an exclude mutation', () => {
  const cwd = path.join(temporary, 'invalid-git');
  fs.mkdirSync(cwd, { recursive: true });
  fs.writeFileSync(path.join(cwd, '.git'), 'gitdir: missing-metadata\n', 'utf8');
  const result = applyAdoption(cwd, 'personal', path.join(cwd, 'home'));
  assert.equal(result.changed, false);
  assert.equal(fs.existsSync(path.join(cwd, '.git', 'info', 'exclude')), false);
});

test('worktree Git metadata receives SAF blocks in the linked metadata directory', () => {
  const cwd = project('worktree');
  const linked = path.join(temporary, 'worktree-metadata');
  fs.rmSync(path.join(cwd, '.git'), { recursive: true, force: true });
  fs.mkdirSync(path.join(linked, 'info'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.git'), `gitdir: ${path.relative(cwd, linked)}\n`, 'utf8');
  applyAdoption(cwd, 'team', path.join(cwd, 'home'));
  assert.match(
    fs.readFileSync(path.join(linked, 'info', 'exclude'), 'utf8'),
    /managed excludes: derived/,
  );
});

test('purge discovery removes only SAF exclude blocks', () => {
  const cwd = project('purge-block');
  applyAdoption(cwd, 'personal', path.join(cwd, 'home'));
  const targets = collectPurgeTargets(cwd, path.join(cwd, 'home'));
  assert.ok(targets.some((target) => target.kind === 'git-exclude-block'));
  removeManagedExcludeBlocksFromFile(path.join(cwd, '.git/info/exclude'));
  assert.match(fs.readFileSync(path.join(cwd, '.git/info/exclude'), 'utf8'), /foreign-pattern/);
});

test('asset cleanup preserves files when Git cannot read the index', () => {
  const cwd = project('broken-index');
  const skill = path.join(cwd, '.agents/skills/saf-route/SKILL.md');
  fs.mkdirSync(path.dirname(skill), { recursive: true });
  fs.writeFileSync(skill, 'keep');
  fs.writeFileSync(path.join(cwd, '.git/index'), 'invalid');
  assert.deepEqual(removeUntrackedProjectAssets(cwd), []);
  assert.equal(fs.readFileSync(skill, 'utf8'), 'keep');
});

test('downgrading adoption can remove only untracked SAF project assets', () => {
  const cwd = path.join(temporary, 'tracked-assets');
  fs.mkdirSync(path.join(cwd, '.agents', 'skills', 'saf-route'), { recursive: true });
  fs.mkdirSync(path.join(cwd, '.agents', 'skills', 'saf-setup'), { recursive: true });
  fs.writeFileSync(path.join(cwd, '.agents', 'skills', 'saf-route', 'SKILL.md'), 'tracked\n');
  fs.writeFileSync(path.join(cwd, '.agents', 'skills', 'saf-setup', 'SKILL.md'), 'local\n');
  execFileSync('git', ['init', '-q', cwd]);
  execFileSync('git', ['add', '.agents/skills/saf-route'], { cwd });
  const removed = removeUntrackedProjectAssets(cwd);
  assert.equal(
    removed.some((file) => file.endsWith('saf-setup')),
    true,
  );
  assert.equal(fs.existsSync(path.join(cwd, '.agents/skills/saf-route')), true);
  assert.equal(fs.existsSync(path.join(cwd, '.agents/skills/saf-setup')), false);
});
