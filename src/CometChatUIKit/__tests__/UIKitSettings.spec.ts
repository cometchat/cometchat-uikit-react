import { describe, it, expect, vi } from 'vitest';

vi.mock('@cometchat/chat-sdk-javascript', () => ({
  CometChat: {
    StorageMode: { LOCAL: 'local', SESSION: 'session' },
  },
}));

import {
  UIKitSettings,
  UIKitSettingsBuilder,
  type CometChatOfflineConfig,
} from '../UIKitSettings';
import { CometChat } from '@cometchat/chat-sdk-javascript';

describe('UIKitSettingsBuilder', () => {
  it('should build UIKitSettings with default values', () => {
    const settings = new UIKitSettingsBuilder().build();
    expect(settings.getAppId()).toBe('');
    expect(settings.getRegion()).toBe('');
    expect(settings.getSubscriptionType()).toBe('ALL_USERS');
    expect(settings.getRoles()).toEqual([]);
    expect(settings.isAutoEstablishSocketConnection()).toBe(true);
    expect(settings.getAuthKey()).toBeUndefined();
    expect(settings.getAdminHost()).toBeUndefined();
    expect(settings.getClientHost()).toBeUndefined();
    expect(settings.getStorageMode()).toBe(CometChat.StorageMode.LOCAL);
    expect(settings.isCallingEnabled()).toBe(false);
    expect(settings.getCallAppSettings()).toBeUndefined();
  });

  it('should set appId and region', () => {
    const settings = new UIKitSettingsBuilder().setAppId('test-app-id').setRegion('us').build();
    expect(settings.getAppId()).toBe('test-app-id');
    expect(settings.getRegion()).toBe('us');
  });

  it('should set authKey', () => {
    const settings = new UIKitSettingsBuilder().setAuthKey('my-auth-key').build();
    expect(settings.getAuthKey()).toBe('my-auth-key');
  });

  it('should set subscribePresenceForAllUsers', () => {
    const settings = new UIKitSettingsBuilder().subscribePresenceForAllUsers().build();
    expect(settings.getSubscriptionType()).toBe('ALL_USERS');
  });

  it('should set subscribePresenceForFriends', () => {
    const settings = new UIKitSettingsBuilder().subscribePresenceForFriends().build();
    expect(settings.getSubscriptionType()).toBe('FRIENDS');
  });

  it('should set subscribePresenceForRoles with roles', () => {
    const settings = new UIKitSettingsBuilder()
      .subscribePresenceForRoles(['admin', 'moderator'])
      .build();
    expect(settings.getSubscriptionType()).toBe('ROLES');
    expect(settings.getRoles()).toEqual(['admin', 'moderator']);
  });

  it('should set roles directly', () => {
    const settings = new UIKitSettingsBuilder().setRoles(['user', 'editor']).build();
    expect(settings.getRoles()).toEqual(['user', 'editor']);
  });

  it('should set autoEstablishSocketConnection to false', () => {
    const settings = new UIKitSettingsBuilder().setAutoEstablishSocketConnection(false).build();
    expect(settings.isAutoEstablishSocketConnection()).toBe(false);
  });

  it('should set adminHost and clientHost', () => {
    const settings = new UIKitSettingsBuilder()
      .setAdminHost('https://admin.example.com')
      .setClientHost('https://client.example.com')
      .build();
    expect(settings.getAdminHost()).toBe('https://admin.example.com');
    expect(settings.getClientHost()).toBe('https://client.example.com');
  });

  it('should set storageMode', () => {
    const settings = new UIKitSettingsBuilder().setStorageMode(CometChat.StorageMode.SESSION).build();
    expect(settings.getStorageMode()).toBe('session');
  });

  it('should set callingEnabled', () => {
    const settings = new UIKitSettingsBuilder().setCallingEnabled(true).build();
    expect(settings.isCallingEnabled()).toBe(true);
  });

  it('should set callAppSettings', () => {
    const callSettings = { appId: 'call-app-id', region: 'eu' };
    const settings = new UIKitSettingsBuilder().setCallAppSettings(callSettings).build();
    expect(settings.getCallAppSettings()).toEqual(callSettings);
  });

  it('should support fluent chaining', () => {
    const settings = new UIKitSettingsBuilder()
      .setAppId('app1')
      .setRegion('eu')
      .setAuthKey('key1')
      .setAutoEstablishSocketConnection(true)
      .setCallingEnabled(true)
      .subscribePresenceForAllUsers()
      .build();

    expect(settings.getAppId()).toBe('app1');
    expect(settings.getRegion()).toBe('eu');
    expect(settings.getAuthKey()).toBe('key1');
    expect(settings.isAutoEstablishSocketConnection()).toBe(true);
    expect(settings.isCallingEnabled()).toBe(true);
    expect(settings.getSubscriptionType()).toBe('ALL_USERS');
  });
});

describe('UIKitSettingsBuilder.setLayoutDirection', () => {
  it("defaults to 'auto' (follow the app)", () => {
    expect(new UIKitSettingsBuilder().build().getLayoutDirection()).toBe('auto');
  });

  it.each(['auto', 'ltr', 'rtl'] as const)("stores '%s'", direction => {
    const settings = new UIKitSettingsBuilder().setLayoutDirection(direction).build();
    expect(settings.getLayoutDirection()).toBe(direction);
  });

  it('is chainable with the other setters', () => {
    const settings = new UIKitSettingsBuilder()
      .setAppId('app1')
      .setLayoutDirection('rtl')
      .setRegion('eu')
      .build();
    expect(settings.getAppId()).toBe('app1');
    expect(settings.getRegion()).toBe('eu');
    expect(settings.getLayoutDirection()).toBe('rtl');
  });

  it("falls back to 'auto' for a value outside the type (plain JS callers)", () => {
    const builder = new UIKitSettingsBuilder();
    builder.layoutDirection = 'sideways' as never;
    expect(builder.build().getLayoutDirection()).toBe('auto');
  });
});

describe('UIKitSettings.fromBuilder', () => {
  it('should create settings from a builder', () => {
    const builder = new UIKitSettingsBuilder();
    builder.appId = 'from-builder';
    builder.region = 'us';
    const settings = UIKitSettings.fromBuilder(builder);
    expect(settings.getAppId()).toBe('from-builder');
    expect(settings.getRegion()).toBe('us');
  });
});

describe('CometChatOfflineConfig is a closed type', () => {
  it('rejects a misspelled field at compile time (checked by typecheck:spec)', () => {
    // `enable` is a typo for `enabled`. With an open index signature it compiled and offline
    // stayed off without a word; the typed config (as Android's) refuses it.
    // @ts-expect-error -- unknown field
    const typo: CometChatOfflineConfig = { enable: true };
    // The SDK's debug switch is a real field and still compiles.
    const ok: CometChatOfflineConfig = { enabled: true, debugTracing: false };
    expect(new UIKitSettingsBuilder().setOfflineConfig(ok).build().getOfflineConfig()).toBe(ok);
    // The typo is stored as given: only the compiler catches it.
    expect(typo).toEqual({ enable: true });
  });
});
