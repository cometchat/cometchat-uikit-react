import { test, expect, Page } from '../helpers/test';
import { loginToApp } from '../helpers';
import {
  CALLEE,
  CALLER,
  MEDIA_ARGS,
  MEDIA_PERMISSIONS,
  acceptCall,
  callButton,
  callControls,
  hangUpEverywhere,
  newCallSession,
  ongoingCall,
  openUserChat,
  waitUntilJoined,
} from '../helpers/calls';

/**
 * E2E — the caller on the Calls SDK 5.1 ringing flow, which every 1:1 call rings on.
 *
 * Charlie calls Diana. The caller hears the answer from its prepared session and a decline from
 * the call's status, since the Chat SDK reports neither once a call is placed this way (with
 * Connect legacy ringing off, the backend default).
 */

test.use({ launchOptions: { args: MEDIA_ARGS }, permissions: MEDIA_PERMISSIONS });

let caller: Page;

/** Charlie calls Diana, checking it goes through the Calls SDK. */
async function ringDiana(kind: 'voice' | 'video' = 'voice') {
  await openUserChat(caller, CALLEE.name);
  const placed = caller.waitForRequest(
    request => request.method() === 'POST' && /\.call-[a-z]+\.cometchat\.io\/v3(\.0)?\/calls\b/.test(request.url())
  );
  await callButton(caller, kind).click();
  await placed;
  await expect(caller.locator('.cometchat-outgoing-call').first()).toBeVisible({ timeout: 15_000 });
}

test.beforeEach(async ({ page, browser }) => {
  caller = await newCallSession(browser);
  await loginToApp(page, CALLEE.uid);
  await loginToApp(caller, CALLER.uid);
});

test.afterEach(async ({ page }) => {
  // Never leave a call ringing or running for the next test.
  await hangUpEverywhere([caller, page]);
  await caller.context().close();
});

test('rings the callee, and closes when they decline', async ({ page }) => {
  await ringDiana();
  const incoming = page.locator('.cometchat-incoming-call').first();
  await expect(incoming).toBeVisible({ timeout: 20_000 });
  await expect(incoming.locator('.cometchat-incoming-call__title')).toContainText(CALLER.name);

  await incoming.locator('.cometchat-incoming-call__button-decline').click();

  // Read from the call's status every 3 seconds.
  await expect(caller.locator('.cometchat-outgoing-call')).toBeHidden({ timeout: 15_000 });
  await expect(callButton(caller, 'voice')).toBeEnabled();
});

/** The subtitle of `name`'s row in the chats list. */
function chatPreview(page: Page, name: string) {
  return page
    .locator('.cometchat-conversations__item')
    .filter({ has: page.locator('.cometchat-conversations__item-title', { hasText: name }) })
    .first()
    .locator('.cometchat-conversations__item-subtitle');
}

/**
 * Whether a call updates the chat's preview depends on the app's conversation update settings
 * ("call activities"). Either way, the preview after the call is what a reload shows: the call's
 * outcome, or the chat's earlier message. It used to read "Voice call", then go back on a reload.
 */
test("after a declined call, the callee's chat preview is what a reload shows, never \"Voice call\"", async ({
  page,
}) => {
  const preview = chatPreview(page, CALLER.name);
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await ringDiana();
  const incoming = page.locator('.cometchat-incoming-call').first();
  await expect(incoming).toBeVisible({ timeout: 20_000 });
  await incoming.locator('.cometchat-incoming-call__button-decline').click();
  await expect(caller.locator('.cometchat-outgoing-call')).toBeHidden({ timeout: 15_000 });

  // eslint-disable-next-line playwright/no-wait-for-timeout -- the list fetches the chat 1.5, 4 and 8 s after the call ends, which no assertion can wait for
  await page.waitForTimeout(10_000);
  const live = ((await preview.textContent()) ?? '').trim();
  expect(live).not.toMatch(/^(voice|video) call$/i);

  await page.reload();
  await expect(preview).toBeVisible({ timeout: 30_000 });
  await expect(preview).toHaveText(live, { timeout: 15_000 });
});

test('joins when the callee answers, and hanging up ends the call for both', async ({ page }) => {
  await ringDiana('video');
  await acceptCall(page, caller);
  await expect(caller.locator('.cometchat-outgoing-call')).toBeHidden();

  await waitUntilJoined(caller, page);
  await callControls(caller).leave.click();

  await expect(ongoingCall(caller)).toBeHidden({ timeout: 15_000 });
  await expect(ongoingCall(page)).toBeHidden({ timeout: 20_000 });
  await expect(callButton(caller, 'video')).toBeEnabled();
});

test('cancelling closes the calling screen at once', async ({ page }) => {
  await ringDiana();
  await expect(page.locator('.cometchat-incoming-call').first()).toBeVisible({ timeout: 20_000 });

  const ended = caller.waitForRequest(
    request => request.method() === 'PUT' && /cometchat\.io\/v3(\.0)?\/calls\//.test(request.url())
  );
  await caller.locator('.cometchat-outgoing-call__button').first().click();

  await expect(caller.locator('.cometchat-outgoing-call')).toBeHidden({ timeout: 5_000 });
  await ended;
  await expect(callButton(caller, 'voice')).toBeEnabled();
});
