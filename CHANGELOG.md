# v7.5.1

## New
- None

## Enhancements
- Updated `hideGroupActionMessages` on `CometChatMessageList` to leave group notices out of the pages it loads, as well as out of what it draws. Up to 7.5.0 the notices were fetched and then hidden, so a chat whose newest messages were mostly notices could show only a few rows and never load older ones. A `messagesRequestBuilder` keeps its own filters; any notices it fetches are hidden when drawn. Turning it on or off reloads an open chat.
- Updated `CometChatMessageList` to mark a group notice, such as a member joining, as read when it arrives while the user is at the newest messages, unless they've marked the chat unread. This includes notices that `hideGroupActionMessages` hides. `onMessageRead` is now called for them, as for other messages.

## Fixes
- Fixed messages that a message list leaves out (through `messageTypes`, `messageCategories`, the types and categories of a `messagesRequestBuilder`, or `hideGroupActionMessages`) being treated as new when they arrive. Up to 7.5.0, such a message could be drawn until the chat was reopened, be counted on the new-messages button and play the incoming sound; a hidden group notice was only counted. It is now left out when it arrives, as it is on reload, and still marked as read.
- Fixed a chat staying unread when its only unread messages are ones the list leaves out. Opening the chat marks it read, and so does reaching the bottom when such a message arrived while the user was scrolled up.
- Fixed the "New messages" line going missing when the last read message is one the list leaves out. It now sits above the first unread message the list shows.
- Fixed the "New messages" line sitting above the user's own messages. It now sits above the first unread message from someone else.
- Fixed a jump to a message the list leaves out, from search for example. Up to 7.5.0 the list drew that message anyway, or, for a hidden group notice, didn't scroll. It now opens at the next message the list shows, centred, or at the bottom if there's none.
- Fixed a jump to a message that isn't loaded yet, from a quoted reply for example, undoing the user's Mark as unread.
- Fixed the user's own group and call actions on this device, such as removing a member or starting a call, counting as new messages while they were scrolled up.
- Fixed a `messagesRequestBuilder` without `setUID` or `setGUID` loading no messages, or messages from other chats, depending on its filters. The list now sets its own user or group, as v6 did, on a copy; the builder you pass is never changed. A builder set to a different chat now loads the list's own chat.
- Fixed a `messagesRequestBuilder` with a limit under 30 treating a full page of newer messages as the newest, after a jump or a reconnect. Up to 7.5.0 the list then skipped the messages in between until the chat was reopened.
- Fixed, with offline support on, a chat staying unread when the messages caught up after reconnecting were all ones the list leaves out.
- Fixed, with offline support on, a message staying unread when its read receipt failed to send as it arrived. The receipt is now sent again after the next sync.
- Fixed, with offline support on, a failed read being sent again later, even if the user had marked the chat unread since, or had logged out before it failed.

# v7.5.0

## New
- Added Calls SDK ringing for 1:1 calls. Outgoing and incoming 1:1 calls now ring, connect and end through the Calls SDK instead of the Chat SDK. Calls from apps still on legacy ringing are answered and declined as before. Group calls still start with a meeting message.
- Added a "Ringing..." status to the outgoing call screen, shown once the other person's device starts ringing.
- Added ringing sync across browser tabs. When a call is answered or declined in one tab, it stops ringing in the user's other tabs (within about 3 seconds in browsers without `BroadcastChannel`).
- Added busy handling. A 1:1 call that arrives while the user is already in or ringing for a call is answered busy, and is not shown.
- Added ring timeouts. The caller rings for 45 seconds before the call ends as unanswered, and the callee rings for up to 60 seconds.
- Added the `CALL_NOT_PLACED` error, sent to `onError` when placing a call doesn't finish within 15 seconds.
- Added the `callSettingsBuilder` option to `useCometChatCallButtons` and the `callSettings` option to `useOngoingCall`, for apps that build their own call screens.
- Calls SDK ringing grows the kit: its gzipped entry budget moves from 764 kB to 779 kB (measured 769 kB for the ESM entry).

