import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  CometChatAudioBubbleProps,
  CometChatAudioBubbleAttachment,
} from './CometChatAudioBubble.types';
import { extractAudioAttachments, extractAudioCaption } from './CometChatAudioBubble.utils';
import { CometChatTextBubble } from '../CometChatTextBubble/CometChatTextBubble';
import { WaveSurfer } from './wavesurfer';
import { downloadWithProgress } from '../../utils/downloadWithProgress';
import { getBubbleAlignment } from '../../utils/getBubbleAlignment';
import { useLoggedInUser } from '../../hooks/useLoggedInUser';
import { useLocale } from '../../hooks/useLocale';
import { localizeDigits } from '../../resources/CometChatLocalize/dateFormat.utils';
import {
  startExclusivePlayback,
  stopExclusivePlayback,
  type AudioPlaybackHandle,
} from '../../utils/audioPlaybackController';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatAudioBubble.css';
import { useCachedMedia } from '../../utils/offline/media';
import { OfflineMediaUnavailable } from '../../utils/offline/OfflineMediaUnavailable';

// --- Helpers ---

function formatTime(seconds: number): string {
  if (!seconds || seconds < 0 || !isFinite(seconds)) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${String(m)}:${String(s).padStart(2, '0')}`;
}

// --- Audio Item sub-component ---

interface AudioItemProps {
  attachment: CometChatAudioBubbleAttachment;
  variant: 'incoming' | 'outgoing';
}

const AudioItem: React.FC<AudioItemProps> = ({ attachment, variant }) => {
  const { getLocalizedString, dateLocaleLanguage } = useLocale();
  const waveformRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isDownloading, setIsDownloading] = useState(false);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const abortRef = useRef<AbortController | null>(null);
  const isPlayingRef = useRef(false);

  // Stable handle for the global single-audio policy: pausing from elsewhere
  // must also reflect the paused state in this item's own UI.
  const playbackHandleRef = useRef<AudioPlaybackHandle>({
    pause: () => {
      wsRef.current?.pause();
      setIsPlaying(false);
      isPlayingRef.current = false;
    },
  });

  const isOutgoing = variant === 'outgoing';

  // Initialize WaveSurfer
  useEffect(() => {
    if (typeof window === 'undefined' || !waveformRef.current || !attachment.url) return;

    setIsLoading(true);
    setHasError(false);

    /*
     * Read the theme off the waveform element, not <html>. Theme variables are set on
     * `.cometchat[data-theme]`, and <html> only carries the light defaults — so reading there
     * ignored both a custom brand colour and dark mode. Custom properties inherit, so this element
     * sees whatever its nearest themed ancestor set. Its own window keeps it correct in an iframe.
     */
    const el = waveformRef.current;
    const styles = (el.ownerDocument.defaultView ?? window).getComputedStyle(el);
    const progressColor = isOutgoing
      ? styles.getPropertyValue('--cometchat-static-white').trim() || '#fff'
      : styles.getPropertyValue('--cometchat-primary-color').trim() || '#6852d6';
    const waveColor = isOutgoing
      ? styles.getPropertyValue('--cometchat-neutral-color-500').trim() || '#999'
      : styles.getPropertyValue('--cometchat-extended-primary-color-300').trim() || '#b8aee8';
    const barRadiusStr = styles.getPropertyValue('--cometchat-radius-max').trim();
    const barRadius = parseInt(barRadiusStr.replace('px', ''), 10) || 1000;

    const ws = WaveSurfer.create({
      container: waveformRef.current,
      // The element's own realm: inside an iframe (the no-code widget) it is not an instance of the
      // host page's HTMLElement, and the renderer rejects it with "Container not found".
      iframeDocument: el.ownerDocument,
      iframeWindow: el.ownerDocument.defaultView ?? window,
      height: 16,
      normalize: false,
      waveColor,
      progressColor,
      cursorWidth: 0,
      barWidth: 2,
      barGap: 3,
      barRadius,
      barHeight: 1.2,
      minPxPerSec: 26,
      fillParent: true,
      mediaControls: false,
      interact: true,
      dragToSeek: true,
      hideScrollbar: true,
      audioRate: 1,
      autoScroll: true,
      autoCenter: true,
      sampleRate: 17000,
      // width: 140,
    });

    wsRef.current = ws;

    ws.on('ready', (dur: number) => {
      setIsLoading(false);
      setDuration(dur);
    });

    ws.on('audioprocess', (time: number) => {
      setCurrentTime(time);
    });

    ws.on('timeupdate', (time: number) => {
      setCurrentTime(time);
    });

    ws.on('finish', () => {
      ws.stop();
      ws.seekTo(0);
      setIsPlaying(false);
      isPlayingRef.current = false;
      stopExclusivePlayback(playbackHandleRef.current);
    });

    ws.on('error', () => {
      setIsLoading(false);
      setHasError(true);
    });

    // Destroying this player (a rebuild, or the cached copy replacing the URL) makes its pending
    // load() reject with an AbortError. That failure belongs to a player no longer shown, so it
    // must not mark the one on screen as failed. (The 'error' event needs no guard: unAll()
    // removes it before destroy().)
    let replaced = false;
    ws.load(attachment.url).catch(() => {
      if (replaced) return;
      setIsLoading(false);
      setHasError(true);
    });

    return () => {
      replaced = true;
      // eslint-disable-next-line react-hooks/exhaustive-deps
      stopExclusivePlayback(playbackHandleRef.current);
      ws.unAll();
      try {
        ws.destroy();
      } catch {
        /* ignore */
      }
      wsRef.current = null;
    };
  }, [attachment.url, isOutgoing]);

  // Play/pause
  const handlePlayPause = useCallback(() => {
    const ws = wsRef.current;
    if (!ws || isLoading || hasError) return;

    if (isPlaying) {
      ws.pause();
      setIsPlaying(false);
      isPlayingRef.current = false;
      stopExclusivePlayback(playbackHandleRef.current);
    } else {
      // Becoming the sole active player pauses whatever else was playing.
      startExclusivePlayback(playbackHandleRef.current);
      ws.play()
        .then(() => {
          setIsPlaying(true);
          isPlayingRef.current = true;
        })
        .catch(() => {
          stopExclusivePlayback(playbackHandleRef.current);
        });
    }
  }, [isPlaying, isLoading, hasError]);

  // Download
  const handleDownload = useCallback(async () => {
    if (!attachment.url || isDownloading) return;
    setIsDownloading(true);
    setDownloadProgress(0);
    abortRef.current = new AbortController();

    try {
      await downloadWithProgress(
        attachment.url,
        attachment.name,
        p => {
          setDownloadProgress(p);
        },
        abortRef.current.signal
      );
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        console.error('[CometChatAudioBubble] Download failed:', err);
      }
    } finally {
      setIsDownloading(false);
      setDownloadProgress(0);
      abortRef.current = null;
    }
  }, [attachment.url, attachment.name, isDownloading]);

  const handleCancelDownload = useCallback(() => {
    abortRef.current?.abort();
    setIsDownloading(false);
    setDownloadProgress(0);
  }, []);

  // The player row stays left-to-right in every layout direction (RTL plan, RE4.1).
  return (
    <div
      dir="ltr"
      className={[
        'cometchat-audio-bubble__audio-item',
        isLoading ? 'cometchat-audio-bubble__audio-item--loading' : '',
        hasError ? 'cometchat-audio-bubble__audio-item--error' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {/* Play/Pause */}
      <div className={'cometchat-audio-bubble__leading-view'}>
        <button
          type="button"
          className={
            isPlaying
              ? 'cometchat-audio-bubble__pause-button'
              : 'cometchat-audio-bubble__play-button'
          }
          onClick={handlePlayPause}
          disabled={isLoading || hasError}
          aria-label={
            isPlaying
              ? getLocalizedString('accessibility_pause_audio')
              : getLocalizedString('accessibility_play_audio')
          }
        />
      </div>

      {/* Waveform + Time */}
      <div className={'cometchat-audio-bubble__body'}>
        {hasError ? (
          <div className={'cometchat-audio-bubble__error-message'} role="alert">
            Failed to load audio
          </div>
        ) : (
          <>
            <div
              ref={waveformRef}
              className={[
                'cometchat-audio-bubble__waveform',
                isLoading ? 'cometchat-audio-bubble__waveform--loading' : '',
              ]
                .filter(Boolean)
                .join(' ')}
            />
            <div className={'cometchat-audio-bubble__time'} aria-hidden="true">
              {/* In the UI language's digits ("١:٠٥" in Arabic); the player stays left to right. */}
              {isLoading
                ? getLocalizedString('audio_bubble_loading')
                : localizeDigits(`${formatTime(currentTime)} / ${formatTime(duration)}`, dateLocaleLanguage)}
            </div>
          </>
        )}
      </div>

      {/* Download */}
      <div className={'cometchat-audio-bubble__tail-view'}>
        {isDownloading ? (
          <div className={'cometchat-audio-bubble__download-progress'}>
            <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
              <circle className={'cometchat-audio-bubble__progress-bg'} cx="12" cy="12" r="10" />
              <circle
                className={'cometchat-audio-bubble__progress-fg'}
                cx="12"
                cy="12"
                r="10"
                style={{ strokeDasharray: `${String(downloadProgress * 0.628)} 62.8` }}
              />
            </svg>
            <button
              type="button"
              className={'cometchat-audio-bubble__cancel-button'}
              onClick={handleCancelDownload}
              aria-label={getLocalizedString('audio_bubble_cancel_download')}
            />
          </div>
        ) : (
          <button
            type="button"
            className={'cometchat-audio-bubble__download-button'}
            onClick={() => {
              void handleDownload();
            }}
            disabled={isLoading || hasError}
            aria-label={getLocalizedString('audio_bubble_download')}
          />
        )}
      </div>
    </div>
  );
};

// --- Main component ---

/**
 * CometChatAudioBubble — renders an audio message with WaveSurfer waveform,
 * play/pause, time display, download with progress, and caption support.
 *
 * Takes the SDK message and extracts the audio attachment and caption from it;
 * alignment and localization come from hooks, so it can be used directly (no plugin).
 */
export const CometChatAudioBubble: React.FC<CometChatAudioBubbleProps> = ({
  message,
  alignment,
  textFormatters = [],
  className,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const loggedInUser = useLoggedInUser();

  const variant: 'incoming' | 'outgoing' =
    (alignment ?? getBubbleAlignment(message, loggedInUser)) === 'right' ? 'outgoing' : 'incoming';
  const isSentByMe = variant === 'outgoing';

  // Offline support: the SDK's cached copy when it has one; with offline off,
  // exactly the extracted attachments.
  const media = useCachedMedia(useMemo(() => extractAudioAttachments(message), [message]));
  const attachments = media.attachments;
  const caption = useMemo(() => extractAudioCaption(message), [message]);

  // Singular bubble: render only the first attachment.
  const attachment = attachments[0];

  const rootClasses = [
    'cometchat-audio-bubble',
    variant === 'incoming' ? 'cometchat-audio-bubble--receiver' : 'cometchat-audio-bubble--sender',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <CometChatLayoutDirectionScope direction={dir}>
      <div dir={dir} className={rootClasses}>
        {/* Offline support: "Available when online" while offline with no cached copy. */}
        {media.unavailable && <OfflineMediaUnavailable onDownload={media.download} />}
        <div className={'cometchat-audio-bubble__container'}>
          {/* Keyed by its source: when the cached copy replaces the URL, the player starts fresh,
              even if the remote load already failed (offline, it fails before the cache answers). */}
          {attachment && <AudioItem key={attachment.url} attachment={attachment} variant={variant} />}
        </div>

        {/* Caption */}
        {caption && (
          <div className={'cometchat-audio-bubble__caption'}>
            <CometChatTextBubble
              text={caption}
              message={message}
              textFormatters={textFormatters}
              isSentByMe={isSentByMe}
            />
          </div>
        )}
      </div>
    </CometChatLayoutDirectionScope>
  );
};

CometChatAudioBubble.displayName = 'CometChatAudioBubble';
