import React from 'react';
import type { CometChatMediaRecorderStripProps } from './CometChatMediaRecorder.types';
import { useCometChatMediaRecorderContext } from './CometChatMediaRecorder.context';
import './CometChatMediaRecorder.css';

/**
 * CometChatMediaRecorderStrip — groups the recording strip (delete, record/play, waveform,
 * timer) so it reads left to right in every layout direction, like the audio players, while the
 * recorder itself and anything next to the strip (a send button) follow the layout (design:
 * Media Recorder in RTL; RTL plan RE4.1).
 *
 * Renders nothing in the error state, when the controls and views it holds render nothing.
 *
 * Usage:
 * ```tsx
 * <CometChatMediaRecorder.Root>
 *   <CometChatMediaRecorder.ErrorView />
 *   <CometChatMediaRecorder.Strip>
 *     <CometChatMediaRecorder.Controls />
 *     <CometChatMediaRecorder.RecordingView>
 *       <CometChatMediaRecorder.Timer />
 *     </CometChatMediaRecorder.RecordingView>
 *     <CometChatMediaRecorder.PreviewView>
 *       <CometChatMediaRecorder.Timer />
 *     </CometChatMediaRecorder.PreviewView>
 *   </CometChatMediaRecorder.Strip>
 * </CometChatMediaRecorder.Root>
 * ```
 */
export const CometChatMediaRecorderStrip: React.FC<CometChatMediaRecorderStripProps> = ({
  children,
  className,
}) => {
  const { state } = useCometChatMediaRecorderContext();
  if (state === 'error') return null;
  const cls = ['cometchat-media-recorder__strip', className].filter(Boolean).join(' ');
  return (
    <div className={cls} dir="ltr">
      {children}
    </div>
  );
};

CometChatMediaRecorderStrip.displayName = 'CometChatMediaRecorderStrip';
