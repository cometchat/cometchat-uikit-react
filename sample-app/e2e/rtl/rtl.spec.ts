import type { Locator, Page } from '@playwright/test';
import { test, expect } from '../helpers/test';
import { loginToApp, openStrategyChat } from '../helpers';
import { stageAndSendAttachment } from '../helpers/attachments';
import { expectSendAccepted, MAIN_LIST } from '../helpers/send';
import { sendStrategyMessage } from '../helpers/pinSave';
import { SECONDARY_UID, waitForBubbleSettled } from '../helpers/threads';

/**
 * E2E — right-to-left layout (catalog R4).
 *
 * The same chat is checked in three setups:
 * - the page left to right, the kit on its default (`auto`): the baseline, which also proves the
 *   measurements below tell the two directions apart;
 * - the app switched to Arabic (the sample app's "Language" menu), so the app sets
 *   `<html dir="rtl">` and the kit, on `auto`, follows it: the path a customer's app takes;
 * - the page left to right, the kit's own setting on `rtl` (the sample app's "Kit direction"
 *   menu, which sets `<CometChatProvider layoutDirection>`), which must not touch `<html dir>`.
 *
 * In RTL: outgoing bubbles sit on the left and incoming on the right, the composer runs right to
 * left (attachment button on the right, send on the left), menus opened near the left edge stay
 * on screen, and the audio player still reads left to right (play button, then the waveform).
 */

type Mode = 'ltr-baseline' | 'page-rtl' | 'kit-rtl';

const MODES: { mode: Mode; title: string; rtl: boolean }[] = [
  { mode: 'ltr-baseline', title: 'page LTR, kit auto', rtl: false },
  { mode: 'page-rtl', title: 'app language Arabic (<html dir="rtl">), kit auto', rtl: true },
  { mode: 'kit-rtl', title: 'page LTR, kit setting RTL', rtl: true },
];

const COMPOSER = '.cometchat-messages-wrapper .cometchat-message-composer';

async function box(locator: Locator) {
  await expect(locator).toBeVisible({ timeout: 15_000 });
  const b = await locator.boundingBox();
  if (!b) throw new Error('element has no box');
  return { left: b.x, right: b.x + b.width, center: b.x + b.width / 2, width: b.width };
}

/**
 * Pick an entry from a submenu of the sample app's chats header menu ("Kit direction",
 * "Language"), after login: storing the choice before login would put it in the saved session
 * that later tests in this worker start from.
 */
async function pickFromHeaderMenu(page: Page, submenu: RegExp, choice: string) {
  const headerMenu = page.locator('.cometchat-conversations__header-menu').first();
  const trigger = headerMenu.locator('button').first();
  await trigger.click();
  const item = page.getByRole('menuitem', { name: submenu });
  await expect(item).toBeVisible({ timeout: 5_000 });
  // Click only: a hover starts the submenu's open timer, and a click after it fires would close it.
  await item.click();
  const option = page.getByRole('menuitem', { name: choice, exact: true });
  await expect(option).toBeVisible({ timeout: 5_000 });
  await option.click();
  // The whole menu closed. Checked without its labels: after picking Arabic they are no longer
  // English, so a name-based check would pass even with the menu still open.
  await expect(trigger).toHaveAttribute('aria-expanded', 'false', { timeout: 5_000 });
  await expect(headerMenu.getByRole('menuitem')).toHaveCount(0, { timeout: 5_000 });
}

