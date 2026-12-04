import { test, expect, Page } from '../helpers/test';
import { loginToApp, TEST_USERS } from '../helpers';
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
 * E2E — the callee on the Calls SDK 5.1 ringing flow, which every 1:1 call rings on.
 *
 * Diana's tab prepares the call's session while it rings, reads the call's status every 3 s (with
 * Connect legacy ringing off, the Chat SDK hears nothing after `initiated`), and answers a second
 * call with `busy` while she is in one. Calls an older app places on today's flow are answered
 * with today's accept; the sample can't place one, so the unit specs cover that.
 */

test.use({ launchOptions: { args: MEDIA_ARGS }, permissions: MEDIA_PERMISSIONS });

const PLACE_CALL = /\.call-[a-z]+\.cometchat\.io\/v3(\.0)?\/calls\b/;

const incomingCard = (page: Page) => page.locator('.cometchat-incoming-call').first();
const outgoingScreen = (page: Page) => page.locator('.cometchat-outgoing-call').first();

let caller: Page;
const extraSessions: Page[] = [];

/** Charlie calls Diana, checking the Calls SDK places it. */
async function ringDiana(
  from: Page,
  kind: 'voice' | 'video' = 'voice',
  { waitForScreen = true }: { waitForScreen?: boolean } = {}
) {
  await openUserChat(from, CALLEE.name);
  const placed = from.waitForRequest(request => request.method() === 'POST' && PLACE_CALL.test(request.url()));
  await callButton(from, kind).click();
  await placed;
  if (waitForScreen) await expect(outgoingScreen(from)).toBeVisible({ timeout: 15_000 });
}

test.afterEach(async ({ page }) => {
  // Never leave a call ringing or running for the next test.
  await hangUpEverywhere([caller, page, ...extraSessions]);
  for (const p of [caller, ...extraSessions.splice(0)]) await p.context().close();
});

