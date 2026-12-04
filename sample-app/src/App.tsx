import './styles/App.css';
import { useState, useEffect, useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { CometChat } from '@cometchat/chat-sdk-javascript';
import {
  CometChatProvider,
  CometChatUIKit,
  UIKitSettingsBuilder,
  CometChatLocalize,
} from '@cometchat/chat-uikit-react';

import CometChatLogin from './components/CometChatLogin/CometChatLogin';
import CometChatCredentials from './components/CometChatCredentials/CometChatCredentials';
import { CometChatHome } from './components/CometChatHome/CometChatHome';
import { AppContextProvider } from './context/AppContext';
import { COMETCHAT_CONSTANTS } from './AppConstants';
import { sampleAppTranslations } from './locales';
import {
  KitDirectionContext,
  readStoredKitDirection,
  storeKitDirection,
} from './context/KitDirectionContext';
import {
  LanguageContext,
  readStoredLanguage,
  storeLanguage,
  useResolvedLanguage,
} from './context/LanguageContext';
import type { CometChatLayoutDirection } from '@cometchat/chat-uikit-react';

import { SDK_ENV, isOfflineRequested, offlineConfigOverrides } from './sdkEnv';
import { resolveLogout } from './utils/logoutOutcome';

/** `setOfflineConfig` exists only on kits with offline support (7.3.0+). */
type OfflineCapableBuilder = UIKitSettingsBuilder & {
  setOfflineConfig?: (config: { enabled: boolean } & Record<string, unknown>) => unknown;
};

/** Set by E2E specs that run the app in session storage mode. */
const STORAGE_MODE_KEY = 'cometchat-sample:storage-mode';

function sessionStorageModeRequested(): boolean {
  try {
    return localStorage.getItem(STORAGE_MODE_KEY) === 'session';
  } catch {
    return false;
  }
}

/**
 * The app's own strings (login, app credentials, group dialogs…) go into the kit's shared localize
 * instance, which is created here if the kit hasn't created it yet. They are registered when the
 * app loads, before anything renders: the app credentials screen renders without
 * CometChatUIKit.init(), and the login screen in the same render that init() resolves, so
 * registering them after init (as before) left both in English on a fresh load. They are added for
 * every language at once, and a language change only switches the kit's current language on the
 * same shared instance, so switching keeps them.
 */
function registerSampleAppTranslations() {
  let localize = CometChatLocalize.getSharedInstance();
  if (!localize) {
    localize = new CometChatLocalize();
    CometChatLocalize.setSharedInstance(localize);
  }
  localize.addTranslation(sampleAppTranslations);
}

registerSampleAppTranslations();

function getCredentials() {
  const appId =
    COMETCHAT_CONSTANTS.APP_ID || SDK_ENV.appId || (localStorage.getItem('appId') ?? '');
  const region =
    COMETCHAT_CONSTANTS.REGION || SDK_ENV.region || (localStorage.getItem('region') ?? '');
  const authKey =
    COMETCHAT_CONSTANTS.AUTH_KEY || SDK_ENV.authKey || (localStorage.getItem('authKey') ?? '');
  return { appId, region, authKey };
}

function hasCredentials(): boolean {
  const { appId, region, authKey } = getCredentials();
  return !!(appId && region && authKey);
}

interface IAppProps {
  theme?: string;
  locale?: string;
}

function App(props: IAppProps) {
  const [loggedInUser, setLoggedInUser] = useState<CometChat.User | null>(null);
  const [showCredentials, setShowCredentials] = useState<boolean>(!hasCredentials());
  const [isInitialized, setIsInitialized] = useState(false);
  const [theme, setTheme] = useState<'light' | 'dark'>(
    (props.theme as 'light' | 'dark') || 'light'
  );

  // Language picker: the app's language, passed to the kit as `locale`. Starts from the stored
  // choice, else the `locale` prop, else US English.
  const [language, setLanguageState] = useState<string>(() =>
    readStoredLanguage(props.locale ?? 'en-us')
  );
  const setLanguage = useCallback((next: string) => {
    storeLanguage(next);
    setLanguageState(next);
  }, []);
  // The language the app runs in: the browser's for "System language" (followed when the browser's
  // language changes), otherwise the choice.
  const appLanguage = useResolvedLanguage(language);
  const languageValue = useMemo(
    () => ({ language, appLanguage, setLanguage }),
    [language, appLanguage, setLanguage]
  );

  // The app — not the kit — sets the page's language and direction, on first load and whenever the
  // language changes: the same path a customer's app takes. This is the only place `<html dir>` is
  // written; the "Kit direction" switch below is a separate setting and never touches it.
  // useLayoutEffect: the page has its direction before the browser paints, so an RTL language
  // never shows one left-to-right frame.
  useLayoutEffect(() => {
    const root = document.documentElement;
    // Tell screen readers which language the UI is in, so they pronounce it correctly.
    root.lang = appLanguage;
    root.dir = CometChatLocalize.getDirection(appLanguage);
  }, [appLanguage]);

  // "Kit direction" switch: the kit's global layout direction, separate from the language.
  const [kitDirection, setKitDirectionState] =
    useState<CometChatLayoutDirection>(readStoredKitDirection);
  const setKitDirection = useCallback((direction: CometChatLayoutDirection) => {
    storeKitDirection(direction);
    setKitDirectionState(direction);
  }, []);
  // 'auto' is passed as "not set", so it never hides a direction given at init
  // (UIKitSettingsBuilder.setLayoutDirection) — the provider prop and the builder are one setting.
  const providerLayoutDirection = kitDirection === 'auto' ? undefined : kitDirection;
  const kitDirectionValue = useMemo(
    () => ({ kitDirection, setKitDirection }),
    [kitDirection, setKitDirection]
  );

  // Initialize SDK
  useEffect(() => {
    if (showCredentials) return;
    const { appId, region, authKey } = getCredentials();
    if (!appId || !region || !authKey) return;

    const builder: OfflineCapableBuilder = new UIKitSettingsBuilder()
      .setAppId(appId)
      .setRegion(region)
      .setAuthKey(authKey)
      .subscribePresenceForAllUsers()
      .setCallingEnabled(SDK_ENV.calling);
    // Optional host overrides (the offline E2E mode points them at a local fake server).
    if (SDK_ENV.clientHost) builder.setClientHost(SDK_ENV.clientHost);
    if (SDK_ENV.adminHost) builder.setAdminHost(SDK_ENV.adminHost);
    if (isOfflineRequested()) {
      builder.setOfflineConfig?.({ ...offlineConfigOverrides(), enabled: true });
    }
    // For E2E runs: keep the logged-in user in sessionStorage, so each tab has its own.
    if (sessionStorageModeRequested()) {
      builder.setStorageMode(CometChat.StorageMode.SESSION);
    }
    const settings = builder.build();

    CometChatUIKit.init(settings)
      .then(user => {
        setIsInitialized(true);
        if (user) {
          setLoggedInUser(user);
        }
      })
      .catch(error => {
        console.error('CometChat init failed:', error);
      });
  }, [showCredentials]);

  useEffect(() => {
    const handleThemeChange = (e: MediaQueryListEvent) => {
      setTheme(e.matches ? 'dark' : 'light');
    };
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', handleThemeChange);
    return () => mediaQuery.removeEventListener('change', handleThemeChange);
  }, []);

  const handleLoginSuccess = useCallback((user: CometChat.User) => {
    setLoggedInUser(user);
  }, []);

  const handleCredentialsSaved = () => {
    window.location.reload();
  };

  const handleChangeCredentials = () => {
    localStorage.removeItem('region');
    localStorage.removeItem('appId');
    localStorage.removeItem('authKey');
    setShowCredentials(true);
  };

  // Offline, logout() ends the session on the device and then rejects; go to sign-in unless
  // the SDK still has the user. A second tap while one logout runs is ignored.
  const logoutRunning = useRef(false);
  const handleLogout = async () => {
    if (logoutRunning.current) return;
    logoutRunning.current = true;
    const { signedOut, error } = await resolveLogout(
      () => CometChatUIKit.logout(),
      () => CometChat.getLoggedinUser()
    );
    logoutRunning.current = false;
    if (signedOut) setLoggedInUser(null);
    else console.error('CometChat logout failed:', error);
  };

  // No credentials — show credentials entry screen
  if (showCredentials) {
    return (
      <CometChatProvider theme={theme} locale={appLanguage} layoutDirection={providerLayoutDirection}>
        <CometChatCredentials onCredentialsSaved={handleCredentialsSaved} />
      </CometChatProvider>
    );
  }

  // Waiting for init
  if (!isInitialized) {
    return null;
  }

  return (
    <CometChatProvider theme={theme} locale={appLanguage} layoutDirection={providerLayoutDirection}>
      <KitDirectionContext.Provider value={kitDirectionValue}>
        <LanguageContext.Provider value={languageValue}>
          {loggedInUser ? (
            <AppContextProvider>
              <CometChatHome loggedInUser={loggedInUser} onLogout={handleLogout} />
            </AppContextProvider>
          ) : (
            <CometChatLogin
              onLoginSuccess={handleLoginSuccess}
              onChangeCredentials={handleChangeCredentials}
            />
          )}
        </LanguageContext.Provider>
      </KitDirectionContext.Provider>
    </CometChatProvider>
  );
}

export default App;
