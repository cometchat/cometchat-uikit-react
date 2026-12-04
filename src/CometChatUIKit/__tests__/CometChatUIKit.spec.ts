import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
// Value import resolves to the vi.mock below — used to attach feature-flag stubs.
import { CometChat as CometChatSDK } from '@cometchat/chat-sdk-javascript';
import { UIKIT_METADATA } from '../../version';

const mockInit = vi.fn();
const mockInitFromSettings = vi.fn();
const mockLogin = vi.fn();
const mockLogout = vi.fn();
const mockGetLoggedinUser = vi.fn();
const mockCreateUser = vi.fn();
const mockUpdateUser = vi.fn();
const mockSendMessage = vi.fn();
const mockSendMediaMessage = vi.fn();
const mockSendCustomMessage = vi.fn();
const mockAddLoginListener = vi.fn();
const mockRemoveLoginListener = vi.fn();
const mockGetConversationUpdateSettings = vi.fn();
const mockSetSource = vi.fn();

vi.mock('@cometchat/chat-sdk-javascript', () => ({
  CometChat: {
    init: (...args: unknown[]) => mockInit(...args),
    initFromSettings: (...args: unknown[]) => mockInitFromSettings(...args),
    login: (...args: unknown[]) => mockLogin(...args),
    logout: (...args: unknown[]) => mockLogout(...args),
    getLoggedinUser: (...args: unknown[]) => mockGetLoggedinUser(...args),
    createUser: (...args: unknown[]) => mockCreateUser(...args),
    updateUser: (...args: unknown[]) => mockUpdateUser(...args),
    sendMessage: (...args: unknown[]) => mockSendMessage(...args),
    sendMediaMessage: (...args: unknown[]) => mockSendMediaMessage(...args),
    sendCustomMessage: (...args: unknown[]) => mockSendCustomMessage(...args),
    addLoginListener: (...args: unknown[]) => mockAddLoginListener(...args),
    removeLoginListener: (...args: unknown[]) => mockRemoveLoginListener(...args),
    getConversationUpdateSettings: (...args: unknown[]) =>
      mockGetConversationUpdateSettings(...args),
    setSource: (...args: unknown[]) => mockSetSource(...args),
    CATEGORY_MESSAGE: 'message',
    CATEGORY_CUSTOM: 'custom',
    CATEGORY_ACTION: 'action',
    CATEGORY_CALL: 'call',
    CATEGORY_INTERACTIVE: 'interactive',
    MESSAGE_TYPE: {
      TEXT: 'text',
      FILE: 'file',
      IMAGE: 'image',
      AUDIO: 'audio',
      VIDEO: 'video',
      ASSISTANT: 'assistant',
      TOOL_ARGUMENTS: 'toolArguments',
      TOOL_RESULT: 'toolResults',
    },
    RECEIVER_TYPE: { USER: 'user', GROUP: 'group' },
    USER_STATUS: { ONLINE: 'online', OFFLINE: 'offline' },
    ACTION_TYPE: {
      MEMBER_JOINED: 'joined',
      MEMBER_LEFT: 'left',
      MEMBER_ADDED: 'added',
      MEMBER_BANNED: 'banned',
      MEMBER_UNBANNED: 'unbanned',
      MEMBER_KICKED: 'kicked',
      MEMBER_INVITED: 'invited',
      MEMBER_SCOPE_CHANGED: 'scopeChanged',
    },
    GROUP_MEMBER_SCOPE: { ADMIN: 'admin', PARTICIPANT: 'participant', MODERATOR: 'moderator' },
    GROUP_TYPE: { PRIVATE: 'private', PASSWORD: 'password', PUBLIC: 'public' },
    CALL_STATUS: {
      ONGOING: 'ongoing',
      ENDED: 'ended',
      INITIATED: 'initiated',
      CANCELLED: 'cancelled',
      REJECTED: 'rejected',
      UNANSWERED: 'unanswered',
      BUSY: 'busy',
    },
    CALL_MODE: {
      DEFAULT: 'default',
      GRID: 'grid',
      SINGLE: 'single',
      SPOTLIGHT: 'spotlight',
      TILE: 'tile',
    },
    GoalType: { ALL_OF: 'allOf', ANY_OF: 'anyOf', ANY_ACTION: 'anyAction', NONE: 'none' },
    ModerationStatus: {
      PENDING: 'pending',
      APPROVED: 'approved',
      DISAPPROVED: 'disapproved',
      UNMODERATED: 'unmoderated',
    },
    MessageCategory: { AGENTIC: 'agentic' },
    AI_ASSISTANT_EVENTS: {
      RUN_STARTED: 'run_started',
      TEXT_MESSAGE_START: 'text_message_start',
      TEXT_MESSAGE_CONTENT: 'text_message_content',
      TEXT_MESSAGE_END: 'text_message_end',
      RUN_FINISHED: 'run_finished',
      TOOL_CALL_STARTED: 'tool_call_start',
      TOOL_CALL_ENDED: 'tool_call_end',
      TOOL_CALL_ARGUMENT: 'tool_call_args',
      TOOL_CALL_RESULT: 'tool_call_result',
    },
    AppSettingsBuilder: class {
      subscribePresenceForAllUsers() {
        return this;
      }
      subscribePresenceForFriends() {
        return this;
      }
      subscribePresenceForRoles() {
        return this;
      }
      setRegion() {
        return this;
      }
      autoEstablishSocketConnection() {
        return this;
      }
      overrideAdminHost() {
        return this;
      }
      overrideClientHost() {
        return this;
      }
      setStorageMode() {
        return this;
      }
      build() {
        return {};
      }
    },
    // eslint-disable-next-line @typescript-eslint/no-extraneous-class
    ConversationUpdateSettings: class ConversationUpdateSettings {},
    StorageMode: { LOCAL: 'localStorage', SESSION: 'sessionStorage', NONE: 'none' },
    LoginListener: class LoginListener {
      constructor(public handlers: Record<string, unknown>) {}
    },
  },
}));

