// callStore: the call placed from this tab, shared by every call button.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { CometChat } from '@cometchat/chat-sdk-javascript';
import {
  callStore,
  callStoreReducer,
  isCallInProgress,
  noPlacedCall,
  placedCallHandlers,
} from '../callStore';

const sdk = vi.hoisted(() => ({
  clearActiveCall: vi.fn(),
}));

vi.mock('@cometchat/chat-sdk-javascript', () => ({
  CometChat: {
    clearActiveCall: sdk.clearActiveCall,
  },
}));

function call(sessionId: string, senderUid = 'me'): CometChat.Call {
  return {
    getSessionId: () => sessionId,
    getSender: () => ({ getUid: () => senderUid }),
  } as unknown as CometChat.Call;
}

const placeCall = (sessionId = 's1') => {
  callStore.dispatch({
    type: 'OUTGOING_CALL_PLACED',
    call: call(sessionId),
    owner: 'button-1',
    screens: 'host',
    screenOptions: {},
  });
};

beforeEach(() => {
  vi.clearAllMocks();
  callStore.dispatch({ type: 'CALL_RESET' });
});

describe('callStoreReducer', () => {
  it('places a 1-1 call on the outgoing screen, for the button that placed it', () => {
    const outgoing = call('s1');
    const onCallEnded = vi.fn();
    const state = callStoreReducer(noPlacedCall, {
      type: 'OUTGOING_CALL_PLACED',
      call: outgoing,
      owner: 'button-1',
      screens: 'host',
      screenOptions: { onCallEnded },
    });
    expect(state).toEqual({
      ...noPlacedCall,
      activeCall: outgoing,
      showOutgoingCallScreen: true,
      owner: 'button-1',
      screens: 'host',
      screenOptions: { onCallEnded },
    });
    expect(isCallInProgress(state)).toBe(true);
  });

  it("starts a group call straight on the ongoing screen, in the group's session", () => {
    const state = callStoreReducer(noPlacedCall, {
      type: 'GROUP_CALL_STARTED',
      sessionId: 'g1',
      isGroupAudioCall: true,
      owner: 'button-1',
      screens: 'owner',
      screenOptions: {},
    });
    expect(state).toEqual({
      ...noPlacedCall,
      showOngoingCall: true,
      callSessionId: 'g1',
      isDirectCalling: true,
      isGroupAudioCall: true,
      owner: 'button-1',
    });
  });

  it('moves an answered call to the ongoing screen once', () => {
    const ringing = callStoreReducer(noPlacedCall, {
      type: 'OUTGOING_CALL_PLACED',
      call: call('s1'),
      owner: 'button-1',
      screens: 'host',
      screenOptions: {},
    });
    const answered = callStoreReducer(ringing, { type: 'OUTGOING_CALL_ACCEPTED', sessionId: 's1' });
    expect(answered).toMatchObject({
      showOutgoingCallScreen: false,
      showOngoingCall: true,
      callSessionId: 's1',
      isDirectCalling: false,
      owner: 'button-1',
    });
    expect(callStoreReducer(answered, { type: 'OUTGOING_CALL_ACCEPTED', sessionId: 's1' })).toBe(answered);
  });

  it('resets to no call, and leaves no call as it is', () => {
    const ringing = callStoreReducer(noPlacedCall, {
      type: 'OUTGOING_CALL_PLACED',
      call: call('s1'),
      owner: 'button-1',
      screens: 'host',
      screenOptions: {},
    });
    expect(callStoreReducer(ringing, { type: 'CALL_RESET' })).toBe(noPlacedCall);
    expect(callStoreReducer(noPlacedCall, { type: 'CALL_RESET' })).toBe(noPlacedCall);
    expect(isCallInProgress(noPlacedCall)).toBe(false);
  });

  it('holds a ringing call while its request is out, with no screen but the buttons disabled', () => {
    const state = callStoreReducer(noPlacedCall, {
      type: 'RINGING_CALL_PLACING',
      owner: 'button-1',
      screens: 'host',
      screenOptions: {},
    });
    expect(state).toEqual({ ...noPlacedCall, owner: 'button-1', screens: 'host', flow: 'ringing' });
    expect(isCallInProgress(state)).toBe(true);
  });

  it('keeps the ringing flow and its prepared session with a placed call', () => {
    const session = { join: vi.fn(), leave: vi.fn(), addEventListener: vi.fn() };
    const state = callStoreReducer(noPlacedCall, {
      type: 'OUTGOING_CALL_PLACED',
      call: call('s1'),
      owner: 'button-1',
      screens: 'host',
      screenOptions: {},
      flow: 'ringing',
      session,
    });
    expect(state).toMatchObject({ flow: 'ringing', session, showOutgoingCallScreen: true });
    expect(callStoreReducer(state, { type: 'OUTGOING_CALL_ACCEPTED', sessionId: 's1' })).toMatchObject({
      flow: 'ringing',
      session,
      showOngoingCall: true,
    });
  });

  it("notes the callee's device ringing for the outgoing call only, and clears it with the call", () => {
    const placed = callStoreReducer(noPlacedCall, {
      type: 'OUTGOING_CALL_PLACED',
      call: call('s1'),
      owner: 'button-1',
      screens: 'host',
      screenOptions: {},
      flow: 'ringing',
    });
    expect(placed.calleeRinging).toBe(false);
    expect(callStoreReducer(placed, { type: 'OUTGOING_CALL_RINGING', sessionId: 's2' })).toBe(placed);

    const ringing = callStoreReducer(placed, { type: 'OUTGOING_CALL_RINGING', sessionId: 's1' });
    expect(ringing.calleeRinging).toBe(true);
    expect(callStoreReducer(ringing, { type: 'OUTGOING_CALL_RINGING', sessionId: 's1' })).toBe(ringing);

    const answered = callStoreReducer(ringing, { type: 'OUTGOING_CALL_ACCEPTED', sessionId: 's1' });
    expect(callStoreReducer(answered, { type: 'OUTGOING_CALL_RINGING', sessionId: 's1' })).toBe(answered);
    expect(callStoreReducer(ringing, { type: 'CALL_RESET' }).calleeRinging).toBe(false);
  });

  it('ignores an action it does not know', () => {
    const unknown = { type: 'SOMETHING_ELSE' } as unknown as Parameters<typeof callStoreReducer>[1];
    expect(callStoreReducer(noPlacedCall, unknown)).toBe(noPlacedCall);
  });
});

