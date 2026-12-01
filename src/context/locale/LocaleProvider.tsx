/**
 * LocaleProvider — initializes CometChatLocalize and provides getLocalizedString() via context.
 *
 * Part of the CometChatProvider tree:
 *   CometChatProvider > ... > LocaleProvider > CometChatEventsProvider > {children}
 */
'use client';

import React, { useEffect, useState, useMemo } from 'react';
import { LocaleContext } from './LocaleContext';
import { useOverlayContainer } from '../OverlayContainerContext';
import { CometChatLocalize } from '../../resources/CometChatLocalize/CometChatLocalize';
import type {
  TranslationContextValue,
  TranslateFunction,
} from '../../resources/CometChatLocalize/localize.types';

export interface LocaleProviderProps {
  locale?: string;
  localizeInstance?: CometChatLocalize;
  children: React.ReactNode;
}

/** @internal The attribute the kit's label styles read the UI language's direction from. */
export const LANGUAGE_DIRECTION_ATTRIBUTE = 'data-cometchat-language-direction';

/** Who holds the language direction on an element, and what the element had before them. */
interface LanguageDirectionClaims {
  original: string | null;
  claims: { direction: string }[];
}

const languageDirectionClaims = new WeakMap<Element, LanguageDirectionClaims>();

/**
 * @internal
 * Writes the UI language's direction on `element` for one provider, and returns the release.
 * Several providers can share an element (two kit embeds without a theme provider both fall back
 * to the page body): the latest claim's direction applies, releasing one leaves the others' in
 * place, and releasing the last restores what the element had before.
 */
export function claimLanguageDirection(element: Element, direction: string): () => void {
  let state = languageDirectionClaims.get(element);
  if (!state) {
    state = { original: element.getAttribute(LANGUAGE_DIRECTION_ATTRIBUTE), claims: [] };
    languageDirectionClaims.set(element, state);
  }
  const claim = { direction };
  state.claims.push(claim);
  element.setAttribute(LANGUAGE_DIRECTION_ATTRIBUTE, direction);
  return () => {
    const current = languageDirectionClaims.get(element);
    if (!current) return;
    const index = current.claims.indexOf(claim);
    if (index === -1) return;
    current.claims.splice(index, 1);
    const top = current.claims[current.claims.length - 1];
    if (top) {
      element.setAttribute(LANGUAGE_DIRECTION_ATTRIBUTE, top.direction);
      return;
    }
    languageDirectionClaims.delete(element);
    if (current.original === null) element.removeAttribute(LANGUAGE_DIRECTION_ATTRIBUTE);
    else element.setAttribute(LANGUAGE_DIRECTION_ATTRIBUTE, current.original);
  };
}

export function LocaleProvider({ locale, localizeInstance, children }: LocaleProviderProps) {
  // Determine the initial language:
  // 1. Use explicit `locale` prop if provided
  // 2. Otherwise, delegate to the localize instance's getDefaultLanguage() which respects disableAutoDetection
  const language =
    locale ??
    localizeInstance?.getDefaultLanguage() ??
    new CometChatLocalize().getDefaultLanguage();

  const localize: CometChatLocalize = useMemo(() => {
    // If a custom instance is provided, use it.
    if (localizeInstance) {
      CometChatLocalize.setSharedInstance(localizeInstance);
      return localizeInstance;
    }
    // If CometChatUIKit.init() already created a shared instance, reuse it
    // (avoids overwriting the instance that init() configured).
    const existingShared = CometChatLocalize.getSharedInstance();
    if (existingShared) {
      // Update language if needed
      if (existingShared.currentLanguage !== language) {
        existingShared.setCurrentLanguage(language);
      }
      return existingShared;
    }
    // No existing instance — create a new one
    const instance = new CometChatLocalize({ language });
    CometChatLocalize.setSharedInstance(instance);
    return instance;
  }, [localizeInstance, language]);

  const [translators, setTranslators] = useState<TranslationContextValue>(() => {
    const translator = localize.getTranslators();
    return {
      getLocalizedString: translator.t,
      tDateTimeParser: translator.tDateTimeParser,
      language: localize.currentLanguage,
      timezone: localize.getTimezone(),
      calendarObject: localize.getCalendarObject(),
      dateLocaleLanguage: localize.getDateLocaleLanguage(),
    };
  });

  useEffect(() => {
    localize.registerSetLanguageCallback((t: TranslateFunction) => {
      setTranslators(prev => ({
        ...prev,
        getLocalizedString: t,
        // Counts pick their plural form from it ("عضوان" for two members in Arabic).
        language: localize.currentLanguage,
        dateLocaleLanguage: localize.getDateLocaleLanguage(),
      }));
    });

    const translator = localize.getTranslators();
    setTranslators({
      getLocalizedString: translator.t,
      tDateTimeParser: translator.tDateTimeParser,
      language: localize.currentLanguage,
      timezone: localize.getTimezone(),
      calendarObject: localize.getCalendarObject(),
      dateLocaleLanguage: localize.getDateLocaleLanguage(),
    });
  }, [localize]);

  // The UI language's direction, on the kit's root (or the page body without one, where
  // portalled dialogs land too). The kit's own labels are written in that direction, so English
  // labels keep their punctuation in order in a right-to-left layout, and Arabic ones in a
  // left-to-right layout (styles/index.css).
  const container = useOverlayContainer();
  // The shown language's direction: 'he' with no Hebrew strings shows English, left to right.
  const languageDirection = CometChatLocalize.getDirection(localize.getDisplayedLanguage());
  useEffect(() => {
    if (!container) return;
    return claimLanguageDirection(container, languageDirection);
  }, [container, languageDirection]);

  return <LocaleContext.Provider value={translators}>{children}</LocaleContext.Provider>;
}
