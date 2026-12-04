/**
 * The settings every call joins with, resolved the same way wherever the call starts.
 */

/** What a call screen starts with when the app's settings don't say. */
const kitDefaults: Record<string, unknown> = {
  sessionType: 'VIDEO',
  startAudioMuted: false,
  startVideoPaused: false,
  hideControlPanel: false,
  hideLeaveSessionButton: false,
  hideToggleAudioButton: false,
  hideToggleVideoButton: false,
};

/**
 * The app's settings (a component's, else the provider's) laid over the kit's defaults, so an app
 * sets only what it changes. When the call's type is known it sets `sessionType`, over the app's:
 * one set of settings serves voice and video calls alike. `isPeerCall`, when given, makes a hang-up
 * end the call for both people.
 */
export function callSessionSettings(
  appSettings: unknown,
  { type, isPeerCall }: { type?: 'audio' | 'video'; isPeerCall?: boolean } = {}
): Record<string, unknown> {
  const custom =
    appSettings && typeof appSettings === 'object' ? (appSettings as Record<string, unknown>) : {};
  return {
    ...kitDefaults,
    ...custom,
    ...(type && { sessionType: type === 'audio' ? 'VOICE' : 'VIDEO' }),
    ...(isPeerCall !== undefined && { isPeerCall }),
  };
}