## Enhancements
- Updated `CometChatProvider` to draw the outgoing and ongoing call screens, so a call carries on when the user leaves the chat it was placed from.
- Updated the call buttons so all of them are disabled while a call the UI Kit placed is in progress. Without `CometChatProvider`, unmounting the call buttons cancels a call that is still ringing.
- Updated `CometChatUIKit.logout()` to cancel or leave a 1:1 call on the ringing flow, or leave a group call (waiting at most 3 seconds), then log out of the Calls SDK.
- Improved call settings so your settings now apply on top of the UI Kit's defaults on every call screen, including group calls, meetings and `CometChatOngoingCall`. Set only what you want to change. If a component has no settings, `GlobalConfig.callSettingsBuilder` is used. A 1:1 call's settings are fixed when the call is placed or starts ringing.
- Updated `CometChatOngoingCall` and `useOngoingCall` so `isAudioOnly`, when set, decides whether a call is voice or video, even when your call settings set `sessionType`.
- Updated the UI Kit to publish `call/accepted`, `call/rejected`, `call/cancelled` and `call/ended` for 1:1 calls itself. While **Connect legacy ringing** is off in the dashboard (the default), the other side's call screen updates within a few seconds, and the call's message in the chat can take up to about 25 seconds.
- Improved call previews in the conversation list to show how the call went, such as "Call Answered", "Call Rejected" or "Missed Call", instead of "Voice call" or "Video call".

## Fixes
- Fixed `callSettingsBuilder` being ignored by `CometChatIncomingCall` and `CometChatOngoingCall`.
- Fixed calls moving a conversation to the top of the list even when your conversation update settings say call activities should not.
- Fixed calls resetting a conversation's unread count.
- Fixed the call bubble's text for a busy call, which was swapped: the caller now sees "Busy Call", and the person called sees "Missed Call".
- Fixed `onError` not being called when joining a call failed, which left a blank call screen.
- Fixed call messages appearing below messages still waiting to send when offline support is on.

## Deprecations
- Deprecated the `callSettingsBuilder` property on `CometChatOngoingCall`. Use `callSettings` instead.

## Breaking Changes
- Raised the minimum peer dependencies to Calls SDK JavaScript `^5.1.1` (was `^5.0.3`) and Chat SDK JavaScript `^4.2.1` (was `^4.2.0`). With an older Calls SDK, placing a 1:1 call fails with `CALLS_SDK_UNAVAILABLE`, and there is no fallback to Chat SDK calling. **Upgrade both SDKs before upgrading the UI Kit.**
- Changed 1:1 calls to ring through the Calls SDK. Apps still on legacy ringing (older UI Kit versions, or mobile apps not on Calls SDK 5.1 with Push Notifications SDK 2.0) keep ringing after a caller on this version cancels. Move custom calling code built on the Chat SDK calling flow to the Calls SDK ringing flow.
- Changed `CometChatIncomingCall` so that, for a call on the ringing flow, `onAccept` receives a call whose session is already prepared. Join it with `CometChatOngoingCall`, `useOngoingCall` or `getActiveSession().join()` instead of calling `CometChat.acceptCall`. A call from an app still on legacy ringing is still accepted with `CometChat.acceptCall`.
- Changed a custom `onDecline` on `CometChatIncomingCall` so that, for a call on the ringing flow, the UI Kit only stops ringing. The caller sees the call as unanswered.

# v7.4.1

## New
- The sample app's settings have two new layout options for apps built with the UI Kit Builder: `layout.layoutDirection` (`'auto'`, `'ltr'` or `'rtl'`, default `'auto'`) and `layout.language` (`'en-us'`, `'ar'` or `'system'`, default `'en-us'`). Both are optional, so settings saved without them load as before.

## Enhancements
- The sample app's chats header menu shows the Kit direction and Language switches only when the app provides them. The sample app itself still shows both. An app that sets its direction and language from its own settings, such as one exported from the UI Kit Builder, no longer shows two switches that do nothing.

## Fixes
- Fixed the sample app's home screen throwing while rendering in apps not built with Vite (native ESM, esbuild, Turbopack). It now reads `import.meta.env?.MODE`.

# v7.4.0

