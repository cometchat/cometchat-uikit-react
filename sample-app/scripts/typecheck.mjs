#!/usr/bin/env node
/**
 * Typechecks the sample app against the UI Kit it is built with: the installed package by default,
 * or the local source (../src) when the build aliases it, as vite.config.ts does. Without this,
 * `UIKIT_LOCAL=1 npm run build` typechecked against the published kit and failed on APIs that
 * exist only in the local source.
 *
 * The decision comes from scripts/uikit-local.mjs, the same module vite.config.ts uses: the
 * offline-e2e mode, or UIKIT_LOCAL / USE_LOCAL_UIKIT set to 1 in the shell or in the env files Vite
 * loads for the mode. The mode is `production` (what `vite build` uses) unless `--mode <mode>` is
 * passed.
 */
import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_BUILD_MODE, resolveUseLocalUIKit } from './uikit-local.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function readMode(argv) {
  const i = argv.findIndex(a => a === '--mode' || a.startsWith('--mode='));
  if (i === -1) return DEFAULT_BUILD_MODE;
  const value = argv[i].includes('=') ? argv[i].slice('--mode='.length) : argv[i + 1];
  return value || DEFAULT_BUILD_MODE;
}

const mode = readMode(process.argv.slice(2));
const local = resolveUseLocalUIKit(mode, root);
const args = local ? ['tsc', '-p', 'tsconfig.local.json'] : ['tsc', '-b'];
console.log(`typecheck: against ${local ? 'the local UI Kit source (../src)' : 'the installed UI Kit'}`);
execFileSync('npx', args, { cwd: root, stdio: 'inherit' });