const mockCallsInit = vi.fn();
const mockCallsInitFromSettings = vi.fn();
const mockCallsLoginWithAuthToken = vi.fn();
const mockCallsGetLoggedInUser = vi.fn();
const mockCallsLogout = vi.fn();
const mockLoadCallsSDK = vi.fn();

/**
 * `loginWithAuthToken` is still mocked even though `_initCalling()` must never call it.
 *
 * It used to run there, and it wrote `${appId}:common_store/user` — the same localStorage key
 * `CometChat.onStorageEvent` watches — a second time on every login. A background tab saw the two
 * writes as two storage events and opened a WebSocket for each, the first torn down mid-handshake.
 * The fix drops the persistent Calls session: `CometChatOngoingCall` now passes
 * `loggedInUser.getAuthToken()` straight to `callsSDK.generateToken(sessionID, authToken)`, so the
 * token is supplied per session instead. Keeping the spy lets the tests below assert the absence.
 * The Calls SDK reads the Chat SDK's user itself, from the storage mode the kit passes to init.
 */
const mockCallsSDK = {
  init: (...args: unknown[]) => mockCallsInit(...args),
  initFromSettings: (...args: unknown[]) => mockCallsInitFromSettings(...args),
  loginWithAuthToken: (...args: unknown[]) => mockCallsLoginWithAuthToken(...args),
  getLoggedInUser: (...args: unknown[]) => mockCallsGetLoggedInUser(...args),
  logout: (...args: unknown[]) => mockCallsLogout(...args),
};

vi.mock('../CometChatCalls', () => ({
  // Kept null so _initCalling() resolves the SDK via loadCallsSDK() (the ESM path).
  CometChatUIKitCalls: null,
  loadCallsSDK: (...args: unknown[]) => mockLoadCallsSDK(...args),
}));

const mockEndRingingCallsForLogout = vi.fn(() => Promise.resolve());
vi.mock('../../context/calls/logoutCalls', () => ({
  endRingingCallsForLogout: () => mockEndRingingCallsForLogout(),
}));

vi.mock('../../resources/CometChatLocalize/CometChatLocalize', () => {
  let sharedInstance: unknown = null;
  return {
    CometChatLocalize: class {
      static getSharedInstance() {
        return sharedInstance;
      }
      static setSharedInstance(inst: unknown) {
        sharedInstance = inst;
      }
      init() {}
    },
  };
});

