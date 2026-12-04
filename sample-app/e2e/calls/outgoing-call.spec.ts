import { test, expect, Page } from '../helpers/test';
import { loginToApp } from '../helpers';
import { CALLEE, CALLER, MEDIA_ARGS, MEDIA_PERMISSIONS, callButton, newCallSession, startCall } from '../helpers/calls';

/**
 * E2E — the outgoing call outlives the chat it was placed from.
 *
 * The calling screen covers the app, but a keyboard user can still reach the chat list behind it,
 * and an app can change the chat itself. Either way the header's call buttons unmount. The call
 * is kept by the kit, not by those buttons, so its screen stays and can still cancel it.
 */

test.use({ launchOptions: { args: MEDIA_ARGS }, permissions: MEDIA_PERMISSIONS });

/** Another user in Charlie's Users list, who backs no call fixture. */
const OTHER_USER = 'Alice Johnson';

test.describe('Outgoing call', () => {
  let caller: Page;

  test.beforeEach(async ({ page, browser }) => {
    caller = await newCallSession(browser);
    await loginToApp(page, CALLEE.uid);
    await loginToApp(caller, CALLER.uid);
  });

  test.afterEach(async () => {
    // Never leave a call ringing for the next test.
    const cancel = caller.locator('.cometchat-outgoing-call__button').first();
    if (await cancel.isVisible()) await cancel.click();
    await caller.context().close();
  });

  test('stays up when another chat opens behind it, and still cancels the call', async ({ page }) => {
    await startCall(caller, CALLEE.name, 'voice');
    const incoming = page.locator('.cometchat-incoming-call').first();
    await expect(incoming).toBeVisible({ timeout: 20_000 });

    // Open Alice's chat from the keyboard: the calling screen covers the list, so a click can't.
    const alice = caller.locator('.cometchat-users__item').filter({ hasText: OTHER_USER }).first();
    await alice.focus();
    await caller.keyboard.press('Enter');
    await expect(caller.locator('.cometchat-messages-wrapper .cometchat-message-header__title').first()).toContainText(
      OTHER_USER,
      { timeout: 15_000 }
    );

    const outgoing = caller.locator('.cometchat-outgoing-call');
    await expect(outgoing).toHaveCount(1);
    await expect(outgoing).toContainText(CALLEE.name);
    await expect(callButton(caller, 'voice')).toBeDisabled();
    await expect(incoming).toBeVisible();

    await outgoing.locator('.cometchat-outgoing-call__button').click();

    await expect(outgoing).toBeHidden({ timeout: 10_000 });
    await expect(incoming).toBeHidden({ timeout: 15_000 });
    await expect(callButton(caller, 'voice')).toBeEnabled();
  });
});
