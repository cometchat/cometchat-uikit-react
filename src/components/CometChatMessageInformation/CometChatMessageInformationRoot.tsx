import React, { useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import type { CometChatMessageInformationRootProps } from './CometChatMessageInformation.types';
import {
  CometChatMessageInformationContext,
  CometChatMessageInformationViewsContext,
} from './CometChatMessageInformation.context';
import { useCometChatMessageInformation } from './useCometChatMessageInformation';
import { CometChatMessageInformationHeader } from './CometChatMessageInformationHeader';
import { CometChatMessageInformationMessagePreview } from './CometChatMessageInformationMessagePreview';
import { CometChatMessageInformationReceiptList } from './CometChatMessageInformationReceiptList';
import { useCometChatFrameContext } from '../../context/CometChatFrameContext';
import { useLocale } from '../../context/locale/LocaleContext';
import {
  CometChatLayoutDirectionScope,
  useCometChatLayoutDirection,
} from '../../context/LayoutDirectionContext';
import './CometChatMessageInformation.css';

const DEFAULT_DATE_FORMAT = {
  today: 'DD MMM, hh:mm A',
  yesterday: 'DD MMM, hh:mm A',
  otherDays: 'DD MMM, hh:mm A',
};

/**
 * CometChatMessageInformation.Root — context provider and root container.
 *
 * Initializes the message information hook, provides context to sub-components.
 * When no children are provided, renders the default layout (Header + MessagePreview + ReceiptList).
 * Implements focus trap and Escape-to-close for accessibility.
 */
export const CometChatMessageInformationRoot: React.FC<CometChatMessageInformationRootProps> = ({
  message,
  onClose,
  onError,
  messageInfoDateTimeFormat,
  messageSentAtDateTimeFormat,
  textFormatters,
  showScrollbar = false,
  hideReceipts,
  children,
  className,
  layoutDirection,
}) => {
  const dir = useCometChatLayoutDirection(layoutDirection);
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const IframeContext = useCometChatFrameContext();
  const views = useContext(CometChatMessageInformationViewsContext);
  const { calendarObject } = useLocale();

  const getCurrentDocument = useCallback(() => {
    return IframeContext.iframeDocument ?? document;
  }, [IframeContext.iframeDocument]);

  const {
    fetchState,
    userReceipts,
    oneOnOneReadAt,
    oneOnOneDeliveredAt,
    error,
    isGroupMessage,
    retry,
  } = useCometChatMessageInformation({
    message,
    onError,
  });

  const handleClose = useCallback(() => {
    onClose?.();
  }, [onClose]);

  // --- Focus management ---
  useEffect(() => {
    // Store the element that had focus before the panel opened
    previousFocusRef.current = getCurrentDocument().activeElement as HTMLElement;

    // Focus the panel container, not the close button — traps focus for
    // accessibility without painting a focus ring on the close button on open.
    panelRef.current?.focus();

    return () => {
      // Return focus to the trigger element on unmount
      previousFocusRef.current?.focus();
    };
  }, [getCurrentDocument]);

  // --- Keyboard handler (Escape to close, focus trap) ---
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        handleClose();
        return;
      }

      // Focus trap: Tab/Shift+Tab cycles within the panel
      if (event.key === 'Tab' && panelRef.current) {
        const focusableElements = panelRef.current.querySelectorAll<HTMLElement>(
          'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
        );
        if (focusableElements.length === 0) return;

        const firstElement = focusableElements[0];
        const lastElement = focusableElements[focusableElements.length - 1];

        if (event.shiftKey) {
          if (getCurrentDocument().activeElement === firstElement) {
            event.preventDefault();
            lastElement?.focus();
          }
        } else {
          if (getCurrentDocument().activeElement === lastElement) {
            event.preventDefault();
            firstElement?.focus();
          }
        }
      }
    },
    [handleClose, getCurrentDocument]
  );

  const contextValue = useMemo(
    () => ({
      message,
      fetchState,
      userReceipts,
      oneOnOneReadAt,
      oneOnOneDeliveredAt,
      error,
      isGroupMessage,
      // As in v6: the default, then the app's calendar format, then the prop.
      messageInfoDateTimeFormat: {
        ...DEFAULT_DATE_FORMAT,
        ...calendarObject,
        ...messageInfoDateTimeFormat,
      },
      messageSentAtDateTimeFormat,
      textFormatters: textFormatters ?? [],
      showScrollbar,
      ...(hideReceipts !== undefined && { hideReceipts }),
      onClose: handleClose,
      retry,
    }),
    [
      message,
      fetchState,
      userReceipts,
      oneOnOneReadAt,
      oneOnOneDeliveredAt,
      error,
      isGroupMessage,
      calendarObject,
      messageInfoDateTimeFormat,
      messageSentAtDateTimeFormat,
      textFormatters,
      showScrollbar,
      hideReceipts,
      handleClose,
      retry,
    ]
  );

  const rootClass = ['cometchat-message-information', className ?? ''].filter(Boolean).join(' ');

  return (
    <CometChatMessageInformationContext.Provider value={contextValue}>
      <div
        ref={panelRef}
        className={rootClass}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cometchat-message-info-title"
        onKeyDown={handleKeyDown}
        dir={dir}
      >
        <CometChatLayoutDirectionScope direction={dir}>
          {children ?? (
            <>
              {views.headerView !== undefined ? (
                views.headerView
              ) : (
                <CometChatMessageInformationHeader />
              )}
              <CometChatMessageInformationMessagePreview />
              {views.receiptListView !== undefined ? (
                views.receiptListView
              ) : (
                <CometChatMessageInformationReceiptList />
              )}
            </>
          )}
        </CometChatLayoutDirectionScope>
      </div>
    </CometChatMessageInformationContext.Provider>
  );
};