// We need to access the CometChatUIKit class and reset its static state between tests.
// Since it uses private static fields, we'll use a workaround.
import { CometChatUIKit } from '../CometChatUIKit';
import { UIKitSettingsBuilder } from '../UIKitSettings';

function buildTestSettings() {
  return new UIKitSettingsBuilder()
    .setAppId('test-app-id')
    .setRegion('us')
    .setAuthKey('test-auth-key')
    .build();
}

function callingSettings() {
  return new UIKitSettingsBuilder()
    .setAppId('test-app-id')
    .setRegion('us')
    .setAuthKey('test-auth-key')
    .setCallingEnabled(true)
    .build();
}

function sessionSettings() {
  return new UIKitSettingsBuilder()
    .setAppId('test-app-id')
    .setRegion('us')
    .setAuthKey('test-auth-key')
    .setCallingEnabled(true)
    .setStorageMode(CometChatSDK.StorageMode.SESSION)
    .build();
}

/** Init with an existing session, as a page load does. */
async function restoreSession(settings: ReturnType<typeof callingSettings>) {
  mockInit.mockResolvedValue(true);
  mockGetLoggedinUser.mockResolvedValue({ getUid: () => 'user1', getAuthToken: () => 'tok' });
  await CometChatUIKit.init(settings);
}

/** When a mock was first called, relative to the others. NaN, which fails any comparison, if never. */
function firstCallOrder(mock: ReturnType<typeof vi.fn>) {
  return mock.mock.invocationCallOrder[0] ?? Number.NaN;
}

/** Start from no session: the kit's calling state is static, so it outlives each test. */
async function signOutForTest() {
  mockLogout.mockResolvedValue(undefined);
  await CometChatUIKit.logout();
  vi.clearAllMocks();
  mockGetConversationUpdateSettings.mockResolvedValue(null);
}