describe('callStore', () => {
  it('tells subscribers about changes, and only about changes', () => {
    const notify = vi.fn();
    const unsubscribe = callStore.subscribe(notify);

    placeCall();
    expect(notify).toHaveBeenCalledTimes(1);
    expect(callStore.getState().owner).toBe('button-1');

    callStore.dispatch({ type: 'OUTGOING_CALL_ACCEPTED', sessionId: 's1' });
    callStore.dispatch({ type: 'OUTGOING_CALL_ACCEPTED', sessionId: 's1' });
    expect(notify).toHaveBeenCalledTimes(2);

    unsubscribe();
    callStore.dispatch({ type: 'CALL_RESET' });
    expect(notify).toHaveBeenCalledTimes(2);
  });
});

describe('placedCallHandlers', () => {
  it("moves the placed call to the ongoing screen when it's answered", () => {
    placeCall('s1');
    placedCallHandlers('me').onOutgoingCallAccepted(call('s1', 'bob'));
    expect(callStore.getState().showOngoingCall).toBe(true);
  });

  it("ignores the callee's own acceptance, and acceptances of other calls", () => {
    placeCall('s1');
    const handlers = placedCallHandlers('me');
    handlers.onOutgoingCallAccepted(call('s1', 'me'));
    handlers.onOutgoingCallAccepted(call('s2', 'bob'));
    expect(callStore.getState().showOutgoingCallScreen).toBe(true);
  });

  it('ignores an acceptance with no call placed', () => {
    placedCallHandlers(undefined).onOutgoingCallAccepted(call('s1', 'bob'));
    expect(isCallInProgress(callStore.getState())).toBe(false);
  });

  it("closes the call only on its own rejection, and leaves the Chat SDK's call state alone", () => {
    callStore.dispatch({
      type: 'OUTGOING_CALL_PLACED',
      call: call('s1'),
      owner: 'button-1',
      screens: 'host',
      screenOptions: {},
      flow: 'ringing',
    });
    const handlers = placedCallHandlers('me');

    handlers.onOutgoingCallRejected(call('someone-else'));
    handlers.onOutgoingCallRejected();
    expect(isCallInProgress(callStore.getState())).toBe(true);

    handlers.onOutgoingCallRejected(call('s1'));
    expect(isCallInProgress(callStore.getState())).toBe(false);
    expect(sdk.clearActiveCall).not.toHaveBeenCalled();
  });
});