## New
- Right-to-left (RTL) layout support. Set it for the whole kit with `UIKitSettingsBuilder.setLayoutDirection('rtl')` or `<CometChatProvider layoutDirection="rtl">`, or per component with the `layoutDirection` prop. The default, `'auto'`, follows the page's `dir`. `CometChatLocalize.getDirection(language)` tells an app which `dir` to give `<html>` for a language.
- Arabic translation (`ar`). Regional variants such as `ar-SA` use it too.
- New public API: `CometChatUIKit.setLayoutDirection()` (call it after `init()`, which sets the direction from its settings every time) and `CometChatUIKit.getLayoutDirection()`, `UIKitSettings.getLayoutDirection()`, `CometChatLocalize.getDirection()`, `CometChatMediaRecorder.Strip` (with `CometChatMediaRecorderStripProps`), and a `dir` prop on `CometChatActionBubble`.
- The sample app has a Language picker and a Kit direction switch in the chats header menu.
- RTL support grows the kit: its gzipped entry budget moves from 724 kB to 764 kB (measured 755 kB for the ESM entry). Most of it is the Arabic translation (about 11 kB gzipped), bundled with the other languages for every app as they are, and the bidi and direction code every component uses.

## Enhancements
- In an RTL layout, the kit's stylesheets mirror (they use logical properties), directional icons mirror, and menus, popovers and pickers stay on screen near both edges. Audio and video players stay left to right.
- Message text, mentions, names, file names and numbers keep their order in mixed Arabic and English text. The composer, text fields and lists take the direction of the text typed in them.
- The kit's own labels read in the UI language's direction, so English punctuation stays in place in an RTL layout.
- Screen readers hear a message's type by its translated name ("Image", "Poll") instead of the SDK type.
- "Just now" and the AM/PM in the message header's last-seen time are translated.
- The message header's and the typing indicator's "typing", and "{name} and {count} others are typing", are translated (`typing_indicator_typing`, `typing_indicator_others`); English reads exactly as before.
- Counts use the language's plural forms: group member counts, the last-seen "minutes ago" and "hours ago", and thread reply counts. Arabic has its six forms ("عضو واحد", "عضوان", "٥ أعضاء", "١١ عضوًا"; "منذ دقيقتين").
- Audio and video durations, the recording timer and file sizes use the UI language's digits, and file sizes its unit ("١:٠٥", "٢٫٥٠ ميغابايت" in Arabic), as iOS shows them. The audio player's "Loading..." is translated.
- A last-message preview with no letters ("123 + 456 = 579") reads left to right, as its message does, in the conversation list, saved messages and search results; it no longer shows reversed in a right-to-left list.
- Right-to-left detection covers every language written in a right-to-left script (Hebrew, Persian, Urdu, Pashto, Sindhi, Sorani, Uyghur, Yiddish, Dhivehi, and tags such as `pa-Arab`).

## Fixes
- Fixed the missed and incoming call icons in the call logs, which were swapped.
- Fixed a context menu's submenu opening outside its container, where a neighbouring panel could cover it.
- Fixed custom date patterns with `D`, `M`, `h` or `m` showing `NaN` in locales that write Arabic-Indic digits (`ar-EG`, `fa`).

