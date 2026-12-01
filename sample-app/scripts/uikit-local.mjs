/**
 * Decides whether the sample app builds against the local UI Kit source (../src) instead of the
 * installed package. vite.config.ts (the build's alias) and scripts/typecheck.mjs (the type
 * check before it) both import this, so the two can't disagree.
 *
 * The local kit is used when any of these holds:
 * - the Vite mode is `offline-e2e` (the offline E2E suite tests the kit in this repo);
 * - UIKIT_LOCAL is '1';
 * - USE_LOCAL_UIKIT is '1'.
 *
 * Each variable is read from the shell first, then from the env files Vite loads for the mode
 * (.env, .env.local, .env.<mode>, .env.<mode>.local).
 */
import { loadEnv } from 'vite';

/** The mode `vite build` uses when none is given. */
export const DEFAULT_BUILD_MODE = 'production';

/**
 * Pure decision, for tests and for callers that already loaded the env.
 *
 * @param {{ mode: string, env?: Record<string, string | undefined>, processEnv?: Record<string, string | undefined> }} options
 * @returns {boolean}
 */
export function shouldUseLocalUIKit({ mode, env = {}, processEnv = {} }) {
  if (mode === 'offline-e2e') return true;
  const read = name => processEnv[name] ?? env[name];
  return read('UIKIT_LOCAL') === '1' || read('USE_LOCAL_UIKIT') === '1';
}

/**
 * Loads the env files for `mode` from `envDir` (as Vite does) and decides.
 *
 * @param {string} mode
 * @param {string} envDir
 * @param {Record<string, string | undefined>} [processEnv]
 * @returns {boolean}
 */
export function resolveUseLocalUIKit(mode, envDir, processEnv = process.env) {
  // '' loads every variable, not only VITE_-prefixed ones.
  return shouldUseLocalUIKit({ mode, env: loadEnv(mode, envDir, ''), processEnv });
}
