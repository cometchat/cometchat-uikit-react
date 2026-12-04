import { test, expect, Page } from '../helpers/test';
import { loginToApp } from '../helpers';
import {
  CALLEE,
  CALLER,
  MEDIA_ARGS,
  MEDIA_PERMISSIONS,
  acceptCall,
  callButton,
  hangUpEverywhere,
  newCallSession,
  ongoingCall,
  openUserChat,
  waitUntilJoined,
} from '../helpers/calls';

/**
 * E2E — the Calls SDK 5.1 ringing flow across a user's tabs, and at logout.
 *
 * - K10: an incoming call rings in every tab. A tab that answers or declines tells the others over
 *   a BroadcastChannel, so they stop at once instead of at their next status read. The status
 *   still reads `initiated` for several seconds after an answer, so a card that closes within
 *   2 s of the answer was told by the other tab.
 * - K12: `CometChatUIKit.logout()` cancels a call ringing out and leaves a joined one, before the
 *   Chat SDK logs out.
 */

test.use({ launchOptions: { args: MEDIA_ARGS }, permissions: MEDIA_PERMISSIONS });

const PLACE_CALL = /\.call-[a-z]+\.cometchat\.io\/v3(\.0)?\/calls\b/;
const LOGIN_FORM = '.cometchat-login__container';
/** Faster than any status read could close a card after an answer. */
const TOLD_BY_TAB_MS = 2_000;

const incomingCard = (page: Page) => page.locator('.cometchat-incoming-call').first();
const outgoingScreen = (page: Page) => page.locator('.cometchat-outgoing-call').first();

/** Another tab of `page`'s browser, logged in as the same user from shared storage. */
async function secondTab(page: Page) {
  const tab = await page.context().newPage();
  await tab.goto('/');
  await expect(tab.locator('.cometchat-conversations')).toBeVisible({ timeout: 30_000 });
  return tab;
}

async function ringDiana(from: Page) {
  await openUserChat(from, CALLEE.name);
  const placed = from.waitForRequest(request => request.method() === 'POST' && PLACE_CALL.test(request.url()));
  await callButton(from, 'voice').click();
  await placed;
  await expect(outgoingScreen(from)).toBeVisible({ timeout: 15_000 });
}

/**
 * Log out from the sample's menu. A call screen covers the app, so the clicks go to the elements
 * themselves, as a keyboard user or app code would reach them.
 */
async function logOutUnderCallScreen(page: Page) {
  await page.locator('.cometchat-tab-component__tab:has-text("Chats")').first().dispatchEvent('click');
  await page.locator('.cometchat-conversations__header-menu button').first().dispatchEvent('click');
  await page.locator('.cometchat-conversations__header-menu-item--logout').first().dispatchEvent('click');
  await expect(page.locator(LOGIN_FORM)).toBeVisible({ timeout: 15_000 });
}

let caller: Page;
const tabs: Page[] = [];

test.beforeEach(async ({ page, browser }) => {
  caller = await newCallSession(browser);
  await loginToApp(page, CALLEE.uid);
  await loginToApp(caller, CALLER.uid);
});

test.afterEach(async ({ page }) => {
  await hangUpEverywhere([caller, page, ...tabs]);
  tabs.splice(0);
  await caller.context().close();
});

test.describe("the callee's two tabs", () => {
  test('answering in one tab closes the card in the other at once', async ({ page }) => {
    const other = await secondTab(page);
    tabs.push(other);
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });
    await expect(incomingCard(other)).toBeVisible({ timeout: 20_000 });

    await incomingCard(page).locator('.cometchat-incoming-call__button-accept').click();
    const answeredAt = Date.now();
    await expect(incomingCard(other)).toBeHidden({ timeout: TOLD_BY_TAB_MS });
    expect(Date.now() - answeredAt).toBeLessThan(TOLD_BY_TAB_MS + 500);

    await expect(ongoingCall(page)).toBeVisible({ timeout: 30_000 });
    await expect(ongoingCall(caller)).toBeVisible({ timeout: 30_000 });
    // The other tab neither joined nor ended the call.
    await expect(ongoingCall(other)).toBeHidden();
    // eslint-disable-next-line playwright/no-wait-for-timeout -- the other tab must not end the call, which no assertion can wait for
    await page.waitForTimeout(3_000);
    await expect(ongoingCall(caller)).toBeVisible();
  });

  test('declining in one tab closes the card in the other, and the call for the caller', async ({ page }) => {
    const other = await secondTab(page);
    tabs.push(other);
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });
    await expect(incomingCard(other)).toBeVisible({ timeout: 20_000 });

    await incomingCard(other).locator('.cometchat-incoming-call__button-decline').click();
    await expect(incomingCard(page)).toBeHidden({ timeout: TOLD_BY_TAB_MS });
    await expect(outgoingScreen(caller)).toBeHidden({ timeout: 15_000 });
  });
});

test.describe('logging out', () => {
  test('while ringing out cancels the call: the callee stops ringing', async ({ page }) => {
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });

    await logOutUnderCallScreen(caller);

    // Read from the call's status every 3 s, or heard from the closed prepared session. Left
    // alone, the callee would ring for 60 s.
    await expect(incomingCard(page)).toBeHidden({ timeout: 8_000 });
  });

  test("the callee's logout while it rings ends the call as unanswered: their other device stops ringing", async ({
    page,
    browser,
  }) => {
    const otherDevice = await newCallSession(browser);
    tabs.push(otherDevice);
    try {
      await loginToApp(otherDevice, CALLEE.uid);
      await ringDiana(caller);
      await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });
      await expect(incomingCard(otherDevice)).toBeVisible({ timeout: 20_000 });
      const endedUnanswered = caller.waitForRequest(
        request =>
          request.method() === 'PUT' &&
          /\/calls\/[^/?]+/.test(request.url()) &&
          (request.postData() ?? '').includes('"unanswered"'),
        { timeout: 20_000 }
      );

      await logOutUnderCallScreen(page);

      // Leaving the prepared session at logout closes the room; the caller then ends the call.
      await expect(outgoingScreen(caller)).toBeHidden({ timeout: 15_000 });
      await endedUnanswered;
      await expect(incomingCard(otherDevice)).toBeHidden({ timeout: 8_000 });
    } finally {
      await otherDevice.context().close();
    }
  });

  test('in a call leaves it: the call ends for the other person', async ({ page }) => {
    await ringDiana(caller);
    await acceptCall(page, caller);
    await waitUntilJoined(page, caller);

    await logOutUnderCallScreen(page);

    await expect(ongoingCall(page)).toBeHidden();
    await expect(ongoingCall(caller)).toBeHidden({ timeout: 20_000 });
    await expect(callButton(caller, 'voice')).toBeEnabled();
  });
});