## Migration notes
Nothing changes for an app that doesn't set a direction and whose page has no `dir="rtl"`, except as listed here.
- **Arabic messages read right to left in any app.** Text bubbles have `dir="auto"`, so a message that starts with Arabic is laid out right to left even in a left-to-right app. Audio and video players have `dir="ltr"`.
- **Names are wrapped in `<bdi>`** in the typing indicator and in file, poll, call and search items, so they keep their own order. Selectors by class still match; a selector such as `span.cometchat-typing-indicator__name` or `> span`, or a test that compares `textContent`, may need updating.
- **`getMessageSubtitle()` and other localized text with names can contain the invisible isolate characters U+2068 and U+2069** around names, when a name or the text is right to left or the kit is set to RTL. Remove them before comparing strings: `text.replace(/[\u2068\u2069]/g, '')`.
- **The kit's labels take the UI language's direction.** The kit's root gets `data-cometchat-language-direction`, and about 85 label classes use `direction: var(--cometchat-language-direction)`. A page with `dir="rtl"` whose kit language is English shows its labels left to right. An app that gives the kit right-to-left strings under an English language code should set the kit's language to the right one, or set `--cometchat-language-direction: rtl` on `.cometchat`.
- **Overrides in an RTL layout:** write logical properties (`margin-inline-start`, `inset-inline-end`, `text-align: start`). Physical ones (`margin-left`, `right`, `text-align: left`) still apply in LTR exactly as before, but don't mirror in RTL.
- **Names and short texts in an RTL layout stay on the layout's start side.** Names in lists, the message header, search and file bubbles, the composer's reply and edit previews, toasts and placeholders take their own text's direction (so a long English name is cut at its end) and are kept to the start side, but only in a right-to-left layout, with zero specificity. In a left-to-right layout they are as before, and an app's `text-align` on a list or container still reaches them. In an RTL layout, to align one differently, set `text-align` on its class (for example `.cometchat-conversations__item-title { text-align: center; }`); a `text-align` on an outer container doesn't reach it there.
- **New CSS:** the `.cometchat-icon--mirror` class (flips a directional icon in RTL), and the variables `--cometchat-language-direction` and `--cometchat-layout-start`. No class or variable was removed or renamed.
- **Counts read new translation keys:** `group_member_count_*`, `last_seen_minutes_ago_*`, `last_seen_hours_ago_*`, `thread_reply_count_*` and `thread_view_reply_count_*`, one per plural form (`_one`, `_other`, and more where a language needs them), each with `{{count}}`. An app that overrode `message_header_member(s)`, `message_header_minute(s)_ago`, `message_header_hour(s)_ago`, `thread_reply`/`thread_replies` or `thread_view_reply`/`thread_view_replies` for these counts should override the new keys. Until it does, an override of an old word still applies to its count when the new keys aren't overridden, and a language added with `addTranslation` that has only the old words keeps them.
- **File sizes and the audio player's loading text read new translation keys:** `file_size_b`, `file_size_kb`, `file_size_mb` and `file_size_gb` (each with `{size}`), and `audio_bubble_loading`. English reads exactly as before; languages other than Arabic keep the English units.
- **Submenus with `useParentContainer`** now flip to stay inside the container's left and right edges in LTR too, not only inside the window. Vertically they are kept inside the window, as before.
- **Other changes an LTR app can see:**
  - A message bubble's screen-reader name uses the translated type: "Bob, Text message", "Bob, Image", "Bob, Poll" (was "Bob, text message"). Tests that select bubbles by accessible name may need updating.
  - The full-screen image and video viewer shows its date in the kit's language and timezone, with a short month name and no seconds (was the browser's locale and timezone).
  - The incoming call's Accept and Decline buttons are translated.
  - A popover above or below its trigger is kept horizontally inside the trigger's nearest stacking-context ancestor (an element with a `z-index`, `opacity`, `transform`, `isolation` and the like, such as a card or panel), as well as inside the window.
  - The composer's link popover is placed against the composer and kept on screen.
  - The voice recorder's controls, recording view and preview sit inside a new `.cometchat-media-recorder__strip` element (`dir="ltr"`, so they stay left to right like the players), not directly in `.cometchat-media-recorder--inline`. A child selector such as `.cometchat-media-recorder--inline > .cometchat-media-recorder__waveform` needs the strip in between.
  - A plain-text list-item subtitle that is too long ends with "…" (it is a block now). A custom subtitle element that holds only text is cut the same way, with zero specificity, so the app's own styles still win.
  - Each composer line takes the direction of its own text in any layout, so a line that starts with Arabic or Hebrew runs right to left in an LTR app too. What is sent is unchanged.
  - The message header's last-seen date is in a `<bdi>` (was a `<span>`). A selector such as `.cometchat-message-header__subtitle--last-active > span:last-child` needs `bdi`.
  - `CometChatLocalize.getDateLocaleLanguage()` returns `'ar-u-nu-arab'` when the language is `'ar'` (regional tags such as `'ar-EG'` are returned as they are), so the kit's Arabic dates and counts use Arabic-Indic digits. An app that compares it with `'ar'` should compare its first two letters.
  - A regional language with no strings of its own reads its base language before the fallback language (`pt-BR` reads `pt`), and Traditional Chinese (`zh-HK`, `zh-MO`, `zh-Hant`) reads `zh-tw`. Before, both went straight to the fallback language.

# v7.3.0