test.describe('both sides on the ringing flow', () => {
  test.beforeEach(async ({ page, browser }) => {
    caller = await newCallSession(browser);
    await loginToApp(page, CALLEE.uid);
    await loginToApp(caller, CALLER.uid);
  });

  test('answering joins the prepared session, and hanging up ends the call for both', async ({ page }) => {
    await ringDiana(caller, 'video');
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });
    await expect(incomingCard(page).locator('.cometchat-incoming-call__title')).toContainText(CALLER.name);

    await acceptCall(page, caller);
    await expect(incomingCard(page)).toBeHidden();
    await expect(outgoingScreen(caller)).toBeHidden();

    await waitUntilJoined(page, caller);
    await callControls(page).leave.click();
    await expect(ongoingCall(page)).toBeHidden({ timeout: 15_000 });
    await expect(ongoingCall(caller)).toBeHidden({ timeout: 20_000 });
    await expect(callButton(caller, 'video')).toBeEnabled();
  });

  test('declining closes the call on both sides', async ({ page }) => {
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });
    // Diana's tab prepares the call's session, which tells Charlie's screen her device rings.
    await expect(outgoingScreen(caller).locator('.cometchat-outgoing-call__subtitle')).toHaveText('Ringing...', {
      timeout: 15_000,
    });

    const ended = page.waitForRequest(request => request.method() === 'PUT' && /cometchat\.io\/v3(\.0)?\/calls\//.test(request.url()));
    await incomingCard(page).locator('.cometchat-incoming-call__button-decline').click();
    await ended;

    await expect(incomingCard(page)).toBeHidden({ timeout: 5_000 });
    // The caller reads the decline from the call's status every 3 seconds.
    await expect(outgoingScreen(caller)).toBeHidden({ timeout: 15_000 });
    await expect(callButton(caller, 'voice')).toBeEnabled();
  });

  test("the callee's card closes within seconds of the caller cancelling", async ({ page }) => {
    // Diana has Charlie's chat open, so she can call him back once his call is over.
    await openUserChat(page, CALLER.name);
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });
    await expect(callButton(page, 'voice')).toBeDisabled();

    await caller.locator('.cometchat-outgoing-call__button').first().click();
    await expect(outgoingScreen(caller)).toBeHidden({ timeout: 5_000 });

    // Read from the call's status every 3 seconds, or heard from the closed prepared session.
    const cancelledAt = Date.now();
    await expect(incomingCard(page)).toBeHidden({ timeout: 8_000 });
    expect(Date.now() - cancelledAt).toBeLessThan(8_000);
    // The Chat SDK reports no cancel, so the buttons follow the ring, which ended with the card.
    await expect(callButton(page, 'voice')).toBeEnabled();
  });

  test('a call placed again right after a cancel rings, rather than being answered busy', async ({ page }) => {
    test.setTimeout(90_000);
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });

    // Diana's status reads don't show the cancel yet, as when Charlie calls again within a second.
    const statusRead = /cometchat\.io\/v3(\.0)?\/calls\/[^/?]+(\?|$)/;
    await page.route(statusRead, route =>
      route.request().method() === 'GET'
        ? route.fulfill({ json: { data: [{ status: 'initiated' }] } })
        : route.fallback()
    );
    await caller.locator('.cometchat-outgoing-call__button').first().click();
    await expect(outgoingScreen(caller)).toBeHidden({ timeout: 5_000 });
    await callButton(caller, 'voice').click();

    // Diana's device rings for the new call, which tells Charlie's screen.
    await expect(outgoingScreen(caller).locator('.cometchat-outgoing-call__subtitle')).toHaveText('Ringing...', {
      timeout: 15_000,
    });
    await page.unroute(statusRead);
    await acceptCall(page, caller);
    await waitUntilJoined(page, caller);
  });

  test('an answered call stays up once the caller joins, past the time the callee waits for them', async ({ page }) => {
    await ringDiana(caller);
    await acceptCall(page, caller);
    await waitUntilJoined(page, caller);

    // Diana's tab ends a call the caller never joins after 15 s.
    // eslint-disable-next-line playwright/no-wait-for-timeout -- the call must stay up past that wait, which no event marks
    await page.waitForTimeout(18_000);
    await expect(ongoingCall(page)).toBeVisible();
    await expect(ongoingCall(caller)).toBeVisible();
  });

  test("an answer that crosses the caller's cancel doesn't leave the callee in the call", async ({ page }) => {
    test.setTimeout(90_000);
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });

    // The status read just before the answer doesn't show the cancel yet, as when the two cross.
    const statusRead = /cometchat\.io\/v3(\.0)?\/calls\/[^/?]+(\?|$)/;
    let stale = true;
    await page.route(statusRead, async route => {
      if (!stale || route.request().method() !== 'GET') return route.fallback();
      stale = false;
      await route.fulfill({ json: { data: [{ status: 'initiated' }] } });
    });
    await Promise.all([
      caller.locator('.cometchat-outgoing-call__button').first().click(),
      incomingCard(page).locator('.cometchat-incoming-call__button-accept').click(),
    ]);

    await expect(outgoingScreen(caller)).toBeHidden({ timeout: 5_000 });
    await page.unroute(statusRead);
    // Diana's tab joins an empty room, which takes a few seconds to show. The backend then reports
    // the call ongoing, not cancelled, so it is the 15 s wait for the caller that ends it.
    // eslint-disable-next-line playwright/no-wait-for-timeout -- the empty room shows only after a few seconds, with nothing to wait on
    await page.waitForTimeout(6_000);
    await expect(ongoingCall(page)).toBeHidden({ timeout: 20_000 });

    // Diana isn't left busy: Charlie's next call rings for her.
    await ringDiana(caller);
    await expect(incomingCard(page)).toBeVisible({ timeout: 20_000 });
  });

  test('a second call during a call is answered busy and never shown', async ({ page, browser }) => {
    test.setTimeout(120_000);
    // Alice logs in first: a login that starts once a call is answered does not come up in this
    // environment (it hangs on the home screen until the test times out).
    const third = await newCallSession(browser);
    extraSessions.push(third);
    await loginToApp(third, TEST_USERS.primary);

    await ringDiana(caller);
    await acceptCall(page, caller);

    // Alice calls Diana mid-call.
    const answered = page.waitForRequest(
      request => request.method() === 'PUT' && /cometchat\.io\/v3(\.0)?\/calls\//.test(request.url()),
      { timeout: 20_000 }
    );
    // Diana answers busy at once, so the calling screen can be gone before it is looked for.
    await ringDiana(third, 'voice', { waitForScreen: false });
    await answered;

    // Alice's call reads busy from its status and closes; Diana saw nothing and is still in the call.
    // With two calls running, a third browser here can stall for 20 s or so before it reads the status.
    await expect(outgoingScreen(third)).toBeHidden({ timeout: 45_000 });
    await expect(page.locator('.cometchat-incoming-call')).toHaveCount(0);
    await expect(ongoingCall(page)).toBeVisible();
    await expect(ongoingCall(caller)).toBeVisible();
  });
});