for (const { mode, title, rtl } of MODES) {
  test.describe(`RTL layout: ${title}`, () => {
    test.afterEach(async ({ page }) => {
      // Both choices are kept in localStorage; clear them so nothing after this test inherits them.
      if (mode !== 'ltr-baseline' && !page.isClosed()) {
        await page
          .evaluate(() => {
            localStorage.removeItem('cometchat-kit-direction');
            localStorage.removeItem('cometchat-language');
          })
          .catch(() => {});
      }
    });

    test(`bubbles, composer, menus and the audio player (${mode})`, async ({ page }) => {
      // Uploading the audio message alone has taken 40 s on a slow connection.
      test.slow();
      await loginToApp(page);
      if (mode === 'kit-rtl') await pickFromHeaderMenu(page, /Kit direction/, 'Right to left');
      // Arabic is listed by its own name. Once picked, the labels are in Arabic, so after this the
      // test finds elements by class or by their Arabic text, not by English text.
      if (mode === 'page-rtl') await pickFromHeaderMenu(page, /Language/, '\u0627\u0644\u0639\u0631\u0628\u064a\u0629');
      await openStrategyChat(page);

      const list = page.locator(MAIN_LIST).first();

      await test.step('direction', async () => {
        const html = page.locator('html');
        if (mode === 'page-rtl') {
          await expect(html).toHaveAttribute('dir', 'rtl');
          await expect(html).toHaveAttribute('lang', 'ar');
        } else {
          // The kit's own setting never touches the page's direction.
          await expect(html).not.toHaveAttribute('dir', 'rtl');
        }
        await expect
          .poll(() => list.evaluate(el => getComputedStyle(el).direction))
          .toBe(rtl ? 'rtl' : 'ltr');
      });

      await test.step('outgoing bubbles on the sender side, incoming opposite', async () => {
        const text = `rtl layout ${mode} ${Date.now().toString(36)}`;
        const input = page.locator(`${COMPOSER} [contenteditable="true"]`).first();
        await input.click();
        await input.fill(text);
        await expectSendAccepted(page, () => input.press('Enter'), { text });

        const listBox = await box(list);
        const mine = list
          .locator('.cometchat-message-bubble__wrapper--outgoing')
          .filter({ hasText: text })
          .last()
          .locator('.cometchat-message-bubble__body')
          .first();
        await waitForBubbleSettled(mine);
        const mineBox = await box(mine);
        if (rtl) expect(mineBox.center, 'outgoing bubble should sit on the left').toBeLessThan(listBox.center);
        else expect(mineBox.center, 'outgoing bubble should sit on the right').toBeGreaterThan(listBox.center);

        // An incoming message from another member, sent over REST, so the check always has a bubble
        // to measure (the chat's history may hold none in view).
        const incomingText = `rtl incoming ${mode} ${Date.now().toString(36)}`;
        await sendStrategyMessage({ as: SECONDARY_UID, text: incomingText });
        const theirs = list
          .locator(
            '.cometchat-message-bubble__wrapper:not(.cometchat-message-bubble__wrapper--outgoing)'
          )
          .filter({ hasText: incomingText })
          .last()
          .locator('.cometchat-message-bubble__body')
          .first();
        await expect(theirs, 'the incoming message should arrive in the open chat').toBeVisible({
          timeout: 15_000,
        });
        await waitForBubbleSettled(theirs);
        const theirsBox = await box(theirs);
        if (rtl)
          expect(theirsBox.center, 'incoming bubble should sit on the right').toBeGreaterThan(
            listBox.center
          );
        else
          expect(theirsBox.center, 'incoming bubble should sit on the left').toBeLessThan(
            listBox.center
          );
      });

      await test.step('composer runs in the layout direction', async () => {
        const composer = page.locator(COMPOSER).first();
        const attach = await box(composer.locator('.cometchat-message-composer__attachment-button').first());
        const input = await box(composer.locator('[contenteditable="true"]').first());
        const send = await box(composer.locator('.cometchat-message-composer__send-button').first());
        if (rtl) {
          expect(attach.center, 'attachment button should be on the right of the input').toBeGreaterThan(input.center);
          expect(send.center, 'send button should be on the left of the input').toBeLessThan(input.center);
        } else {
          expect(attach.center).toBeLessThan(input.center);
          expect(send.center).toBeGreaterThan(input.center);
        }
      });

      await test.step('a menu opened from a bubble stays on screen', async () => {
        const viewport = page.viewportSize();
        if (!viewport) throw new Error('no viewport');
        const wrapper = list
          .locator('.cometchat-message-bubble__wrapper--outgoing')
          .filter({ has: page.locator('.cometchat-text-bubble') })
          .last();
        const body = wrapper.locator('.cometchat-message-bubble__body').first();
        await waitForBubbleSettled(body);
        await body.hover();
        // By class, not by its label: the label is translated in the Arabic run.
        const more = wrapper.locator('.cometchat-context-menu__trigger').first();
        await expect(more).toBeVisible({ timeout: 5_000 });
        await more.click();
        const menu = page.getByRole('menu').last();
        const menuBox = await box(menu);
        expect(menuBox.left, 'menu should not overflow the left edge').toBeGreaterThanOrEqual(0);
        expect(menuBox.right, 'menu should not overflow the right edge').toBeLessThanOrEqual(viewport.width);
        // The menu moves focus to its first item a frame after it opens, and handles Escape from
        // there; pressing Escape before that would reach nothing.
        await expect(page.getByRole('menuitem').first()).toBeFocused({ timeout: 5_000 });
        await page.keyboard.press('Escape');
        await expect(page.getByRole('menuitem')).toHaveCount(0, { timeout: 5_000 });
      });

      await test.step('a mention keeps "@" in front of the name in a right-to-left sentence', async () => {
        const input = page.locator(`${COMPOSER} [contenteditable="true"]`).first();
        await input.click();
        // An Arabic word first, so in RTL the paragraph runs right to left around the mention.
        await input.pressSequentially('مرحبا @');
        const suggestion = page.locator('.cometchat-message-composer__mentions-list [role="option"]').first();
        await expect(suggestion).toBeVisible({ timeout: 10_000 });
        await suggestion.click();
        const chip = input.locator('.cometchat-mentions').first();
        await expect(chip).toBeVisible({ timeout: 5_000 });
        // The test users have Latin names: "@" must be drawn left of the name's last letter.
        const order = await chip.evaluate(el => {
          const text = el.firstChild;
          if (!text || text.nodeType !== Node.TEXT_NODE || !text.textContent) return null;
          const at = document.createRange();
          at.setStart(text, 0);
          at.setEnd(text, 1);
          const last = document.createRange();
          last.setStart(text, text.textContent.length - 1);
          last.setEnd(text, text.textContent.length);
          return { at: at.getBoundingClientRect().left, last: last.getBoundingClientRect().left, text: text.textContent };
        });
        expect(order, 'mention chip should hold its text').not.toBeNull();
        expect(order!.text.startsWith('@')).toBe(true);
        expect(order!.at, `"@" should come before the name in "${order!.text}"`).toBeLessThan(order!.last);
        await input.press('ControlOrMeta+a');
        await input.press('Delete');
      });

      await test.step('the emoji keyboard opens fully on screen', async () => {
        const viewport = page.viewportSize();
        if (!viewport) throw new Error('no viewport');
        await page.locator(`${COMPOSER} .cometchat-message-composer__emoji-button`).first().click();
        const keyboard = await box(page.locator('.cometchat-emoji-keyboard').first());
        expect(keyboard.left, 'emoji keyboard should not overflow the left edge').toBeGreaterThanOrEqual(0);
        expect(keyboard.right, 'emoji keyboard should not overflow the right edge').toBeLessThanOrEqual(viewport.width);
        await page.keyboard.press('Escape');
        await expect(page.locator('.cometchat-emoji-keyboard')).toHaveCount(0, { timeout: 5_000 });
      });

      await test.step('the audio player still reads left to right', async () => {
        // The baseline needs no audio message: the player is LTR in every direction, which the
        // two RTL setups are there to show.
        if (!rtl) return;
        // The attachment menu is found by its titles, which are translated in the Arabic run
        // (message_composer_attach_audio in the kit's Arabic strings).
        await stageAndSendAttachment(
          page,
          'Audio',
          mode === 'page-rtl' ? { title: '\u0625\u0631\u0641\u0627\u0642 \u0635\u0648\u062a' } : {}
        );
        const player = list
          .locator('.cometchat-message-bubble__wrapper--outgoing')
          .last()
          .locator('.cometchat-audio-bubble__audio-item, .cometchat-audios-bubble__card')
          .first();
        await expect(player).toBeVisible({ timeout: 30_000 });
        expect(await player.evaluate(el => getComputedStyle(el).direction)).toBe('ltr');
        // Play/pause first, then the waveform or seek bar, as drawn in LTR.
        const play = await box(
          player
            .locator(
              '.cometchat-audio-bubble__play-button, .cometchat-audio-bubble__pause-button, .cometchat-audio-bubble__download-button, .cometchat-audios-bubble__play-btn'
            )
            .first()
        );
        const track = await box(
          player.locator('.cometchat-audio-bubble__waveform, .cometchat-audios-bubble__slider').first()
        );
        expect(play.center, 'play button should be left of the waveform').toBeLessThan(track.center);
      });
    });
  });
}
