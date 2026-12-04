import { test, expect, Page, Request } from '../helpers/test';
import { loginToApp } from '../helpers';
import { TEST_USERS } from '../helpers/auth';
import { sendDirectMessage } from '../helpers/pinSave';
import { CALLEE, CALLER, callButton, newCallSession, openUserChat } from '../helpers/calls';

/**
 * E2E — setting up the Calls SDK must not disturb the user's other tabs.
 *
 * Both web SDKs use one localStorage key for the logged-in user, and in an unfocused tab the Chat
 * SDK follows it: a removal reads as a logout and a write to an empty key as a login, and each
 * closes or opens a socket. So the Calls SDK has to get its user without writing to that key.
 *
 * Each session here gets its own browser context, unlike the other call specs, so the two tabs
 * share storage as they do in a real browser. Playwright reports every page as focused, which
 * would hide all of this, so the background tab says otherwise.
 */

const USER_KEY_SUFFIX = ':common_store/user';
const CONVERSATIONS = '.cometchat-conversations';
const LOGIN_FORM = '.cometchat-login__container';

/** Long enough for a storage event or a reconnect to have landed, had there been one. */
const SETTLE_MS = 2_000;

type EventWindow = Window & { userKeyEvents: string[] };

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

  const sockets = { opened: 0, closed: 0 };
  tab.on('websocket', socket => {
    if (!socket.url().includes('websocket-')) return;
    sockets.opened += 1;
    socket.once('close', () => {
      sockets.closed += 1;
    });
  });

  await tab.goto('/');
  return {
    tab,
    sockets,
    keyEvents: () => tab.evaluate(() => (window as unknown as EventWindow).userKeyEvents),
  };
}

function storedUser(page: Page) {
  return page.evaluate(
    key => window.localStorage.getItem(key),
    `${process.env.COMETCHAT_APP_ID ?? ''}${USER_KEY_SUFFIX}`
  );
}

/**
 * The sample shows the chat only once init() or login() resolves, and both wait for calling to be
 * set up. This opens a chat with its call button, then lets any storage event land.
 */
