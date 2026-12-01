import React from 'react';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { CometChatMediaRecorderContext } from '../CometChatMediaRecorder.context';
import { CometChatMediaRecorderStrip } from '../CometChatMediaRecorderStrip';
import type { CometChatMediaRecorderContextValue } from '../CometChatMediaRecorder.types';

const withState = (state: string) => (
  <CometChatMediaRecorderContext.Provider
    value={{ state } as unknown as CometChatMediaRecorderContextValue}
  >
    <CometChatMediaRecorderStrip>
      <span>controls</span>
    </CometChatMediaRecorderStrip>
  </CometChatMediaRecorderContext.Provider>
);

describe('CometChatMediaRecorderStrip (RTL plan RE4.1)', () => {
  it('groups the strip and keeps it left to right in every layout direction', () => {
    const { container } = render(<div dir="rtl">{withState('recording')}</div>);
    const strip = container.querySelector('.cometchat-media-recorder__strip');
    expect(strip).toHaveAttribute('dir', 'ltr');
    expect(strip).toHaveTextContent('controls');
  });

  it('renders nothing in the error state', () => {
    const { container } = render(withState('error'));
    expect(container.querySelector('.cometchat-media-recorder__strip')).toBeNull();
  });
});
