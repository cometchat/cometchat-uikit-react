import { test, expect, Page, BrowserContext, Request } from '../helpers/test';
import { loginToApp } from '../helpers';
import { sendDirectMessage } from '../helpers/pinSave';
import { CALLEE, CALLER, callButton, newCallSession, openUserChat } from '../helpers/calls';

/**
 * E2E — calling-tabs.spec.ts in session storage mode, on the fixed Calls SDK.
 *
 * In session storage mode the Chat SDK keeps the logged-in user in each tab's sessionStorage, so
 * two tabs of one browser can be two people. Calls SDK 5.1.0 always read localStorage: it found
 * nothing (calls failed with USER_NOT_LOGGED_IN), or a user a local-mode build left there, and
 * calls went out as them; its login sent DELETE /me with the other tab's token. The fixed SDK reads
 * the Chat SDK's user from the storage it is in, and the kit passes it the storage mode.
 *
 * The sample runs in session mode in a tab whose localStorage has
 * `cometchat-sample:storage-mode` = `session` before the app loads.
 */

const STORAGE_MODE_KEY = 'cometchat-sample:storage-mode';
const USER_KEY_SUFFIX = ':common_store/user';
const CONVERSATIONS = '.cometchat-conversations';
const LOGIN_FORM = '.cometchat-login__container';
const APP_ID = process.env.COMETCHAT_APP_ID ?? '';

/** Long enough for a storage event or a reconnect to have landed, had there been one. */
const SETTLE_MS = 2_000;

type EventWindow = Window & { userKeyEvents: string[] };

/** A request the Calls SDK makes to log a user in or out. Neither should happen for Chat users. */
const isCallsLogin = (request: Request) =>
  /\.call-[a-z]+\.cometchat\.io\//.test(request.url()) && /\/me(\?|$)/.test(new URL(request.url()).pathname + '?');

/** Run every tab of `context` in session storage mode. */
async function useSessionMode(context: BrowserContext) {
  await context.addInitScript(modeKey => {
    window.localStorage.setItem(modeKey, 'session');
  }, STORAGE_MODE_KEY);
}

/** Watch a tab: its sockets, the Calls SDK's login requests, and storage events on the user key. */
function watch(tab: Page) {
  const sockets = { opened: 0, closed: 0 };
  const callsLogins: string[] = [];
  tab.on('websocket', socket => {
    if (!socket.url().includes('websocket-')) return;
    sockets.opened += 1;
    socket.once('close', () => {
      sockets.closed += 1;
    });
  });
  tab.on('request', request => {
    if (isCallsLogin(request)) callsLogins.push(`${request.method()} ${request.url()}`);
  });
  return { sockets, callsLogins };
}

/** A second tab in `page`'s browser, reported as unfocused, as a real background tab is. */
async function openBackgroundTab(page: Page) {
  const tab = await page.context().newPage();
  await tab.addInitScript(suffix => {
    document.hasFocus = () => false;
    const events: string[] = [];
    (window as unknown as EventWindow).userKeyEvents = events;
    window.addEventListener('storage', event => {
      if (event.key?.endsWith(suffix)) events.push(event.newValue === null ? 'removed' : 'written');
    });
  }, USER_KEY_SUFFIX);
  return {
    tab,
    ...watch(tab),
    keyEvents: () => tab.evaluate(() => (window as unknown as EventWindow).userKeyEvents),
  };
}

/** Log a tab that shows the login form in as `uid`, and reload it so its socket authenticates. */
async function logInHere(tab: Page, uid: string) {
  await tab.goto('/');
  await expect(tab.locator(LOGIN_FORM)).toBeVisible({ timeout: 30_000 });
  await tab.locator('#uid-input').fill(uid);
  await tab.locator('.cometchat-login__submit-button').click();
  await expect(tab.locator(CONVERSATIONS)).toBeVisible({ timeout: 60_000 });
  // See loginToApp: a socket opened before the login stays unauthenticated until a reload.
  await tab.reload();
  await expect(tab.locator(CONVERSATIONS)).toBeVisible({ timeout: 60_000 });
}

function storedUid(tab: Page, storage: 'local' | 'session') {
  return tab.evaluate(
    ({ key, storage: which }) => {
      const store = which === 'local' ? window.localStorage : window.sessionStorage;
      try {
        let parsed: unknown = store.getItem(key);
        while (typeof parsed === 'string') parsed = JSON.parse(parsed);
        return parsed && typeof parsed === 'object' && 'uid' in parsed ? String(parsed.uid) : null;
      } catch {
        return null;
      }
    },
    { key: `${APP_ID}${USER_KEY_SUFFIX}`, storage }
  );
}

/** Opens a chat with its call button, then lets any storage event land. */
async function expectCallingSetUp(page: Page, otherName: string) {
  await openUserChat(page, otherName);
  await expect(callButton(page, 'voice')).toBeVisible({ timeout: 15_000 });
  // eslint-disable-next-line playwright/no-wait-for-timeout -- storage events that must not come have nothing to wait for
  await page.waitForTimeout(SETTLE_MS);
}

async function logOut(page: Page) {
  await page.locator('.cometchat-tab-component__tab:has-text("Chats")').first().click();
  await page.locator('.cometchat-conversations__header-menu button').first().click();
  await page.locator('.cometchat-conversations__header-menu-item--logout').first().click();
  await expect(page.locator(LOGIN_FORM)).toBeVisible({ timeout: 15_000 });
}

