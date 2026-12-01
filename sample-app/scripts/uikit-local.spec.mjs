import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveUseLocalUIKit, shouldUseLocalUIKit } from './uikit-local.mjs';

describe('shouldUseLocalUIKit', () => {
  it('is off by default', () => {
    expect(shouldUseLocalUIKit({ mode: 'production' })).toBe(false);
  });

  it('is always on in the offline-e2e mode', () => {
    expect(shouldUseLocalUIKit({ mode: 'offline-e2e', processEnv: { UIKIT_LOCAL: '0' } })).toBe(
      true
    );
  });

  it.each(['UIKIT_LOCAL', 'USE_LOCAL_UIKIT'])(
    'honours %s from the shell or the env files',
    name => {
      expect(shouldUseLocalUIKit({ mode: 'production', processEnv: { [name]: '1' } })).toBe(true);
      expect(shouldUseLocalUIKit({ mode: 'production', env: { [name]: '1' } })).toBe(true);
    }
  );

  it('lets the shell override the env files', () => {
    expect(
      shouldUseLocalUIKit({
        mode: 'production',
        env: { UIKIT_LOCAL: '1' },
        processEnv: { UIKIT_LOCAL: '0' },
      })
    ).toBe(false);
  });
});

describe('resolveUseLocalUIKit', () => {
  let dir;
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'uikit-local-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('is off with no env files and an empty shell', () => {
    expect(resolveUseLocalUIKit('production', dir, {})).toBe(false);
  });

  it.each([
    ['.env', 'production'],
    ['.env.local', 'production'],
    ['.env.production', 'production'],
    ['.env.staging', 'staging'],
  ])('reads UIKIT_LOCAL from %s (mode %s)', (file, mode) => {
    writeFileSync(join(dir, file), 'UIKIT_LOCAL=1\n');
    expect(resolveUseLocalUIKit(mode, dir, {})).toBe(true);
  });

  it('ignores another mode’s env file', () => {
    writeFileSync(join(dir, '.env.staging'), 'UIKIT_LOCAL=1\n');
    expect(resolveUseLocalUIKit('production', dir, {})).toBe(false);
  });

  it('reads USE_LOCAL_UIKIT from an env file', () => {
    writeFileSync(join(dir, '.env'), 'USE_LOCAL_UIKIT=1\n');
    expect(resolveUseLocalUIKit('production', dir, {})).toBe(true);
  });
});