async function expectCallingSetUp(page: Page) {
  await openUserChat(page, CALLEE.name);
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

test('loading a second tab and reloading the first leaves the session alone', async ({ page }) => {
  await loginToApp(page, CALLER.uid);
  const record = await storedUser(page);
  // Still the Chat SDK's own record, which it double-encodes. The Calls SDK writes a plain object,
  // and after that its later loads find a token they can read and stop writing, so a rewrite
  // during the login above wouldn't show up as an event below.
  expect(typeof JSON.parse(record ?? 'null')).toBe('string');

  const background = await openBackgroundTab(page);
  await expect(background.tab.locator(CONVERSATIONS)).toBeVisible({ timeout: 30_000 });
  await expect.poll(() => background.sockets.opened, { timeout: 20_000 }).toBe(1);

  await page.reload();
  await expectCallingSetUp(page);

  expect(await background.keyEvents()).toEqual([]);
  expect(background.sockets).toEqual({ opened: 1, closed: 0 });
  expect(await storedUser(page)).toBe(record);

  // The background tab's socket is still authenticated.
  // Base 36: the test app's moderation hides from the receiver a message with a phone-number-like run of digits.
  const text = `Two tabs ${Date.now().toString(36)}`;
  await sendDirectMessage({ from: CALLEE.uid, to: CALLER.uid, text });
  await expect(background.tab.locator(CONVERSATIONS).getByText(text)).toBeVisible({ timeout: 20_000 });
});

test('logging in writes the stored user once for a tab with no session', async ({ page }) => {
  await loginToApp(page, CALLER.uid, { fresh: true });
  await logOut(page);

  const background = await openBackgroundTab(page);
  await expect(background.tab.locator(LOGIN_FORM)).toBeVisible({ timeout: 30_000 });

  await page.locator('#uid-input').fill(CALLER.uid);
  await page.locator('.cometchat-login__submit-button').click();
  await expect(page.locator(CONVERSATIONS)).toBeVisible({ timeout: 60_000 });
  await expectCallingSetUp(page);

  expect(await background.keyEvents()).toEqual(['written']);
});

test('logging out removes the stored user once for the other tab', async ({ page }) => {
  await loginToApp(page, CALLER.uid, { fresh: true });

  const background = await openBackgroundTab(page);
  await expect(background.tab.locator(CONVERSATIONS)).toBeVisible({ timeout: 30_000 });
  await expectCallingSetUp(page);

  await logOut(page);
  // eslint-disable-next-line playwright/no-wait-for-timeout -- storage events that must not come have nothing to wait for
  await page.waitForTimeout(SETTLE_MS);

  expect(await background.keyEvents()).toEqual(['removed']);
});

/** A ringing-flow call being placed with the Calls SDK. */
const isRingingCallPlaced = (request: Request) =>
  request.method() === 'POST' && /\.call-[a-z]+\.cometchat\.io\/v3(\.0)?\/calls\b/.test(request.url());

function storedToken(page: Page) {
  return page.evaluate(key => {
    let parsed: unknown = window.localStorage.getItem(key);
    while (typeof parsed === 'string') parsed = JSON.parse(parsed);
    return (parsed as { authToken?: string } | null)?.authToken ?? null;
  }, `${process.env.COMETCHAT_APP_ID ?? ''}${USER_KEY_SUFFIX}`);
}

test.describe('on the ringing flow', () => {
  // The Calls SDK reads the Chat SDK's user when it needs it. So a tab follows another
  // tab's logout and login with no Calls setup of its own: no init again, no Calls login, and no
  // refusal by the kit (the SDK refuses itself while nobody is logged in).
  test('a background tab rings as whoever another tab logged in last', async ({ page, browser }) => {
    await loginToApp(page, CALLER.uid, { fresh: true });
    const background = await openBackgroundTab(page);
    await expect(background.tab.locator(CONVERSATIONS)).toBeVisible({ timeout: 30_000 });
    const placed: (string | undefined)[] = [];
    background.tab.on('request', request => {
      if (isRingingCallPlaced(request)) placed.push(request.headers().authtoken);
    });

    // Another tab logs out. This one has no chat open, as a chat open here would not survive
    // that (its message list needs the logged-in user), and nobody is logged in to ring as.
    await logOut(page);
    await expect.poll(() => background.keyEvents()).toEqual(['removed']);
    await background.tab.waitForTimeout(SETTLE_MS);
    expect(placed).toEqual([]);

    // Another user logs in there, and this tab now rings as them.
    const callee = await newCallSession(browser);
    await loginToApp(callee, CALLEE.uid);
    await page.locator('#uid-input').fill(TEST_USERS.primary);
    await page.locator('.cometchat-login__submit-button').click();
    await expect(page.locator(CONVERSATIONS)).toBeVisible({ timeout: 60_000 });
    await expect.poll(() => background.keyEvents()).toEqual(['removed', 'written']);
    const token = await storedToken(background.tab);
    expect(token).toBeTruthy();

    await openUserChat(background.tab, CALLEE.name);
    const request = background.tab.waitForRequest(isRingingCallPlaced);
    await callButton(background.tab, 'voice').click();
    expect((await request).headers().authtoken).toBe(token);
    await expect(background.tab.locator('.cometchat-outgoing-call').first()).toBeVisible({ timeout: 15_000 });
    await expect(callee.locator('.cometchat-incoming-call').first()).toBeVisible({ timeout: 20_000 });

    await background.tab.locator('.cometchat-outgoing-call__button').first().click();
    await expect(background.tab.locator('.cometchat-outgoing-call')).toBeHidden({ timeout: 5_000 });
    // Diana's card closes too: her tab reads the cancel from the call's status.
    await expect(callee.locator('.cometchat-incoming-call')).toBeHidden({ timeout: 8_000 });
    await callee.context().close();
  });
});