describe('CometChatUIKit', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetConversationUpdateSettings.mockResolvedValue(null);
    mockLoadCallsSDK.mockResolvedValue(mockCallsSDK);
    mockCallsInit.mockResolvedValue(undefined);
    mockCallsInitFromSettings.mockResolvedValue(undefined);
    mockCallsLoginWithAuthToken.mockResolvedValue(undefined);
    mockCallsLogout.mockResolvedValue('Logout successful');
  });

  describe('init', () => {
    it('should call CometChat.init with app ID and settings', async () => {
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      const settings = buildTestSettings();
      await CometChatUIKit.init(settings);

      expect(mockInit).toHaveBeenCalledWith('test-app-id', expect.any(Object));
      expect(CometChatUIKit.isInitialized()).toBe(true);
    });

    it('should store settings after initialization', async () => {
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      const settings = buildTestSettings();
      await CometChatUIKit.init(settings);

      expect(CometChatUIKit.getSettings()).toBe(settings);
    });

    it('should resume existing session if user is logged in', async () => {
      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(mockUser);

      const settings = buildTestSettings();
      const result = await CometChatUIKit.init(settings);

      expect(result).toBe(mockUser);
      expect(CometChatUIKit.getLoggedInUser()).toBe(mockUser);
    });

    it('should return null if no existing session', async () => {
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      // Reset internal state by logging out first
      mockLogout.mockResolvedValue(undefined);
      await CometChatUIKit.logout();

      const settings = buildTestSettings();
      const result = await CometChatUIKit.init(settings);

      expect(result).toBeNull();
    });

    it('should set source for analytics', async () => {
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      await CometChatUIKit.init(buildTestSettings());

      expect(mockSetSource).toHaveBeenCalledWith('uikit-v7', 'web', 'reactjs');
    });

    it('routes the Calls SDK through plain init() for developers (not ai-agent)', async () => {
      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(mockUser);

      const settings = new UIKitSettingsBuilder()
        .setAppId('test-app-id')
        .setRegion('us')
        .setAuthKey('test-auth-key')
        .setCallingEnabled(true)
        .build();
      await CometChatUIKit.init(settings);

      expect(mockCallsInit).toHaveBeenCalledWith({
        appId: 'test-app-id',
        region: 'us',
        storageMode: CometChatSDK.StorageMode.LOCAL,
      });
      expect(mockCallsInitFromSettings).not.toHaveBeenCalled();
    });

    it('routes the Calls SDK through plain init() even after a prior ai-agent init', async () => {
      // A prior initFromSettings() run captures ai-agent settings; a subsequent
      // plain init() must clear them so developers keep plain Calls-SDK init.
      mockInitFromSettings.mockResolvedValue(true);
      mockInit.mockResolvedValue(true);
      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockGetLoggedinUser.mockResolvedValue(mockUser);

      await CometChatUIKit.initFromSettings({
        appId: 'test-app-id',
        region: 'us',
        credentials: { authKey: 'test-auth-key' },
        uiKit: { callsSDK: true },
      } as unknown as CometChat.CometChatSettings);

      mockCallsInit.mockClear();
      mockCallsInitFromSettings.mockClear();

      const settings = new UIKitSettingsBuilder()
        .setAppId('test-app-id')
        .setRegion('us')
        .setAuthKey('test-auth-key')
        .setCallingEnabled(true)
        .build();
      await CometChatUIKit.init(settings);

      expect(mockCallsInit).toHaveBeenCalledWith({
        appId: 'test-app-id',
        region: 'us',
        storageMode: CometChatSDK.StorageMode.LOCAL,
      });
      expect(mockCallsInitFromSettings).not.toHaveBeenCalled();
    });

    it('never opens a persistent Calls session on the plain init() path either', async () => {
      // Guards the double-WebSocket regression from both directions: neither entry point may
      // log the Calls SDK in. See the note on mockCallsSDK.
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue({ getUid: () => 'user1', getAuthToken: () => 'tok' });

      const settings = new UIKitSettingsBuilder()
        .setAppId('test-app-id')
        .setRegion('us')
        .setAuthKey('test-auth-key')
        .setCallingEnabled(true)
        .build();
      await CometChatUIKit.init(settings);

      await vi.waitFor(() => {
        expect(mockCallsInit).toHaveBeenCalled();
      });
      expect(mockCallsLoginWithAuthToken).not.toHaveBeenCalled();
    });
  });

  describe('initFromSettings', () => {
    const ssrSettings = {
      appId: 'test-app-id',
      region: 'us',
      credentials: { authKey: 'test-auth-key' },
      uiKit: {},
    } as unknown as CometChat.CometChatSettings;

    it('does not reference window when it is undefined (SSR/Node safe)', async () => {
      mockInitFromSettings.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      // Simulate a server environment (Next.js SSR / Node) with no `window`.
      const originalWindow = globalThis.window;
      (globalThis as { window?: unknown }).window = undefined;
      try {
        await expect(CometChatUIKit.initFromSettings(ssrSettings)).resolves.toBeNull();
        expect(mockInitFromSettings).toHaveBeenCalledWith(ssrSettings);
      } finally {
        (globalThis as { window?: unknown }).window = originalWindow;
      }
    });

    it('registers window metadata when window is available', async () => {
      mockInitFromSettings.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      await CometChatUIKit.initFromSettings(ssrSettings);

      expect((window as unknown as Record<string, unknown>).CometChatUiKit).toEqual({
        ...UIKIT_METADATA,
      });
    });

    it('routes the Calls SDK through initFromSettings (ai-agent) when calling is enabled', async () => {
      const callsSettings = {
        appId: 'test-app-id',
        region: 'us',
        credentials: { authKey: 'test-auth-key' },
        uiKit: { callsSDK: true },
      } as unknown as CometChat.CometChatSettings;

      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockInitFromSettings.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(mockUser);

      await CometChatUIKit.initFromSettings(callsSettings);

      // _postLogin() (and thus Calls SDK init) runs fire-and-forget on the
      // initFromSettings path, so wait for the async routing to settle.
      await vi.waitFor(() => {
        expect(mockCallsInitFromSettings).toHaveBeenCalledWith(callsSettings);
      });
      expect(mockCallsInit).not.toHaveBeenCalled();
      // Init only. The Calls session is established later, per call, by generateToken().
      expect(mockCallsLoginWithAuthToken).not.toHaveBeenCalled();
    });

    it('does not initialize the Calls SDK when calling is not enabled', async () => {
      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockInitFromSettings.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(mockUser);

      await CometChatUIKit.initFromSettings(ssrSettings);

      expect(mockCallsInitFromSettings).not.toHaveBeenCalled();
      expect(mockCallsInit).not.toHaveBeenCalled();
    });
  });

  describe('login', () => {
    it('should call CometChat.login with uid and authKey', async () => {
      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockLogin.mockResolvedValue(mockUser);
      mockGetLoggedinUser.mockResolvedValue(null);

      const result = await CometChatUIKit.login('user1');

      expect(mockLogin).toHaveBeenCalledWith('user1', 'test-auth-key');
      expect(result).toBe(mockUser);
      expect(CometChatUIKit.getLoggedInUser()).toBe(mockUser);
    });

    it('should reuse existing session if already logged in', async () => {
      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockGetLoggedinUser.mockResolvedValue(mockUser);

      const result = await CometChatUIKit.login('user1');

      expect(mockLogin).not.toHaveBeenCalled();
      expect(result).toBe(mockUser);
    });

    // First-login regression: pin/save flags must be resolved by _postLogin() —
    // after login, once the auth token exists and the app-settings blob is
    // readable. (They are deliberately NOT warmed at init(), which runs pre-login
    // and would fetch /v3/settings without a token.) Before login the flags read
    // false; after login they must reflect the real (enabled) value.
    it('resolves pin/save flags in _postLogin so features appear on first login', async () => {
      const { getPinSaveFeatures, resetPinSaveFeatures } =
        await import('../../utils/pinSaveFeatures');
      resetPinSaveFeatures();

      const sdk = CometChatSDK as unknown as Record<string, unknown>;
      // Cold first login: flags read false until login makes app settings available.
      let settingsReady = false;
      sdk.isPinMessageEnabled = vi.fn(() => Promise.resolve(settingsReady));
      sdk.isSaveMessageEnabled = vi.fn(() => Promise.resolve(settingsReady));
      sdk.isPinConversationEnabled = vi.fn(() => Promise.resolve(settingsReady));

      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockGetLoggedinUser.mockResolvedValue(null);
      mockLogin.mockImplementation(() => {
        settingsReady = true; // the SDK login fetches + persists app settings
        return Promise.resolve(mockUser);
      });

      try {
        await CometChatUIKit.init(buildTestSettings()); // does NOT warm pre-login
        await CometChatUIKit.login('user1'); // _postLogin resolves → true

        await vi.waitFor(() => {
          expect(getPinSaveFeatures()).toEqual({
            pinMessage: true,
            saveMessage: true,
            pinConversation: true,
          });
        });
      } finally {
        delete sdk.isPinMessageEnabled;
        delete sdk.isSaveMessageEnabled;
        delete sdk.isPinConversationEnabled;
        resetPinSaveFeatures();
      }
    });
  });

  describe('loginWithAuthToken', () => {
    it('should call CometChat.login with token', async () => {
      const mockUser = { getUid: () => 'user1', getAuthToken: () => 'tok' };
      mockLogin.mockResolvedValue(mockUser);

      const result = await CometChatUIKit.loginWithAuthToken('my-auth-token');

      expect(mockLogin).toHaveBeenCalledWith('my-auth-token');
      expect(result).toBe(mockUser);
    });
  });

  describe('logout', () => {
    it('should call CometChat.logout and clear user', async () => {
      mockLogout.mockResolvedValue(undefined);

      await CometChatUIKit.logout();

      expect(mockLogout).toHaveBeenCalled();
      expect(CometChatUIKit.getLoggedInUser()).toBeNull();
    });

    it('logs out of the Calls SDK after the Chat SDK', async () => {
      await restoreSession(callingSettings());
      mockLogout.mockResolvedValue(undefined);

      await CometChatUIKit.logout();

      expect(firstCallOrder(mockLogout)).toBeLessThan(firstCallOrder(mockCallsLogout));
      expect(CometChatUIKit.isCallingReady()).toBe(false);
    });

    it("logs out of the Calls SDK when the Chat SDK's logout ends the session but rejects", async () => {
      await restoreSession(callingSettings());
      const offline = { code: 'ERROR_INTERNET_UNAVAILABLE' };
      mockLogout.mockRejectedValue(offline);
      mockGetLoggedinUser.mockResolvedValue(null);

      await expect(CometChatUIKit.logout()).rejects.toBe(offline);

      expect(mockCallsLogout).toHaveBeenCalled();
    });

    it('stays logged in to the Calls SDK when the Chat SDK logout fails with the user still in', async () => {
      await restoreSession(callingSettings());
      mockLogout.mockRejectedValue(new Error('failed'));
      mockGetLoggedinUser.mockResolvedValue({ getUid: () => 'me' });

      await expect(CometChatUIKit.logout()).rejects.toThrow('failed');

      expect(mockCallsLogout).not.toHaveBeenCalled();
    });

    it('finishes when the Calls SDK has no user to log out', async () => {
      await restoreSession(callingSettings());
      mockLogout.mockResolvedValue(undefined);
      mockCallsLogout.mockRejectedValue({ errorCode: 'ERROR_NO_USER_LOGGED_IN' });

      await expect(CometChatUIKit.logout()).resolves.toBeUndefined();

      expect(CometChatUIKit.getLoggedInUser()).toBeNull();
    });

    // The Calls SDK reads the user from the store the Chat SDK uses, session storage included.
    it('logs out of the Calls SDK in session storage mode too, after the Chat SDK', async () => {
      await restoreSession(sessionSettings());
      mockLogout.mockResolvedValue(undefined);

      await CometChatUIKit.logout();

      expect(firstCallOrder(mockLogout)).toBeLessThan(firstCallOrder(mockCallsLogout));
      expect(CometChatUIKit.isCallingReady()).toBe(false);
    });

    it('ends a call first, while the Calls SDK still has the user to end it as', async () => {
      await restoreSession(callingSettings());
      mockLogout.mockResolvedValue(undefined);
      mockEndRingingCallsForLogout.mockClear();

      await CometChatUIKit.logout();

      expect(firstCallOrder(mockEndRingingCallsForLogout)).toBeLessThan(firstCallOrder(mockLogout));
    });

    it('leaves calls alone when calling is not enabled', async () => {
      await restoreSession(buildTestSettings());
      mockLogout.mockResolvedValue(undefined);
      mockEndRingingCallsForLogout.mockClear();

      await CometChatUIKit.logout();

      expect(mockEndRingingCallsForLogout).not.toHaveBeenCalled();
    });

    it('leaves the Calls SDK alone when calling is not enabled', async () => {
      await restoreSession(buildTestSettings());
      mockLogout.mockResolvedValue(undefined);

      await CometChatUIKit.logout();

      expect(mockCallsLogout).not.toHaveBeenCalled();
    });
  });

  describe('the Calls SDK user', () => {
    it('lets the Calls SDK find the user itself: no login, no getter', async () => {
      await restoreSession(callingSettings());

      expect(mockCallsInit).toHaveBeenCalled();
      expect(mockCallsGetLoggedInUser).not.toHaveBeenCalled();
      expect(mockCallsLoginWithAuthToken).not.toHaveBeenCalled();
      expect(CometChatUIKit.isCallingReady()).toBe(true);
    });

    it('tells the Calls SDK the session storage mode, so it reads the right storage', async () => {
      await restoreSession(sessionSettings());

      expect(mockCallsInit).toHaveBeenCalledWith({
        appId: 'test-app-id',
        region: 'us',
        storageMode: CometChatSDK.StorageMode.SESSION,
      });
      expect(mockCallsGetLoggedInUser).not.toHaveBeenCalled();
      expect(mockCallsLoginWithAuthToken).not.toHaveBeenCalled();
      expect(CometChatUIKit.isCallingReady()).toBe(true);
    });

    it("keeps the app's own Calls settings, storage mode included", async () => {
      const settings = new UIKitSettingsBuilder()
        .setAppId('test-app-id')
        .setRegion('us')
        .setAuthKey('test-auth-key')
        .setCallingEnabled(true)
        .setStorageMode(CometChatSDK.StorageMode.SESSION)
        .setCallAppSettings({ appId: 'test-app-id', region: 'eu', host: 'calls.example.com', storageMode: 'local' })
        .build();

      await restoreSession(settings);

      expect(mockCallsInit).toHaveBeenCalledWith({
        appId: 'test-app-id',
        region: 'eu',
        host: 'calls.example.com',
        storageMode: 'local',
      });
    });

    it('passes the ai-agent settings through as they are', async () => {
      mockInitFromSettings.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue({ getUid: () => 'user1', getAuthToken: () => 'tok' });
      const settings = {
        appId: 'test-app-id',
        region: 'us',
        credentials: { authKey: 'test-auth-key' },
        uiKit: { callsSDK: true },
      } as unknown as CometChat.CometChatSettings;

      await CometChatUIKit.initFromSettings(settings);

      await vi.waitFor(() => {
        expect(mockCallsInitFromSettings).toHaveBeenCalledWith(settings);
      });
      expect(mockCallsGetLoggedInUser).not.toHaveBeenCalled();
      expect(mockCallsLoginWithAuthToken).not.toHaveBeenCalled();
    });

    it('still gets ready on an older SDK', async () => {
      mockLoadCallsSDK.mockResolvedValue({ init: mockCallsInit });

      await restoreSession(callingSettings());

      expect(CometChatUIKit.isCallingReady()).toBe(true);
    });

    it('is not ready when the Calls SDK fails to initialize', async () => {
      await signOutForTest();
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
      mockCallsInit.mockRejectedValueOnce(new Error('init failed'));

      await restoreSession(callingSettings());

      expect(CometChatUIKit.isCallingReady()).toBe(false);
      consoleError.mockRestore();
    });

    describe("another tab's logout and login", () => {
      function loginListener() {
        const calls = mockAddLoginListener.mock.calls;
        return (
          calls[calls.length - 1]?.[1] as {
            handlers: { loginSuccess: (user: unknown) => void; logoutSuccess: () => void };
          }
        ).handlers;
      }

      it('is not ready after another tab logs out, and ready again when one logs in, without a new init', async () => {
        await restoreSession(callingSettings());
        const listener = loginListener();
        mockCallsInit.mockClear();

        listener.logoutSuccess();
        expect(CometChatUIKit.isCallingReady()).toBe(false);

        const user = { getUid: () => 'user2' };
        listener.loginSuccess(user);
        expect(CometChatUIKit.isCallingReady()).toBe(true);
        expect(CometChatUIKit.getLoggedInUser()).toBe(user);
        expect(mockCallsInit).not.toHaveBeenCalled();
        expect(mockCallsLoginWithAuthToken).not.toHaveBeenCalled();
      });

      it('stays not ready on a login when the Calls SDK was never set up', async () => {
        await signOutForTest();
        const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
        // A fresh kit, as in a new page, whose Calls init fails.
        (CometChatUIKit as unknown as { _callsInitialized: boolean })._callsInitialized = false;
        mockCallsInit.mockRejectedValueOnce(new Error('init failed'));
        await restoreSession(callingSettings());
        const listener = loginListener();

        listener.loginSuccess({ getUid: () => 'user2' });

        expect(CometChatUIKit.isCallingReady()).toBe(false);
        consoleError.mockRestore();
      });
    });
  });

  describe('createUser', () => {
    it('should call CometChat.createUser with user and authKey', async () => {
      const mockUser = { getUid: () => 'new-user' };
      mockCreateUser.mockResolvedValue(mockUser);

      const result = await CometChatUIKit.createUser(mockUser as any);

      expect(mockCreateUser).toHaveBeenCalledWith(mockUser, 'test-auth-key');
      expect(result).toBe(mockUser);
    });
  });

  describe('updateUser', () => {
    it('should call CometChat.updateUser with user and authKey', async () => {
      const mockUser = { getUid: () => 'user1' };
      mockUpdateUser.mockResolvedValue(mockUser);

      const result = await CometChatUIKit.updateUser(mockUser as any);

      expect(mockUpdateUser).toHaveBeenCalledWith(mockUser, 'test-auth-key');
      expect(result).toBe(mockUser);
    });
  });

  describe('sendTextMessage', () => {
    it('should set muid and sentAt, then call CometChat.sendMessage', async () => {
      const mockMsg = {
        getMuid: () => '',
        setMuid: vi.fn(),
        getSentAt: () => 0,
        setSentAt: vi.fn(),
        getSender: () => ({ getUid: () => 'sender-uid' }),
      };
      mockSendMessage.mockResolvedValue(mockMsg);

      await CometChatUIKit.sendTextMessage(mockMsg as any);

      expect(mockMsg.setMuid).toHaveBeenCalled();
      expect(mockMsg.setSentAt).toHaveBeenCalled();
      expect(mockSendMessage).toHaveBeenCalledWith(mockMsg);
    });

    it('should not override existing muid and sentAt', async () => {
      const mockMsg = {
        getMuid: () => 'existing-muid',
        setMuid: vi.fn(),
        getSentAt: () => 12345,
        setSentAt: vi.fn(),
        getSender: () => ({ getUid: () => 'sender-uid' }),
      };
      mockSendMessage.mockResolvedValue(mockMsg);

      await CometChatUIKit.sendTextMessage(mockMsg as any);

      expect(mockMsg.setMuid).not.toHaveBeenCalled();
      expect(mockMsg.setSentAt).not.toHaveBeenCalled();
    });
  });

  describe('sendMediaMessage', () => {
    it('should call CometChat.sendMediaMessage', async () => {
      const mockMsg = {
        getMuid: () => 'muid',
        setMuid: vi.fn(),
        getSentAt: () => 100,
        setSentAt: vi.fn(),
        getSender: () => ({ getUid: () => 'sender-uid' }),
      };
      mockSendMediaMessage.mockResolvedValue(mockMsg);

      await CometChatUIKit.sendMediaMessage(mockMsg as any);

      expect(mockSendMediaMessage).toHaveBeenCalledWith(mockMsg);
    });
  });

  describe('sendCustomMessage', () => {
    it('should call CometChat.sendCustomMessage', async () => {
      const mockMsg = {
        getMuid: () => 'muid',
        setMuid: vi.fn(),
        getSentAt: () => 100,
        setSentAt: vi.fn(),
        getSender: () => ({ getUid: () => 'sender-uid' }),
      };
      mockSendCustomMessage.mockResolvedValue(mockMsg);

      await CometChatUIKit.sendCustomMessage(mockMsg as any);

      expect(mockSendCustomMessage).toHaveBeenCalledWith(mockMsg);
    });
  });

  describe('layout direction', () => {
    afterEach(() => {
      CometChatUIKit.setLayoutDirection('auto');
    });

    it("is 'auto' when init settings do not set it", async () => {
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      await CometChatUIKit.init(buildTestSettings());

      expect(CometChatUIKit.getLayoutDirection()).toBe('auto');
    });

    it('applies the direction from the init settings', async () => {
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      const settings = new UIKitSettingsBuilder()
        .setAppId('test-app-id')
        .setRegion('us')
        .setLayoutDirection('rtl')
        .build();
      await CometChatUIKit.init(settings);

      expect(CometChatUIKit.getLayoutDirection()).toBe('rtl');
    });

    it('applies it before the SDK init resolves', () => {
      mockInit.mockReturnValue(new Promise(() => undefined));

      const settings = new UIKitSettingsBuilder().setLayoutDirection('rtl').build();
      void CometChatUIKit.init(settings);

      expect(CometChatUIKit.getLayoutDirection()).toBe('rtl');
    });

    it('can be changed after init with setLayoutDirection', () => {
      CometChatUIKit.setLayoutDirection('ltr');
      expect(CometChatUIKit.getLayoutDirection()).toBe('ltr');

      CometChatUIKit.setLayoutDirection('rtl');
      expect(CometChatUIKit.getLayoutDirection()).toBe('rtl');
    });

    it("init() sets it every time, so a direction set before init gives way to the settings' ('auto' when unset)", async () => {
      mockInit.mockResolvedValue(true);
      mockGetLoggedinUser.mockResolvedValue(null);

      CometChatUIKit.setLayoutDirection('rtl');
      await CometChatUIKit.init(buildTestSettings());
      expect(CometChatUIKit.getLayoutDirection()).toBe('auto');

      CometChatUIKit.setLayoutDirection('rtl');
      await CometChatUIKit.init(
        new UIKitSettingsBuilder()
          .setAppId('test-app-id')
          .setRegion('us')
          .setLayoutDirection('ltr')
          .build()
      );
      expect(CometChatUIKit.getLayoutDirection()).toBe('ltr');
    });
  });

  describe('static getters', () => {
    it('isCallingReady should return boolean', () => {
      expect(typeof CometChatUIKit.isCallingReady()).toBe('boolean');
    });

    it('getConversationUpdateSettings should return settings or null', () => {
      const result = CometChatUIKit.getConversationUpdateSettings();
      expect(result === null || typeof result === 'object').toBe(true);
    });
  });
});