## New
- Offline support (off by default). Turn it on with `UIKitSettingsBuilder.setOfflineConfig()` (needs Chat SDK JavaScript 4.3.1 or later; the peer dependency stays `^4.2.0`, and with an older SDK — 4.3.0 included — offline stays off). With it on, the lists show what was saved on the device first and then the server's copy; messages sent offline wait with "Not sent yet" and go out on reconnect, with Retry and Delete on any message not sent; media saved on the device plays offline; and on reconnect the lists catch up from the SDK instead of reloading. A list with nothing to show offline says so: "Connect to load chats / users / groups / members / messages / reactions / notifications" (an icon and one line, no Retry; your own `errorView` replaces it) and calls `onError` once, and a keyword search says "Connect to search" with "Search needs an internet connection." (your own `emptyView` replaces it, no `onError`); each loads again by itself on reconnect. A failed load for any other reason shows the error view and calls `onError`. Lists that already show rows keep them: offline is silent, and a real error calls `onError` only for a load you or your app started. In the message list and threads, an edge that stopped at "Connect to load more" loads its page by itself on reconnect. Nobody shows online while the connection is down, in lists, headers or screen-reader labels.
- `hideOfflineNotices` prop on `CometChatMessageList` and `CometChatConversations`, to hide the offline notices.
- `ui:message/send-state-changed` and `ui:offline/cache-reset` UI events (never emitted with offline off). If you `switch` over every `CometChatEvent` type, add a `default` case.
- New `OFFLINE_*` members of the exported `CometChatMessageListAction` union (`OFFLINE_UPSERT`, `OFFLINE_SERVER_PAGE`, `OFFLINE_PAGE_ERROR`, `OFFLINE_REMOVE`, `OFFLINE_TOUCH`, `OFFLINE_REPLACE_ALL`, `OFFLINE_SET_JUMP_TO_LATEST`, `OFFLINE_AROUND_START`, `OFFLINE_CONNECTED`). Code that switches over every action with an exhaustive `never` check needs a `default` case.
- CSS variables for the offline states (retry link, failed icon and tint, "Connect to load more" footer, notices, unavailable media), each falling back to today's look.
- With offline on, the Promise of `CometChatUIKit.sendTextMessage`, `sendMediaMessage` and `sendCustomMessage` now rejects once, with `ERROR_OFFLINE_MESSAGE_DISCARDED`, when the message is removed — the session ends (logout or user switch), a cache reset loses the unsent message, your user deletes the unsent row, or the outbox discards it — instead of staying pending. The rejection's `message` is a sentence and the message it is about is on the error as `sentMessage`. The kit shows no error for it; add a `.catch` if you await these calls. With offline off nothing changes.
- Shipping offline support grows the kit: its gzipped entry budget moves from 674 kB to 724 kB (about 7%) and the offline hub now starts with `CometChatUIKit.init()` whatever the offline state — its SDK listeners are inert while offline is off, and none are registered below Chat SDK 4.3.1 — so apps that leave offline off carry the code and that registration too.

## Enhancements
- `role` prop on `CometChatListItem` (`option` by default, or `group`).
- `data-cc` and `data-cc-*` attributes on message rows, conversation rows, notices, the list footer, the composer input and the empty and error views, for test automation. DOM snapshot tests may change.

## Fixes
- Fixed a message list that is empty when the connection returns staying blank; it now loads again.
- Fixed messages missed during an outage never loading when the newest message had not been acknowledged yet.
- Fixed duplicate conversation rows after paging past a conversation that received a message.
- Fixed a message you just sent showing twice in the message list when a fetch brought the server's copy back while the row that was still waiting for its acknowledgement was on screen. The two are now one row, matched on the message's client id. This happens on a slow or flaky connection with offline off as well.
- Fixed a message list left mounted across a user switch loading the new user's chat with themselves. It now stays cleared until your app points it at a chat for the user who signed in.
- Fixed a `messagesRequestBuilder` passed to `CometChatMessageList` or `CometChatSavedMessages` being modified.
- Fixed saved message rows being announced by screen readers as selectable options.
- Fixed voice notes showing "Failed to load audio" with offline on and media caching `AUTO` (the default), for the sender and the receiver, after a reload and offline. The player now starts fresh when the cached copy replaces the file's URL, and a load cancelled by that swap no longer marks it as failed.

# v7.2.6

## New
- None

## Enhancements
- Enhanced End to End and Unit test cases to improve test reliability and coverage, particularly for message threads.

## Fixes
- None

# v7.2.5

## New
- None

## Enhancements
- None

## Fixes
- Fixed voice notes recorded on the web not playing on iOS and showing 0:00 on mobile; they're now sent as WAV with their length in `audioDuration` metadata.
- Fixed replies sent as voice notes losing their quote and showing "Edited" after the Voice Transcription extension processed them.
- Fixed polls created as replies not quoting the message and leaving the reply preview open.
