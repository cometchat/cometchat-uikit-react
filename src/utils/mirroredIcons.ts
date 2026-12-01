/**
 * Directional icons that mirror in right-to-left layouts (RTL plan, RE2.1). Internal (F2
 * decision 7): there is no public API for icon mirroring.
 *
 * The design's web list, confirmed 2026-11-09: every icon Google marks to mirror in its Android
 * set — back/forward arrows, sideways chevrons, send, reply and call-direction arrows — plus
 * videocam, content_copy, chat and sticky_note_2. Media controls, handsets, mic, attach, emoji,
 * close, search, read ticks, pin, file types and logos never mirror; a handset or videocam paired
 * with a call-direction arrow does (design: phone_callback, phone_missed). Vertical arrows (the AI
 * chat's send arrow points up) have no direction to mirror.
 *
 * Icons drawn by kit markup carry {@link MIRROR_ICON_CLASS} directly. The helpers below are for
 * icons chosen at runtime: an `iconURL` handed to a menu, or a message-type icon name.
 */
import copyIcon from '../assets/Copy.svg';
import replyIcon from '../assets/reply.svg';
import replyInThreadIcon from '../assets/reply_in_thread.svg';
import sendPrivatelyIcon from '../assets/send_message_privately.svg';
import videocamIcon from '../assets/videocam.svg';

/** The class that mirrors an icon under `:dir(rtl)` (styles/index.css). */
export const MIRROR_ICON_CLASS = 'cometchat-icon--mirror';

/**
 * The kit's own directional icons that reach a menu or an action sheet as an `iconURL` or an
 * image (the message options, the composer's attachment options). Only these URLs are mirrored;
 * any other URL, such as an app's own icon, is left as drawn.
 */
const MIRRORED_ICON_URLS: ReadonlySet<string> = new Set([
  copyIcon,
  replyIcon,
  replyInThreadIcon,
  sendPrivatelyIcon,
  videocamIcon,
]);

/** Whether an icon URL is one of the kit's own directional icons. */
export function isMirroredIcon(url: string | null | undefined): boolean {
  return typeof url === 'string' && MIRRORED_ICON_URLS.has(url);
}

/**
 * Message-type icon names (the `--<name>` modifiers of the subtitle and preview icons) whose
 * glyph is directional: the videocam, sticky_note_2, and the call icons that pair a handset or a
 * videocam with a call-direction arrow. The design mirrors those combined icons (phone_callback,
 * phone_missed, missed_video_call…); only the bare handset stays as drawn.
 */
const MIRRORED_MESSAGE_ICON_NAMES: ReadonlySet<string> = new Set([
  'video',
  'sticker',
  'incoming-video-call',
  'outgoing-video-call',
  'incoming-audio-call',
  'outgoing-audio-call',
]);

/** Whether a message-type icon (by its modifier name) mirrors in RTL. */
export function isMirroredMessageIcon(name: string | null | undefined): boolean {
  return typeof name === 'string' && MIRRORED_MESSAGE_ICON_NAMES.has(name);
}

/**
 * Whether a call icon class (`…__icon--<direction>-<audio|video>`, as the call and action bubbles
 * use) is a handset or videocam with a call-direction arrow, which mirrors in RTL. The hung-up
 * handset (`--call-ended`) and the error icon stay as drawn.
 */
export function isMirroredCallIcon(className: string | null | undefined): boolean {
  return (
    typeof className === 'string' && /--(incoming|outgoing|missed)-(audio|video)$/.test(className)
  );
}