/** Charlie in `page`, Diana in a background tab of the same browser, both in session mode. */
async function twoPeopleInOneBrowser(page: Page) {
  await useSessionMode(page.context());
  const front = watch(page);
  await loginToApp(page, CALLER.uid, { fresh: true });
  expect(await storedUid(page, 'session')).toBe(CALLER.uid);

  const background = await openBackgroundTab(page);
  await logInHere(background.tab, CALLEE.uid);
  expect(await storedUid(background.tab, 'session')).toBe(CALLEE.uid);
  await expectCallingSetUp(background.tab, CALLER.name);
  // Back to the conversation list, where the tests look for a new message.
  await background.tab.locator('.cometchat-tab-component__tab:has-text("Chats")').first().click();
  await expect(background.tab.locator(CONVERSATIONS)).toBeVisible();
  return { front, background };
}

test('two tabs keep their own users through loads and reloads', async ({ page }) => {
  const { front, background } = await twoPeopleInOneBrowser(page);
  const socketsBefore = { ...background.sockets };

  await page.reload();
  await expectCallingSetUp(page, CALLEE.name);

  // Each tab still has its own user, and nothing went to localStorage.
  expect(await storedUid(page, 'session')).toBe(CALLER.uid);
  expect(await storedUid(background.tab, 'session')).toBe(CALLEE.uid);
  expect(await storedUid(page, 'local')).toBeNull();
  expect(await background.keyEvents()).toEqual([]);
  // No Calls SDK login or logout, so no DELETE /me with the other tab's token.
  expect(front.callsLogins).toEqual([]);
  expect(background.callsLogins).toEqual([]);
  expect(background.sockets).toEqual(socketsBefore);

  // The background tab's socket is still authenticated.
  // Base 36: the test app's moderation hides from the receiver a message with a phone-number-like run of digits.
  const text = `Two session tabs ${Date.now().toString(36)}`;
  await sendDirectMessage({ from: CALLER.uid, to: CALLEE.uid, text });
  await expect(background.tab.locator(CONVERSATIONS).getByText(text)).toBeVisible({ timeout: 20_000 });
});

test('logging out in one tab leaves the other tab logged in', async ({ page }) => {
  const { front, background } = await twoPeopleInOneBrowser(page);
  await expectCallingSetUp(page, CALLEE.name);
  const socketsBefore = { ...background.sockets };

  await logOut(page);
  // eslint-disable-next-line playwright/no-wait-for-timeout -- storage events that must not come have nothing to wait for
  await page.waitForTimeout(SETTLE_MS);

  expect(await storedUid(page, 'session')).toBeNull();
  expect(await storedUid(background.tab, 'session')).toBe(CALLEE.uid);
  expect(await background.keyEvents()).toEqual([]);
  expect(front.callsLogins).toEqual([]);
  expect(background.sockets).toEqual(socketsBefore);

  const text = `After the other tab logged out ${Date.now().toString(36)}`;
  await sendDirectMessage({ from: CALLER.uid, to: CALLEE.uid, text });
  await expect(background.tab.locator(CONVERSATIONS).getByText(text)).toBeVisible({ timeout: 20_000 });
});

test('a ringing call goes out as the tab’s own user, not one left in localStorage', async ({ page, browser }) => {
  // Diana answers in another browser.
  const callee = await newCallSession(browser);
  await loginToApp(callee, CALLEE.uid);

  // A user a local-mode build left behind, in the Chat SDK's own (double-encoded) format.
  const leftover = JSON.stringify(
    JSON.stringify({ uid: 'e2e-leftover-user', name: 'Leftover', authToken: 'leftover-token' })
  );
  await page.context().addInitScript(
    ({ key, value }) => {
      if (!window.localStorage.getItem(key)) window.localStorage.setItem(key, value);
    },
    { key: `${APP_ID}${USER_KEY_SUFFIX}`, value: leftover }
  );
  await useSessionMode(page.context());
  const tab = watch(page);
  await loginToApp(page, CALLER.uid, { fresh: true });
  expect(await storedUid(page, 'session')).toBe(CALLER.uid);
  const ownToken = await page.evaluate(
    key => {
      let parsed: unknown = window.sessionStorage.getItem(key);
      while (typeof parsed === 'string') parsed = JSON.parse(parsed);
      return (parsed as { authToken?: string } | null)?.authToken ?? null;
    },
    `${APP_ID}${USER_KEY_SUFFIX}`
  );
  expect(ownToken).toBeTruthy();

  await openUserChat(page, CALLEE.name);
  const placed = page.waitForRequest(
    request => request.method() === 'POST' && /\.call-[a-z]+\.cometchat\.io\/v3(\.0)?\/calls\b/.test(request.url())
  );
  await callButton(page, 'voice').click();
  const request = await placed;
  expect((await request.allHeaders()).authtoken).toBe(ownToken);
  await expect(page.locator('.cometchat-outgoing-call').first()).toBeVisible({ timeout: 15_000 });
  await expect(callee.locator('.cometchat-incoming-call').first()).toBeVisible({ timeout: 20_000 });

  await page.locator('.cometchat-outgoing-call__button').first().click();
  await expect(page.locator('.cometchat-outgoing-call')).toBeHidden({ timeout: 5_000 });

  // The leftover was neither used nor touched, and the Calls SDK logged nobody in or out.
  expect(await page.evaluate(key => window.localStorage.getItem(key), `${APP_ID}${USER_KEY_SUFFIX}`)).toBe(leftover);
  expect(tab.callsLogins).toEqual([]);
  // Diana's card closes too: her tab reads the cancel from the call's status.
  await expect(callee.locator('.cometchat-incoming-call')).toBeHidden({ timeout: 8_000 });
  await callee.context().close();
});
