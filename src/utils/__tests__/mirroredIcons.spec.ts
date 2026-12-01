import { describe, expect, it } from 'vitest';
import {
  MIRROR_ICON_CLASS,
  isMirroredCallIcon,
  isMirroredIcon,
  isMirroredMessageIcon,
} from '../mirroredIcons';
import replyIcon from '../../assets/reply.svg';
import copyIcon from '../../assets/Copy.svg';
import sendPrivatelyIcon from '../../assets/send_message_privately.svg';
import videocamIcon from '../../assets/videocam.svg';
import photoIcon from '../../assets/photo.svg';
import micIcon from '../../assets/mic.svg';
import searchIcon from '../../assets/search.svg';
import pinIcon from '../../assets/pin.svg';
import playIcon from '../../assets/play_arrow.svg';

describe('isMirroredIcon (RTL plan RE2.1)', () => {
  it('uses the documented modifier class', () => {
    expect(MIRROR_ICON_CLASS).toBe('cometchat-icon--mirror');
  });

  it.each([
    ['reply', replyIcon],
    ['content_copy', copyIcon],
    ['chat (send privately)', sendPrivatelyIcon],
    ['videocam (attach video)', videocamIcon],
  ])('mirrors the kit’s %s icon', (_name, url) => {
    expect(isMirroredIcon(url)).toBe(true);
  });

  it.each([
    ['mic', micIcon],
    ['search', searchIcon],
    ['pin', pinIcon],
    ['play (media control)', playIcon],
    ['photo (attach image)', photoIcon],
  ])('never mirrors %s', (_name, url) => {
    expect(isMirroredIcon(url)).toBe(false);
  });

  it("never mirrors an app's own icon or a missing one", () => {
    expect(isMirroredIcon('https://example.com/my-reply.svg')).toBe(false);
    expect(isMirroredIcon(undefined)).toBe(false);
    expect(isMirroredIcon(null)).toBe(false);
  });
});

describe('isMirroredMessageIcon (RTL plan RE2.1)', () => {
  it.each([
    'video',
    'sticker',
    'incoming-video-call',
    'outgoing-video-call',
    'incoming-audio-call',
    'outgoing-audio-call',
  ])(
    'mirrors the %s message-type icon',
    name => {
      expect(isMirroredMessageIcon(name)).toBe(true);
    }
  );

  it.each(['image', 'audio', 'file', 'poll', ''])(
    'leaves the %s icon as drawn',
    name => {
      expect(isMirroredMessageIcon(name)).toBe(false);
    }
  );
});

describe('isMirroredCallIcon (design: phone_callback, phone_missed mirror in RTL)', () => {
  it.each([
    'cometchat-call-bubble__icon--incoming-audio',
    'cometchat-call-bubble__icon--outgoing-video',
    'cometchat-action-bubble__icon--missed-audio',
    'cometchat-action-bubble__icon--missed-video',
  ])('mirrors %s (handset or videocam + direction arrow)', cls => {
    expect(isMirroredCallIcon(cls)).toBe(true);
  });

  it.each(['cometchat-action-bubble__icon--call-ended', 'cometchat-action-bubble__icon--error', ''])(
    'leaves %s as drawn',
    cls => {
      expect(isMirroredCallIcon(cls)).toBe(false);
    }
  );
});
