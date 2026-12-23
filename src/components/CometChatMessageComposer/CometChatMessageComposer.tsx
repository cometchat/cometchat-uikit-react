import React, {
  JSX,
  LegacyRef,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import {
  useCometChatErrorHandler,
  useRefSync,
} from "../../CometChatCustomHooks";
import { ChatConfigurator } from "../../utils/ChatConfigurator";
import { CometChat } from "@cometchat/chat-sdk-javascript";
import {CometChatUserMemberWrapper} from "../CometChatUserMemberWrapper/CometChatUserMemberWrapper";
import { useCometChatMessageComposer } from "./useCometChatMessageComposer";
import MicIcon from "../../assets/mic.svg";
import MicIconFill from "../../assets/mic_fill.svg";
import PlusIcon from "../../assets/add_circle.svg";
import PlusIconFill from "../../assets/add_circle_fill.svg";
import SendIconFill from "../../assets/send_fill.svg";
import SmileysIcon from "../../assets/mood.svg";
import SmileysIconFill from "../../assets/mood_fill.svg";
import { flushSync } from "react-dom";
import { CometChatUIKitLoginListener } from "../../CometChatUIKit/CometChatUIKitLoginListener";
import { CometChatUIKitUtility } from "../../CometChatUIKit/CometChatUIKitUtility";
import { CometChatTextFormatter } from "../../formatters/CometChatFormatters/CometChatTextFormatter";
import { CometChatMentionsFormatter } from "../../formatters/CometChatFormatters/CometChatMentionsFormatter/CometChatMentionsFormatter";
import { CometChatActionsView, CometChatMessageComposerAction } from "../../modals";
import { CometChatUIKitConstants } from "../../constants/CometChatUIKitConstants";
import { EnterKeyBehavior, MentionsTargetElement, MessageStatus, Placement, PreviewMessageMode, UserMemberListType } from "../../Enums/Enums";
import {getLocalizedString} from "../../resources/CometChatLocalize/cometchat-localize";
import { CometChatButton } from "../BaseComponents/CometChatButton/CometChatButton";
import { CometChatPopover } from "../BaseComponents/CometChatPopover/CometChatPopover";
import { CometChatMediaRecorder, CometChatMediaRecorderHandle } from "../BaseComponents/CometChatMediaRecorder/CometChatMediaRecorder";
import { CometChatEditPreview } from "../BaseComponents/CometChatEditPreview/CometChatEditPreview";
import { CometChatActionSheet } from "../BaseComponents/CometChatActionSheet/CometChatActionSheet";
import { CometChatEmojiKeyboard } from "../BaseComponents/CometChatEmojiKeyboard/CometChatEmojiKeyboard";
import { ComposerId } from '../../utils/MessagesDataSource';
import { decodeHTML, getThemeVariable, isMobileDevice, isSafari, isSvgFile, processFileForAudio, sanitizeHtmlStringToFragment, sanitizeSvgFile } from '../../utils/util';
import { convertHeicFileToJpeg, isHeicFile } from '../../utils/heicSupport';
import { CometChatMessageEvents } from '../../events/CometChatMessageEvents';
import { CometChatUIEvents } from '../../events/CometChatUIEvents';
import { resolveDisplayName } from '../../utils/nameTransformer';
import { getMessageTextOverride } from '../../utils/messageTextTransformer';
import { CometChatSoundManager } from "../../resources/CometChatSoundManager/CometChatSoundManager";
import { useCometChatFrameContext } from "../../context/CometChatFrameContext";
import { CometChatMessagePreview } from "../BaseComponents/CometChatMessagePreview/CometChatMessagePreview";
import { CometChatClipboardImagePreview } from "../BaseComponents/CometChatClipboardImagePreview/CometChatClipboardImagePreview";

export type ContentToDisplay =
  | "attachments"
  | "emojiKeyboard"
  | "voiceRecording"
  | "ai"
  | "none";
type MediaMessageFileType =
  | typeof CometChatUIKitConstants.MessageTypes.image
  | typeof CometChatUIKitConstants.MessageTypes.video
  | typeof CometChatUIKitConstants.MessageTypes.audio
  | typeof CometChatUIKitConstants.MessageTypes.file;
export type ActionOnClickType = (() => void) | null;
const DEFAULT_TEXT_FORMATTERS: CometChatTextFormatter[] = [];

type ClipboardPreviewState = {
  file: File;
  objectUrl: string;
};

type PendingAttachmentState = {
  file: File;
  fileType: MediaMessageFileType;
  objectUrl?: string;
};

const UPLOADING_STATUS_TEXT = "Uploading...";

/**
 * Image formats that browsers can render reliably across supported clients.
 * Any non-HEIC image outside this allowlist is sent as a downloadable CometChat
 * file message instead of being passed to the inline image renderer.
 */
const PREVIEWABLE_IMAGE_EXTENSIONS = new Set([
  "jpg",
  "jpeg",
  "png",
  "gif",
  "webp",
  "bmp",
  "ico",
  "jfif",
  "pjpeg",
  "pjp",
  "avif",
  "apng",
  "svg",
]);

const PREVIEWABLE_IMAGE_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/bmp",
  "image/x-ms-bmp",
  "image/vnd.microsoft.icon",
  "image/x-icon",
  "image/avif",
  "image/apng",
  "image/svg+xml",
]);

const IMAGE_ATTACHMENT_ACCEPT = "image/*,.heic,.heif";

function isPreviewableImage(file: File): boolean {
  const normalizedName = file.name.trim().toLowerCase();
  const extensionSeparator = normalizedName.lastIndexOf(".");
  const extension =
    extensionSeparator > 0 && extensionSeparator < normalizedName.length - 1
      ? normalizedName.slice(extensionSeparator + 1)
      : "";
  const mimeType = file.type.trim().toLowerCase();

  if (extension && !PREVIEWABLE_IMAGE_EXTENSIONS.has(extension)) {
    return false;
  }

  return (
    PREVIEWABLE_IMAGE_MIME_TYPES.has(mimeType) ||
    (!mimeType && PREVIEWABLE_IMAGE_EXTENSIONS.has(extension))
  );
}

interface MessageComposerProps {
  /**
   * The initial text pre-filled in the message input when the component mounts.
   * @defaultValue ""
   */
  initialComposerText?: string;

  /**
   * The initial message to reply to when the component mounts.
   * This allows setting the composer in reply mode on mount.
   */
  initialMessageToReply?: CometChat.BaseMessage | null;

  /**
   * Disables the typing indicator for the current message composer.
   * @defaultValue `false`
   */
  disableTypingEvents?: boolean;

  /**
   * Disables the mentions functionality in the message composer.
   * @defaultValue `false`
   */
  disableMentions?: boolean;

  /**
   * Hides the image attachment option in the message composer.
   * @defaultValue `false`
   */
  hideImageAttachmentOption?: boolean;

  /**
   * Hides the video attachment option in the message composer.
   * @defaultValue `false`
   */
  hideVideoAttachmentOption?: boolean;

  /**
   * Hides the audio attachment option in the message composer.
   * @defaultValue `false`
   */
  hideAudioAttachmentOption?: boolean;

  /**
   * Hides the file attachment option in the message composer.
   * @defaultValue `false`
   */
  hideFileAttachmentOption?: boolean;

  /**
   * Hides the polls option in the message composer.
   * @defaultValue `false`
   */
  hidePollsOption?: boolean;

  /**
   * Hides the collaborative document option in the message composer.
   * @defaultValue `false`
   */
  hideCollaborativeDocumentOption?: boolean;

  /**
   * Hides the collaborative whiteboard option in the message composer.
   * @defaultValue `false`
   */
  hideCollaborativeWhiteboardOption?: boolean;

  /**
   * Hides the attachment button in the message composer.
   * @defaultValue `false`
   */
  hideAttachmentButton?: boolean;

  /**
   * Hides the voice recording button in the message composer.
   * @defaultValue `false`
   */
  hideVoiceRecordingButton?: boolean;

  /**
   * Hides the emoji keyboard button in the message composer.
   * @defaultValue `false`
   */
  hideEmojiKeyboardButton?: boolean;

  /**
   * Hides the stickers button in the message composer.
   * @defaultValue `false`
   */
  hideStickersButton?: boolean;

  /**
   * Hides the send button in the message composer.
   * @defaultValue `false`
   */
  hideSendButton?: boolean;

  /**
   * Enables clipboard image paste detection for the message composer.
   * When enabled, pasting an image from the clipboard shows a preview
   * with options to send or discard it.
   * @defaultValue `false`
   */
  enableClipboardImagePaste?: boolean;

  /**
   * The user to send messages to. This prop specifies the recipient of the message.
   */
  user?: CometChat.User;

  /**
   * The group to send messages to.
   * @remarks This prop is used if the `user` prop is not provided.
   */
  group?: CometChat.Group;

  /**
   * The ID of the parent message. This is used for threading or replying to a specific message.
   */
  parentMessageId?: number;

  /**
   * Options for default attachments, including various attachment types available in the composer.
   */
  attachmentOptions?: CometChatMessageComposerAction[];

  /**
   * Array of text formatters to apply to the message text for customization and styling.
   */
  textFormatters?: Array<CometChatTextFormatter>;

  /**
   * Determines the behavior of the Enter key in the composer (e.g., send message or add a new line).
   * @default EnterKeyBehavior.SendMessage
   */
  enterKeyBehavior?: EnterKeyBehavior;

  /**
   * Disables sound for incoming messages.
   *
   * @defaultValue `false`
   */
  disableSoundForMessage?: boolean;

  /**
   * Custom audio sound for incoming messages.
   */
  customSoundForMessage?: string;

  /**
   * Callback function triggered when the message input text changes.
   *
   * @param text - The current text value of the message input.
   * @returns void
   */
  onTextChange?: (text: string) => void;

  /**
   * Callback function triggered when the message composer encounters an error.
   *
   * @param error - An instance of `CometChat.CometChatException` representing the error.
   * @returns void
   */
  onError?: ((error: CometChat.CometChatException) => void) | null;

  /**
   * Callback function triggered when the send button is clicked.
   *
   * @param message - The message that was sent.
   * @param previewMessageMode - Optionally, specify if the message is in preview mode.
   */
  onSendButtonClick?: (
    message: CometChat.BaseMessage,
    previewMessageMode?: PreviewMessageMode
  ) => void;

  /**
   * Callback function triggered after the send button flow completes.
   *
   * @returns void
   */
  onSendButtonClickExtended?: (
    message: CometChat.BaseMessage,
    previewMessageMode?: PreviewMessageMode
  ) => void | Promise<void>;

  /**
   * A custom view for the send button to customize its appearance or behavior.
   */
  sendButtonView?: JSX.Element;

  /**
   * A custom view for an auxiliary button, which can be used alongside the send button.
   */
  auxiliaryButtonView?: JSX.Element;

  /**
   * A custom view rendered before the attachment button in the composer toolbar.
   */
  secondaryButtonView?: JSX.Element;

  /**
   * A custom header section displayed at the top of the message composer, often used for media previews or additional information.
   */
  headerView?: JSX.Element;

  /**
  * Controls the visibility of the scrollbar in the list.
  * @defaultValue `false`
  */
  showScrollbar?: boolean;
  /**
 * The placeholder text to display in the message input field when it is empty.
 * @defaultValue ""
 */
  placeholderText?: string;

  /** Controls whether the group-wide @all mention is available. */
  disableMentionAll?: boolean;

  /** Label used for the group-wide mention. */
  mentionAllLabel?: string;
}

/**
 * Represents the state of the message composer.
 * @type {State}
 */
type State = {
  /** The current text entered in the message input field. */
  text: string;

  /** Additional text to be added to the message input field, often from mentions or formatting. */
  addToMsgInputText: string;
  /** A reference to the text message that is currently being edited, or null if none. */

  textMessageToEdit: CometChat.TextMessage | null;

  /** A reference to the message that the user is currently replying to, or null if no reply is active. */

  messageToReply: CometChat.BaseMessage | null;
  /** The content that is currently being displayed in the composer (e.g., text, polls, media). */

  contentToDisplay: ContentToDisplay;
  /** The currently logged-in user, or null if no user is logged in. */

  loggedInUser: CometChat.User | null;
  /** A flag indicating whether the poll UI is visible. */

  showPoll: boolean;
  /** A flag indicating whether a warning about the mention count should be shown. */
  showMentionsCountWarning: boolean;
   /** A flag indicating whether a warning about the file validation should be shown. */
   showValidationError: boolean;
};
/**
 * Represents the possible actions that can be dispatched to update the state.
 * @type {Action}
 */
export type Action =
  /** Action to update the text in the message input field. */

   { type: "setText"; text: State["text"] }
  /** Action to update the additional text to be added to the message input field (e.g., mentions). */

  | {
    type: "setAddToMsgInputText";
    addToMsgInputText: State["addToMsgInputText"];
  }
  /** Action to set the message that is being edited. */

  | {
    type: "setTextMessageToEdit";
    textMessageToEdit: State["textMessageToEdit"];
  }

  /** Action to set the message that is being replied. */

  | {
    type: "setMessageToReply";
    messageToReply: State["messageToReply"];
  }
  /** Action to change the content being displayed in the composer (e.g., text, polls). */

  | { type: "setContentToDisplay"; contentToDisplay: ContentToDisplay }
  /** Action to update the logged-in user in the state. */

  | { type: "setLoggedInUser"; loggedInUser: CometChat.User }
  /** Action to show or hide the poll UI. */

  | { type: "setShowPoll"; showPoll: boolean }
  /** Action to show or hide the mentions count warning. */

  | { type: "setShowMentionsCountWarning"; showMentionsCountWarning: boolean }
    /** Action to show or hide the validation error */

  | { type: "setShowValidationError"; showValidationError: boolean };


const USER_GROUP_NOT_PROVIDED_ERROR_STR =
  "No user or group object provided. Should at least provide one.";
const END_TYPING_AFTER_START_IN_MS = 500;
/**
 * Reducer function to handle state changes for various actions in the message composer.
 * @param {State} state - The current state of the message composer.
 * @param {Action} action - The action to be processed.
 * @returns {State} The updated state based on the dispatched action.
 */
function stateReducer(state: State, action: Action) {
  let newState = state;
  const { type } = action;
  switch (type) {
    case "setText":
      newState = { ...state, text: action.text };
      break;
    case "setAddToMsgInputText":
      newState = { ...state, addToMsgInputText: action.addToMsgInputText };
      break;
    case "setTextMessageToEdit":
      newState = { ...state, textMessageToEdit: action.textMessageToEdit };
      break;
    case "setMessageToReply":
      newState = { ...state, messageToReply: action.messageToReply };
    break;
    case "setContentToDisplay":
      newState = { ...state, contentToDisplay: action.contentToDisplay };
      break;
    case "setLoggedInUser":
      newState = { ...state, loggedInUser: action.loggedInUser };
      break;
    case "setShowPoll":
      newState = { ...state, showPoll: action.showPoll };
      break;
    case "setShowMentionsCountWarning":
      newState = {
        ...state,
        showMentionsCountWarning: action.showMentionsCountWarning,
      };
      break;
      case "setShowValidationError":
        newState = {
          ...state,
          showValidationError: action.showValidationError,
        };
        break;
    default: {
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const x: never = type;
    }
  }
  return newState;
}

/**
 * Renders a message composer to send messages to a user or group of a CometChat App
 */
export function CometChatMessageComposer(props: MessageComposerProps) {
  /**
 * Props destructuring for message input and related UI functionalities.
 */
  const {
    user,
    group,
    initialComposerText: initialText = "",
    initialMessageToReply = null,
    onTextChange,
    onSendButtonClick,
    onSendButtonClickExtended,
    onError,
    sendButtonView,
    auxiliaryButtonView,
    secondaryButtonView,
    headerView = null,
    attachmentOptions,
    parentMessageId = null,
    disableTypingEvents = false,
    disableMentions = false,
    hideImageAttachmentOption = false,
    hideVideoAttachmentOption = false,
    hideAudioAttachmentOption = false,
    hideFileAttachmentOption = false,
    hidePollsOption = false,
    hideCollaborativeDocumentOption = false,
    hideCollaborativeWhiteboardOption = false,
    hideAttachmentButton = false,
      hideVoiceRecordingButton = false,
      hideEmojiKeyboardButton = false,
      hideStickersButton = false,
      hideSendButton = false,
      enableClipboardImagePaste = false,
      textFormatters = DEFAULT_TEXT_FORMATTERS,
    enterKeyBehavior = EnterKeyBehavior.SendMessage,
    disableSoundForMessage = false,
    customSoundForMessage,
    showScrollbar = false,
    placeholderText = getLocalizedString('message_composer_placeholder'),
    disableMentionAll = false,
    mentionAllLabel = "all"
  } = props;
  
  /**
   * Initialize state with the reducer, passing initial values for the text input and editor state.
   */
  const [state, dispatch] = useReducer(stateReducer, {
    text: initialText,
    addToMsgInputText: initialText,
    textMessageToEdit: null,
    messageToReply: initialMessageToReply,
    contentToDisplay: "none",
    loggedInUser: null,
    showPoll: false,
    showMentionsCountWarning: false,
    showValidationError:false
  });
  /**
 * Refs for handling various elements and their functionalities.
 */
  const textInputRef = useRef<HTMLDivElement | null>(null);
  const mediaFilePickerRef = useRef<HTMLInputElement | null>(null);
  const uniqueIdRef = useRef<string | null>("");
  const emojiPickerId = useId();
  const aiBtnRef = React.createRef<{
    openPopover: () => void;
    closePopover: () => void;
  }>();
  const attachmentsBtnRef = React.createRef<{
    openPopover: () => void;
    closePopover: () => void;
  }>();
  const emojiBtnRef = React.createRef<{
    openPopover: () => void;
    closePopover: () => void;
  }>();
  const mediaRecorderRef = React.useRef<CometChatMediaRecorderHandle>(null);
  /**
 * Processes a file by reading its binary content and creating a new File object.
 * SVG files are sanitized to remove potentially malicious content before processing.
 * @param {File} file - The file to be processed.
 * @returns {Promise<File>} A promise that resolves with the processed file.
 */
async function processFile(file: File): Promise<File> {
  try {
    let fileToProcess = file;
    if (isSvgFile(file)) {
      fileToProcess = await sanitizeSvgFile(file);
    }

    // Convert HEIC/HEIF → JPEG so the image is viewable on all browsers.
    // This mirrors how WhatsApp handles iPhone photos on the sender side.
    if (isHeicFile(fileToProcess)) {
      try {
        fileToProcess = await convertHeicFileToJpeg(fileToProcess);
      } catch (err) {
        console.warn("[processFile] HEIC→JPEG conversion failed, sending original:", err);
      }
    }
    
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (reader.result !== null) {
          resolve(new File([reader.result], fileToProcess.name, fileToProcess));
        }
      };
      reader.onerror = () => {
        reject(
          new Error(`Converting the file named "${fileToProcess.name}" to binary failed`)
        );
      };
      reader.readAsArrayBuffer(fileToProcess);
    });
  } catch (error) {
    errorHandler(error, "processFile");
    throw error;
  }
}
  /*
  * isPartOfCurrentChatForUIEvent: To check if the message belongs for this list and is not part of thread even for current list
    it only runs for UI event because it assumes logged in user is always sender
  * @param: message: CometChat.BaseMessage
*/
const isPartOfCurrentChatForUIEvent: (message: CometChat.BaseMessage) => boolean | undefined = useCallback(
  (message: CometChat.BaseMessage) => {
 try {
  const receiverId = message?.getReceiverId();
  const receiverType = message?.getReceiverType();
  if (parentMessageIdPropRef.current) {
    if (message.getParentMessageId() === parentMessageIdPropRef.current) {
      return true;
    }
  } else {
    if (message.getParentMessageId()) {
      return false
    }

    if (userPropRef.current) {
      if (receiverType === CometChatUIKitConstants.MessageReceiverType.user && receiverId === userPropRef.current.getUid()) {
        return true
      }
    } else if (groupPropRef.current) {
      if (receiverType === CometChatUIKitConstants.MessageReceiverType.group && receiverId === groupPropRef.current.getGuid()) {
        return true
      }
    }
    return false;
  }
 } catch (error) {
    errorHandler(error,"isPartOfCurrentChatForUIEvent")
 }
  },
  []
);

  /**
   * Sync props with refs for keeping track of previous values.
   */
  const actionIdToActionOnClick = useRef(new Map<string, ActionOnClickType>());
  const endTypingTimeoutId = useRef<number | null>(null);
  const createPollViewRef = useRef(null);
  const errorHandler = useCometChatErrorHandler(onError);
  const userPropRef = useRefSync(user);
  const groupPropRef = useRefSync(group);
  const parentMessageIdPropRef = useRefSync(parentMessageId);
  const messageToReplyRef = useRefSync<CometChat.BaseMessage | null>(state.messageToReply);
  const onSendButtonClickPropRef = useRefSync(onSendButtonClick);
  const onSendButtonClickExtendedPropRef = useRefSync(onSendButtonClickExtended);
  const [smartRepliesView, setSmartRepliesView] = React.useState<React.ReactNode | null>(null);
  const [textFormatterArray, setTextFormatters] = useState(textFormatters);
  const [mentionsSearchTerm, setMentionsSearchTerm] = useState("");
  const mentionsSearchTermTemp = React.useRef<string>("");
  const lastEmptySearchTerm = React.useRef("");
  const sel = React.useRef<Selection | undefined>(undefined);
  const range = React.useRef<Range | undefined>(undefined);
  const [showListForMentions, setShowListForMentions] = useState(false);
  const mentionsTextFormatterInstanceRef =
      useRef<CometChatMentionsFormatter>(
        ChatConfigurator.getDataSource().getMentionsTextFormatter({})
      );
  const mentionsDisabledForMediaRef = useRef(false);
  const [mentionsSearchCount, setMentionsSearchCount] = useState(0);
  const [clipboardPreview, setClipboardPreview] = useState<ClipboardPreviewState | null>(null);
  const [pendingAttachment, setPendingAttachment] = useState<PendingAttachmentState | null>(null);
  const [isSendingPendingAttachment, setIsSendingPendingAttachment] = useState(false);
  const [isSendingClipboardPreview, setIsSendingClipboardPreview] = useState(false);

  useEffect(() => {
    return () => {
      if (clipboardPreview?.objectUrl) {
        URL.revokeObjectURL(clipboardPreview.objectUrl);
      }
    };
  }, [clipboardPreview]);

  useEffect(() => {
    return () => {
      if (pendingAttachment?.objectUrl) {
        URL.revokeObjectURL(pendingAttachment.objectUrl);
      }
    };
  }, [pendingAttachment]);

  const [userMemberListType, setUserMemberListType] = useState<
    UserMemberListType | undefined
  >();
  const [usersRequestBuilder, setUsersRequestBuilder] = useState<
    CometChat.UsersRequestBuilder | undefined
  >(undefined);
  const [groupMembersRequestBuilder, setGroupMembersRequestBuilder] = useState<
    CometChat.GroupMembersRequestBuilder | undefined
  >(undefined);
  const userMemberWrapperRef = useRef<any>(null);
  const currentSelectionForRegex = useRef<Selection | null>(null);
  const currentSelectionForRegexRange = useRef<Range | null>(null);

  const mentionsFormatterInstanceId = "composer_" + Date.now();
  const disableSoundForMessagePropRef = useRefSync(disableSoundForMessage);
  const customSoundForMessagePropRef = useRefSync(customSoundForMessage);
  const IframeContext = useCometChatFrameContext();
  
  const getCurrentWindow = () => {
    return IframeContext?.iframeWindow || window;
  }

  const getCurrentDocument = () => {
    return IframeContext?.iframeDocument || document;
  }

    /**
   * Manages playing audio
   */
    const playAudioIfSoundNotDisabled = useCallback((): void => {
      const disableSoundForMessage = disableSoundForMessagePropRef.current;
      if (!disableSoundForMessage) {
        CometChatSoundManager.play(
          CometChatSoundManager.Sound.outgoingMessage!,
          customSoundForMessagePropRef.current
        );
      }
    }, [customSoundForMessagePropRef, disableSoundForMessagePropRef]);

  /**
   * Called when clicking a user from the mentions list.
   * Add the user to mentions text formatter instance and then call rerender to style the mention
   * within message input.
   *
   * @param {CometChat.User} user
   */

  const defaultMentionsItemClickHandler = (
    user: CometChat.User | CometChat.GroupMember | null
  ) => {
  try {
    if (user) {
      mentionsTextFormatterInstanceRef.current.setCometChatUserGroupMembers([user]);
      reRenderMentionsWithEntity(user);
    } else if (mentionAllLabel) {
      mentionsTextFormatterInstanceRef.current.setCometChatMentionedChannels([
        mentionAllLabel,
      ]);
      reRenderMentionsWithEntity(mentionAllLabel);
    } else {
      return;
    }
    setShowListForMentions(false);
    setMentionsSearchCount(1);
    setMentionsSearchTerm("");
  } catch (error) {
    errorHandler(error,"defaultMentionsItemClickHandler")
  }
  };
  /**
   * Callback to handle resetting mentions search term when there is no valid mention found.
   * Updates the last empty search term, hides the mentions list, and resets the search term state.
   */
  const defaultOnEmptyForMentions = useCallback(() => {
    lastEmptySearchTerm.current = mentionsSearchTermTemp.current;
    setShowListForMentions(false);
    setMentionsSearchTerm("");
    mentionsSearchTermTemp.current = "";
  }, [setShowListForMentions, setMentionsSearchTerm]);
  useEffect(()=>{
try {
  var activePopoverSub = CometChatUIEvents.ccActivePopover.subscribe((id:string)=>{
    if( state.contentToDisplay != id){
      dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
      aiBtnRef.current?.closePopover();
      attachmentsBtnRef.current?.closePopover();
      emojiBtnRef.current?.closePopover();
    }
  })
  return () => {
    activePopoverSub.unsubscribe();
  };
} catch (error) {
  errorHandler(error,"ccActivePopover")

}
  },[state.contentToDisplay])

  /**
 * Callback to search mentions based on the search term input by the user.
 * - If no valid search term is provided, resets the search term, hides the mentions list,
 *   and sets a default mentions search count.
 * - Otherwise, updates the search term, displays the mentions list, and increments the search count.
 * 
 * @param searchTerm The term to search for mentions, usually following an "@" symbol.
 */
  const searchMentions = useCallback(
    (searchTerm: any) => {
      try {
        if (mentionsDisabledForMediaRef.current) {
          setShowListForMentions(false);
          setMentionsSearchTerm("");
          mentionsSearchTermTemp.current = "";
          setMentionsSearchCount(1);
          return;
        }
        if (!searchTerm || !searchTerm.length) {
          setMentionsSearchTerm("");
          mentionsSearchTermTemp.current = "";
          setShowListForMentions(false);
          setMentionsSearchCount(1);
          return;
        }
        let currentSearchTerm = searchTerm.split("@")[1].toLowerCase()
          ? searchTerm.split("@")[1].toLowerCase()
          : undefined;
  
        if (
          (!currentSearchTerm ||
            !(
              lastEmptySearchTerm.current &&
              currentSearchTerm.startsWith(
                lastEmptySearchTerm.current.toLowerCase()
              )
            )) &&
          currentSearchTerm !== mentionsSearchTerm
        ) {
          setMentionsSearchTerm(currentSearchTerm);
          mentionsSearchTermTemp.current = currentSearchTerm;
          setShowListForMentions(true);
          lastEmptySearchTerm.current = "";
          setMentionsSearchCount(mentionsSearchCount + 1);
        }
      } catch (error) {
        errorHandler(error,"searchMentions")
      }
    },
    [setMentionsSearchTerm, setShowListForMentions, setMentionsSearchCount]
  );
  /**
   * Callback to re-render mentions and apply text formatting inside the message composer input field.
   * - It ensures the correct caret position and range for mentions, retrieves formatted text,
   *   and dispatches the input changes for further processing.
   */
  const reRenderMentionsWithEntity = useCallback((
    entity: CometChat.User | CometChat.GroupMember | string
  ) => {
   try {
    const contentEditable: any = getCurrentInput();
    if (textFormatterArray && textFormatterArray.length) {
      for (let i = 0; i < textFormatterArray.length; i++) {
        if (contentEditable) {
          textFormatterArray[i].setInputElementReference(contentEditable);
        }
      }
    }

    if (
      currentSelectionForRegex &&
      textFormatterArray &&
      textFormatterArray.length
    ) {
      if (textFormatterArray && textFormatterArray.length) {
        for (let i = 0; i < textFormatterArray.length; i++) {
          textFormatterArray[i].setCaretPositionAndRange(
            currentSelectionForRegex.current!,
            currentSelectionForRegexRange.current!
          );
          const formatter = textFormatterArray[i];
          if (formatter instanceof CometChatMentionsFormatter) {
            formatter.getFormattedTextForEntity(entity);
          }
        }
      }

      let textToDispatch = contentEditable?.innerHTML?.trim() == "<br>" ? undefined : decodeHTML(contentEditable?.innerHTML);
      if (contentEditable?.innerHTML?.trim() == "<br>") {
        contentEditable.innerHTML = "";
      }
      if (textToDispatch) {
        if (textFormatterArray && textFormatterArray.length) {
          for (let i = 0; i < textFormatterArray.length; i++) {
            textToDispatch =
              textFormatterArray[i].getOriginalText(textToDispatch);
          }
        }
      }
      onTextInputChange(undefined, textToDispatch)
    }
   } catch (error) {
    errorHandler(error,"reRenderMentions")
   }
  }, [textFormatterArray])

  /**
   * Creates receiver details object
   *
   * @throws `Error`
   * Thrown if `user` or 'group' both props are missing
   */
  const getReceiverDetails = useCallback((): {
    receiverId: string;
    receiverType: string;
    isBlocked?: boolean;
  } => {
    try {
      const user = userPropRef.current;
    const group = groupPropRef.current;
    if (user) {
      const isBlocked = user.getBlockedByMe() || user.getHasBlockedMe();
      return {
        receiverId: user?.getUid(),
        receiverType: CometChatUIKitConstants.MessageReceiverType.user,
        isBlocked: isBlocked
      };
    }
    if (group) {
      return {
        receiverId: group?.getGuid(),
        receiverType: CometChatUIKitConstants.MessageReceiverType.group,
      };
    }
    throw new Error(USER_GROUP_NOT_PROVIDED_ERROR_STR);
    } catch (error) {
      errorHandler(error,"getReceiverDetails")
      throw new Error(USER_GROUP_NOT_PROVIDED_ERROR_STR);


    }
  }, [groupPropRef, userPropRef]);

  /**
   * Creates a `CometChat.TypingIndicator` instance
   */
  const getTypingNotification = useCallback((): CometChat.TypingIndicator | undefined => {
  try {
    const { receiverId, receiverType, isBlocked } = getReceiverDetails();
    if (isBlocked) {
      return undefined;
    }
    return new CometChat.TypingIndicator(receiverId, receiverType);
  } catch (error) {
    errorHandler(error,"getTypingNotification")
  }
  }, [getReceiverDetails]);

  /**
   * Calls `startTyping` SDK function after creating a `CometChat.TypingIndicator` instance
   */
  const startTyping = useCallback((): void => {
    try {
      const typingNotification = getTypingNotification();
      if (!typingNotification) {
        return;
      }
      CometChat.startTyping(typingNotification);
    } catch (error) {
      errorHandler(error,"startTyping");
    }
  }, [getTypingNotification, errorHandler]);

  /**
   * Calls `endTyping` SDK function after creating a `CometChat.TypingIndicator` instance
   */
  const endTyping = useCallback((): void => {
    try {
      CometChat.endTyping(getTypingNotification());
      endTypingTimeoutId.current = null;
    } catch (error) {
      errorHandler(error,"endTyping");
    }
  }, [getTypingNotification, errorHandler]);

  /**
   * Handles emitting typing events
   */
  const handleTyping = useCallback((): void => {
   try {
    if (disableTypingEvents) {
      return;
    }
    if (endTypingTimeoutId.current !== null) {
      getCurrentWindow()?.clearTimeout(endTypingTimeoutId.current);
      endTypingTimeoutId.current = null;
    } else {
      startTyping();
    }
    endTypingTimeoutId.current = getCurrentWindow()?.setTimeout(
      () => endTyping(),
      END_TYPING_AFTER_START_IN_MS
    );
   } catch (error) {
    errorHandler(error,"handleTyping")
   }
  }, [startTyping, endTyping, disableTypingEvents]);

  /**
   * Creates a composerId object
   */
  function getComposerId(): ComposerId {
    try {
        const user = userPropRef.current;
        if (user) {
            return { user: user.getUid(), group: null, parentMessageId };
        }

        const group = groupPropRef.current;
        if (group) {
            return { user: null, group: group.getGuid(), parentMessageId };
        }

        return { user: null, group: null, parentMessageId };
    } catch (error) {
        errorHandler(error, "getComposerId");
        return { user: null, group: null, parentMessageId: null };
    }
}

  /**
   * Sets the `setAddToMsgInputText` state
   *
   * @remarks
   * Setting `addToMsgInputText` is a two-step process.
   * This is a workaround for an issue faced when setting the cometchat-message-input's text state
   */
  const mySetAddToMsgInputText = useCallback(
    function (text: string): void {
     try {
      dispatch({ type: "setAddToMsgInputText", addToMsgInputText: "" });
      setTimeout(() => {
        dispatch({ type: "setAddToMsgInputText", addToMsgInputText: text });
      }, 0);
     } catch (error) {
      errorHandler(error,"setAddToMsgInputText")
     }
    },
    [dispatch]
  );

  useEffect(() => {
    try {
      const hasMediaInComposer = Boolean(pendingAttachment || clipboardPreview);
      mentionsDisabledForMediaRef.current = hasMediaInComposer;
      if (!hasMediaInComposer) {
        return;
      }

      setShowListForMentions(false);
      setMentionsSearchTerm("");
      mentionsSearchTermTemp.current = "";
      setMentionsSearchCount(1);

      const contentEditable = getCurrentInput() as HTMLElement | null;
      if (!contentEditable) {
        return;
      }

      const mentionSpans = Array.from(
        contentEditable.querySelectorAll(".cometchat-mentions")
      );
      if (!mentionSpans.length) {
        return;
      }

      const activeDocument = getCurrentDocument() ?? document;
      mentionSpans.forEach((mentionSpan) => {
        const text = mentionSpan.textContent ?? "";
        const textNode = activeDocument.createTextNode(text);
        mentionSpan.replaceWith(textNode);
      });

      mentionsTextFormatterInstanceRef.current.resetCometChatUserGroupMembers();
      mentionsTextFormatterInstanceRef.current.reset();

      const flattenedText = contentEditable.textContent ?? "";
      if (!flattenedText.trim()) {
        emptyInputField();
      } else {
        contentEditable.textContent = flattenedText;
      }

      dispatch({ type: "setText", text: flattenedText });
      mySetAddToMsgInputText(flattenedText);
      if (onTextChange) {
        onTextChange(flattenedText);
      }
    } catch (error) {
      errorHandler(error, "mediaMentionsCleanup");
    }
  }, [
    clipboardPreview,
    dispatch,
    emptyInputField,
    errorHandler,
    getCurrentDocument,
    getCurrentInput,
    mySetAddToMsgInputText,
    onTextChange,
    pendingAttachment,
    setMentionsSearchCount,
    setMentionsSearchTerm,
    setShowListForMentions,
    mentionsTextFormatterInstanceRef,
  ]);

  /**
   * Handles SDK errors
   */
  const handleSDKError = useCallback(
    (
      error: unknown,
      message: CometChat.TextMessage | CometChat.MediaMessage,
      wasEditMethodCall: boolean
    ): void => {
      try {
        message.setMetadata({ error });
        if (wasEditMethodCall) {
          CometChatMessageEvents.ccMessageEdited.next({
            message,
            status: MessageStatus.error,
          });

        } else {
          CometChatMessageEvents.ccMessageSent.next({
            message: message,
            status: MessageStatus.error,
          });

        }
      } catch (error) {
        errorHandler(error, "handleSDKError")
      }
    },
    []
  );



  /**
   * Creates a `CometChat.TextMessage` instance
   */
  const getTextMessage = useCallback(
    (text:string) => {
        try {
            const { receiverId, receiverType } = getReceiverDetails();
            const textMessage = new CometChat.TextMessage(
                receiverId,
                text,
                receiverType
            );
            textMessage.setSentAt(CometChatUIKitUtility.getUnixTimestamp());
            textMessage.setMuid(CometChatUIKitUtility.ID());
            const parentMessageId = parentMessageIdPropRef.current;
            if (parentMessageId !== null) {
                textMessage.setParentMessageId(parentMessageId);
            }
            return textMessage;
        } catch (error) {
            errorHandler(error, "getTextMessage");
            throw error;
        }
    },
    [getReceiverDetails, parentMessageIdPropRef]
);

  /**
   * Calls `sendMessage` SDK function
   */
  const sendTextMessage = useCallback(
    async <T extends CometChat.TextMessage>(
      textMessage: T
    ): Promise<T | undefined> => {
      try {
        for (let i = 0; i < textFormatterArray.length; i++) {
          textMessage = textFormatterArray[i].formatMessageForSending(
            textMessage
          ) as T;
        }
        if (onTextChange) {
          onTextChange("")
        }
        const sentTextMessage = await CometChat.sendMessage(textMessage);
        mentionsTextFormatterInstanceRef.current.resetCometChatUserGroupMembers();
        mentionsTextFormatterInstanceRef.current.reset();
        return sentTextMessage as T;
      } catch (error) {
        errorHandler(error,"sendTextMessage")
        handleSDKError(error, textMessage, false);
      }
    },
    [handleSDKError]
  );

  /**
   * Handles sending text message
   */
  const handleTextMessageSend = useCallback(
    async (text: string): Promise<CometChat.BaseMessage | undefined> => {
      try {
        const textMessage = getTextMessage(text);
        let mentionedUsers =
          mentionsTextFormatterInstanceRef.current.getCometChatUserGroupMembers();
        if (mentionedUsers) {
          let userObj = [];
          for (let i = 0; i < mentionedUsers.length; i++) {
            const u = new CometChat.User({
              uid: mentionedUsers[i].getUid(),
              name: mentionedUsers[i].getName(),
              role: mentionedUsers[i].getRole(),
            });
            const meta = mentionedUsers[i].getMetadata();
            if (meta) {
              u.setMetadata(meta);
            }
            userObj.push(u);
          }
          if (messageToReplyRef.current){
            textMessage.setQuotedMessage(messageToReplyRef.current);
            textMessage.setQuotedMessageId(messageToReplyRef.current.getId());
          }
          dispatch({
            type: "setMessageToReply",
            messageToReply: null,
          });

          textMessage.setMentionedUsers(userObj);
          mentionedUsers = [];
        }
        CometChatMessageEvents.ccMessageSent.next({message: textMessage, status: MessageStatus.inprogress});


        const sentTextMessage = await sendTextMessage(textMessage);
        if (sentTextMessage) {
          CometChatMessageEvents.ccMessageSent.next({
            message: sentTextMessage,
            status: MessageStatus.success,
          });
          CometChatMessageEvents.ccReplyToMessage.next({message: sentTextMessage, status: MessageStatus.success})
          playAudioIfSoundNotDisabled();
        }
        return sentTextMessage;
      } catch (error) {
        errorHandler(error,"handleTextMessageSend");
      }
    },
    [getTextMessage, sendTextMessage, errorHandler,playAudioIfSoundNotDisabled]
  );

  /**
   * Creates a `CometChat.TextMessage` instance with the `id` of the instance set to `textMessageId`
   */
  const getEditedTextMessage = useCallback(
    (newText: string, textMessageId: number) => {
     try {
      const { receiverId, receiverType } = getReceiverDetails();
      const newTextMessage = new CometChat.TextMessage(
        receiverId,
        newText,
        receiverType
      );
      newTextMessage.setId(textMessageId);
      return newTextMessage;
     } catch (error) {
      errorHandler(error,"getEditedTextMessage");
      throw error;
     }
    },
    [getReceiverDetails]
  );

  /**
   * Calls `editMessage` SDK function
   */
  const sendEditedTextMessage = useCallback(
    async <T extends CometChat.TextMessage>(
      editedTextMessage: T
    ): Promise<T | undefined> => {
      try {
        for (let i = 0; i < textFormatterArray.length; i++) {
          editedTextMessage = textFormatterArray[i].formatMessageForSending(
            editedTextMessage
          ) as T;
        }
        const editedMessage = await CometChat.editMessage(editedTextMessage);
        mentionsTextFormatterInstanceRef.current.resetCometChatUserGroupMembers();
        return editedMessage as T;
      } catch (error) {
        errorHandler( error,"sendEditedTextMessage")
        handleSDKError(error, editedTextMessage, true);
      }
    },
    [handleSDKError]
  );

  /**
   * Handles sending edited messages
   */
  const handleEditTextMessageSend = useCallback(
    async (
      newText: string,
      textMessage: CometChat.TextMessage
    ): Promise<CometChat.BaseMessage | undefined> => {
      try {
        const editedMessageInstance = getEditedTextMessage(
          newText,
          textMessage.getId()
        );
        if (onSendButtonClickPropRef.current) {
          onSendButtonClickPropRef.current(
            editedMessageInstance,
            PreviewMessageMode.edit
          );
          mySetAddToMsgInputText("");
          return editedMessageInstance;
        } else {
          const editedMessage = await sendEditedTextMessage(
            editedMessageInstance
          );
          mySetAddToMsgInputText("");
          if (editedMessage) {
            CometChatMessageEvents.ccMessageEdited.next({
              message: editedMessage,
              status: MessageStatus.success,
            });
          }
          return editedMessage ?? editedMessageInstance;
        }
      } catch (error) {
        errorHandler(error,"handleEditTextMessageSend");
      }
    },
    [sendEditedTextMessage, getEditedTextMessage, errorHandler, onSendButtonClickPropRef, mySetAddToMsgInputText]
  );

  /**
   * Handles sending a new text message or an edited message
   *
   * @remarks
   * The function closes the emojiKeyboard if it is visible before sending or editing a message
   */
  const handleSendButtonClick = useCallback(
    async (textToDispatch: string): Promise<void> => {
      let callbackMessage: CometChat.BaseMessage | undefined;
      let callbackPreviewMode: PreviewMessageMode | undefined;
      try {
        let text = textToDispatch;
        if (textFormatterArray && textFormatterArray.length) {
          for (let i = 0; i < textFormatterArray.length; i++) {
            text = textFormatterArray[i].getOriginalText(textToDispatch);
          }
        }
        if (
          (text = text.trim()).length === 0 ||
          (state.textMessageToEdit !== null &&
            state.textMessageToEdit.getText() === text)
        ) {
          return;
        }
        if (state.contentToDisplay === "emojiKeyboard") {
          dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
        }
        if (state.contentToDisplay === "voiceRecording") {
          dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
        }
        dispatch({ type: "setText", text: "" });
        emptyInputField();
        let onSendButtonClick:
          | ((
              message: CometChat.BaseMessage,
              previewMessageMode?: PreviewMessageMode
            ) => void)
          | undefined;
        if (state.textMessageToEdit !== null) {
          dispatch({ type: "setTextMessageToEdit", textMessageToEdit: null });
          callbackPreviewMode = PreviewMessageMode.edit;
          callbackMessage = await handleEditTextMessageSend(
            text,
            state.textMessageToEdit
          );
        } else if ((onSendButtonClick = onSendButtonClickPropRef.current)) {
          const textMessage = getTextMessage(text);
          callbackPreviewMode = PreviewMessageMode.none;
          callbackMessage = textMessage;
          await Promise.all([
            onSendButtonClick(textMessage, PreviewMessageMode.none),
          ]);
        } else {
          callbackPreviewMode = PreviewMessageMode.none;
          callbackMessage = await handleTextMessageSend(text);
        }
      } catch (error) {
        errorHandler(error, "handleSendButtonClick");
      } finally {
        const onSendButtonClickExtended =
          onSendButtonClickExtendedPropRef.current;
        if (onSendButtonClickExtended && callbackMessage) {
          try {
            await onSendButtonClickExtended(
              callbackMessage,
              callbackPreviewMode
            );
          } catch (onSendButtonClickExtendedError) {
            console.error(
              "Error in onSendButtonClickExtended callback",
              onSendButtonClickExtendedError
            );
          }
        }
      }
    },
    [
      state.textMessageToEdit,
      state.contentToDisplay,
      dispatch,
      handleEditTextMessageSend,
      handleTextMessageSend,
      errorHandler,
      getTextMessage,
      onSendButtonClickPropRef,
      userPropRef,
      onSendButtonClickExtendedPropRef,
      textFormatterArray
    ]
  );

  /**
   * Creates a `CometChat.MediaMessage` instance
   */
  const getMediaMessage = useCallback(
    async (
      file: File,
      fileType: MediaMessageFileType,
      options?: { caption?: string }
    ): Promise<CometChat.MediaMessage> => {
      try {

      const processedFile = fileType == CometChatUIKitConstants.MessageTypes.audio ? await processFileForAudio(file) :  await processFile(file);
      processedFile.type.replace("webm","wav")
      const { receiverId, receiverType } = getReceiverDetails();
      const mediaMessage = new CometChat.MediaMessage(
        receiverId,
        processedFile,
        fileType,
        receiverType
      );
      mediaMessage.setSentAt(CometChatUIKitUtility.getUnixTimestamp());
      mediaMessage.setMuid(CometChatUIKitUtility.ID());
      const metadata: Record<string, unknown> = { file: processedFile };
      const caption = options?.caption?.trim();
      if (caption) {
        metadata.captionedMediaMessage = caption;
      }
      mediaMessage.setMetadata(metadata);
      const parentMessageId = parentMessageIdPropRef.current;
      if (parentMessageId !== null) {
        mediaMessage.setParentMessageId(parentMessageId);
      }
      if (messageToReplyRef.current){
        mediaMessage.setQuotedMessage(messageToReplyRef.current);
        mediaMessage.setQuotedMessageId(messageToReplyRef.current.getId());
      }
      dispatch({
        type: "setMessageToReply",
        messageToReply: null,
      });

      return mediaMessage;
      } catch (error) {
        errorHandler(error,"getMediaMessage");
        throw error;
      }
    },
    [getReceiverDetails, parentMessageIdPropRef]
  );

  /**
   * Calls `sendMediaMessage` SDK function
   */
  const sendMediaMessage = useCallback(
    async <T extends CometChat.MediaMessage>(
      mediaMessage: T
    ): Promise<T | undefined> => {
      try {
        const sentMediaMessage = await CometChat.sendMediaMessage(mediaMessage);
        CometChatMessageEvents.ccReplyToMessage.next({message: mediaMessage, status: MessageStatus.success})
        return sentMediaMessage as T;
      } catch (error) {
        handleSDKError(error, mediaMessage, false);
        errorHandler(error,"sendMediaMessage");

      }
    },
    [handleSDKError]
  );

  const sendMediaMessageInstance = useCallback(
    async (mediaMessage: CometChat.MediaMessage): Promise<void> => {
      CometChatMessageEvents.ccMessageSent.next({
        message: mediaMessage,
        status: MessageStatus.inprogress,
      });

      const sentMediaMessage = await sendMediaMessage(mediaMessage);
      if (sentMediaMessage) {
        CometChatMessageEvents.ccMessageSent.next({
          message: sentMediaMessage,
          status: MessageStatus.success,
        });
        playAudioIfSoundNotDisabled();
      }
    },
    [playAudioIfSoundNotDisabled, sendMediaMessage]
  );

  /**
   * Handles sending media message
   */
  const handleMediaMessageSend = useCallback(
    async (
      file: File,
      fileType: MediaMessageFileType,
      options?: { caption?: string }
    ): Promise<void> => {
      try {
        const mediaMessage = await getMediaMessage(file, fileType, options);
        await sendMediaMessageInstance(mediaMessage);
      } catch (error) {
        errorHandler(error,"handleMediaMessageSend");
      }
    },
    [getMediaMessage, sendMediaMessageInstance, errorHandler]
  );

  /**
   * Handles sending recorded voice message
   */
  const handleSendVoiceMessage = useCallback(
    async (blob: Blob): Promise<void> => {
      onVoiceRecordingBtnClick();
      try {
        const audioFile = new File(
          [blob],
          `${audioRecordingSimpleDateFormat()}.wav`,
          { type: blob.type }
        );
        handleMediaMessageSend(
          audioFile,
          CometChatUIKitConstants.MessageTypes.audio
        );
      } catch (error) {
        errorHandler(error,"handleSendVoiceMessage");
      }
    },
    [handleMediaMessageSend, errorHandler]
  );

  /**
   * @returns A string in the format `audio-recording-yyyyMMddHHmmss`
   */
  function audioRecordingSimpleDateFormat() {
   try {
    const now = new Date();
    const string = "audio-recording-yyyyMMddHHmmss";
    const year = now.getFullYear().toString();
    const month = (now.getMonth() + 1).toString().padStart(2, "0");
    const date = now.getDate().toString().padStart(2, "0");
    const hours = now.getHours().toString().padStart(2, "0");
    const minutes = now.getMinutes().toString().padStart(2, "0");
    const seconds = now.getSeconds().toString().padStart(2, "0");
    return string
      .replace("yyyyMMdd", `${year}${month}${date}`)
      .replace("HHmmss", `${hours}${minutes}${seconds}`);
   } catch (error) {
    errorHandler(error, "audioRecordingSimpleDateFormat")
   }
  }

  /**
   * Wrapper around `handleMediaMessageSend`
   */
  const handleMediaMessageSendWrapper = useCallback(async (): Promise<void> => {
    try {
      const mediaFilePickerElement = mediaFilePickerRef.current;
      if (
        !mediaFilePickerElement?.files?.length ||
        userPropRef.current?.getBlockedByMe()
      ) {
        return;
      }

      const file = mediaFilePickerElement.files[0];
      const acceptAttr = mediaFilePickerElement.accept;
      const expectedFileType =
        !acceptAttr || acceptAttr === "*/*" ? "file" : acceptAttr.split("/")[0];

      // Treat HEIC/HEIF as image even when the browser reports empty MIME type
      // (Chrome/Edge on Windows). The file will be converted to JPEG in processFile.
      const isHeic = isHeicFile(file);
      const previewableImage =
        expectedFileType === "image" && isPreviewableImage(file);
      const sendImageAsFile =
        expectedFileType === "image" && !isHeic && !previewableImage;
      const actualFileType =
        expectedFileType === "file"
          ? "file"
          : expectedFileType === "image"
            ? (sendImageAsFile ? "file" : "image")
            : file.type.split("/")[0];

      if (
        expectedFileType !== "file" &&
        expectedFileType !== actualFileType &&
        !sendImageAsFile
      ) {
        dispatch({ type: "setShowValidationError", showValidationError: true });
        mediaFilePickerElement.value = "";
        return;
      }

      // Build preview objectUrl *before* setting state.
      // For HEIC, convert to JPEG first because browsers cannot render HEIC natively.
      let objectUrl: string | undefined;
      if (isHeic) {
        try {
          const converted = await convertHeicFileToJpeg(file);
          objectUrl = URL.createObjectURL(converted);
        } catch (err) {
          console.warn("[CometChatMessageComposer] HEIC preview conversion failed:", err);
          // objectUrl stays undefined – UI will show a file-style preview instead of broken image
        }
      } else if (actualFileType === "image" || actualFileType === "video") {
        objectUrl = URL.createObjectURL(file);
      }

      setPendingAttachment((previous) => {
        if (previous?.objectUrl) {
          URL.revokeObjectURL(previous.objectUrl);
        }
        return {
          file,
          fileType: (actualFileType as MediaMessageFileType) ?? CometChatUIKitConstants.MessageTypes.file,
          objectUrl,
        };
      });
      mediaFilePickerElement.value = "";
      const inputElement = getCurrentInput() as HTMLElement | null;
      inputElement?.focus();
    } catch (error) {
      errorHandler(error, "handleMediaMessageSendWrapper");
    }
  }, [dispatch, errorHandler, setPendingAttachment, userPropRef]);

    const clearPendingAttachment = useCallback(() => {
      setPendingAttachment((previous) => {
        if (previous?.objectUrl) {
          URL.revokeObjectURL(previous.objectUrl);
        }
        return null;
      });
      setIsSendingPendingAttachment(false);
    }, [setPendingAttachment, setIsSendingPendingAttachment]);

    const clearClipboardPreview = useCallback(() => {
      setClipboardPreview((previous) => {
        if (previous?.objectUrl) {
          URL.revokeObjectURL(previous.objectUrl);
        }
        return null;
      });
      setIsSendingClipboardPreview(false);
    }, [setClipboardPreview, setIsSendingClipboardPreview]);

    const getComposerCaptionText = useCallback((): string => {
      const contenteditable = getCurrentInput() as HTMLElement | null;
      if (!contenteditable) {
        return "";
      }

      const rawHtml = contenteditable.innerHTML ?? "";
      const trimmedHtml = rawHtml.trim();
      if (!trimmedHtml || trimmedHtml === "<br>") {
        return "";
      }

      let captionText = decodeHTML(
        rawHtml.replace(/(<br>\s*)+$/, "")
      );

      if (textFormatterArray && textFormatterArray.length) {
        for (let index = 0; index < textFormatterArray.length; index += 1) {
          captionText = textFormatterArray[index].getOriginalText(captionText);
        }
      }

      return captionText?.trim?.() ?? "";
    }, [textFormatterArray]);

    const handlePendingAttachmentSend = useCallback(
      async (): Promise<void> => {
        if (!pendingAttachment || isSendingPendingAttachment) {
          return;
        }

        if (userPropRef.current?.getBlockedByMe()) {
          clearPendingAttachment();
          return;
        }

        setIsSendingPendingAttachment(true);
        try {
          const caption = getComposerCaptionText();
          const mediaMessage = await getMediaMessage(
            pendingAttachment.file,
            pendingAttachment.fileType
          );
          const onSendButtonClick = onSendButtonClickPropRef.current;
          if (onSendButtonClick) {
            await Promise.all([
              onSendButtonClick(mediaMessage, PreviewMessageMode.none),
            ]);
          } else {
            await sendMediaMessageInstance(mediaMessage);
          }
          
          if (caption && caption.trim().length > 0) {
            await handleTextMessageSend(caption);
          }
          
          setIsSendingPendingAttachment(false);
          clearPendingAttachment();
          dispatch({ type: "setText", text: "" });
          emptyInputField();
          mySetAddToMsgInputText("");
        } catch (error) {
          errorHandler(error, "handlePendingAttachmentSend");
        } finally {
          setIsSendingPendingAttachment(false);
        }
      },
      [
        clearPendingAttachment,
        dispatch,
        emptyInputField,
        errorHandler,
        getComposerCaptionText,
        getMediaMessage,
        handleTextMessageSend,
        isSendingPendingAttachment,
        mySetAddToMsgInputText,
        onSendButtonClickPropRef,
        pendingAttachment,
        sendMediaMessageInstance,
        userPropRef,
      ]
    );

    const handleClipboardPreviewSend = useCallback(async (): Promise<void> => {
      if (!clipboardPreview || isSendingClipboardPreview) {
        return;
      }

      if (userPropRef.current?.getBlockedByMe()) {
        clearClipboardPreview();
        return;
      }

      setIsSendingClipboardPreview(true);
      try {
        const fileType =
          CometChatUIKitConstants.MessageTypes.image as MediaMessageFileType;
        const caption = getComposerCaptionText();
        const mediaMessage = await getMediaMessage(
          clipboardPreview.file,
          fileType
        );
        const onSendButtonClick = onSendButtonClickPropRef.current;

        if (onSendButtonClick) {
          await Promise.all([
            onSendButtonClick(mediaMessage, PreviewMessageMode.none),
          ]);
        } else {
          await sendMediaMessageInstance(mediaMessage);
        }
        
        if (caption && caption.trim().length > 0) {
          await handleTextMessageSend(caption);
        }
        
        clearClipboardPreview();
        dispatch({ type: "setText", text: "" });
        emptyInputField();
        mySetAddToMsgInputText("");
      } catch (error) {
        errorHandler(error, "handleClipboardPreviewSend");
      } finally {
        setIsSendingClipboardPreview(false);
      }
    }, [
      clearClipboardPreview,
      clipboardPreview,
      dispatch,
      errorHandler,
      getComposerCaptionText,
      getMediaMessage,
      handleTextMessageSend,
      isSendingClipboardPreview,
      emptyInputField,
      mySetAddToMsgInputText,
      onSendButtonClickPropRef,
      sendMediaMessageInstance,
      setIsSendingClipboardPreview,
      userPropRef,
    ]);

    const sendComposerContent = useCallback(async (): Promise<void> => {
      if (pendingAttachment) {
        await handlePendingAttachmentSend();
        return;
      }

      if (clipboardPreview) {
        await handleClipboardPreviewSend();
        return;
      }

      const captionText = getComposerCaptionText();
      if (captionText.length === 0) {
        return;
      }

      await handleSendButtonClick(captionText);
    }, [
      clipboardPreview,
      getComposerCaptionText,
      handleClipboardPreviewSend,
      handlePendingAttachmentSend,
      handleSendButtonClick,
      pendingAttachment,
    ]);

    const handleComposerPaste = useCallback(
      (event: React.ClipboardEvent<HTMLDivElement>) => {
        if (!enableClipboardImagePaste) {
          return;
        }

        if (isSendingClipboardPreview) {
          return;
        }

        try {
          const clipboardData = event.clipboardData;
          if (!clipboardData) {
            return;
          }

          let imageFile: File | null = null;
          const items = clipboardData.items;

          if (items && items.length) {
            for (let index = 0; index < items.length; index += 1) {
              const item = items[index];
              if (item.kind === "file" && item.type.startsWith("image/")) {
                imageFile = item.getAsFile();
                if (imageFile) {
                  break;
                }
              }
            }
          }

          if (!imageFile && clipboardData.files?.length) {
            const candidate = clipboardData.files[0];
            if (candidate?.type?.startsWith("image/")) {
              imageFile = candidate;
            }
          }

          if (!imageFile) {
            return;
          }

          event.preventDefault();
          const extensionFromType = imageFile.type?.split("/")[1] || "png";
          const normalizedFile =
            imageFile.name && imageFile.name.trim().length
              ? imageFile
              : new File([imageFile], `clipboard-image-${Date.now()}.${extensionFromType}`, {
                  type: imageFile.type || "image/png",
                });

          const objectUrl = URL.createObjectURL(normalizedFile);
          setClipboardPreview((previous) => {
            if (previous?.objectUrl) {
              URL.revokeObjectURL(previous.objectUrl);
            }
            return {
              file: normalizedFile,
              objectUrl,
            };
          });
        } catch (error) {
          errorHandler(error, "handleComposerPaste");
        }
      },
      [enableClipboardImagePaste, errorHandler, isSendingClipboardPreview, setClipboardPreview]
    );
  

  /**
   * @returns Should the component show the send button (true when has text, false shows mic)
  */
  function shouldShowSendButton(): boolean {
    const text = getCurrentInput()?.textContent ?? "";
    const hasText = text.trim().length > 0;
    const hasPendingMedia = Boolean(pendingAttachment || clipboardPreview);
    const isEditingSameText =
      state.textMessageToEdit !== null &&
      state.textMessageToEdit.getText() === text;

    // Show send button when there's media pending
    if (hasPendingMedia) {
      return true;
    }

    // Show mic icon (not send) when no text
    if (!hasText) {
      return false;
    }

    // Show mic icon when editing same text (no changes)
    if (state.textMessageToEdit !== null) {
      return !isEditingSameText;
    }

    // Show send button when there's text
    return true;
  }
  /**
   * Function to render the combined mic/send button (WhatsApp style).
   * - Shows mic icon when composer is empty (opens voice recording)
   * - Shows send icon when there's text (sends message)
   * - If `sendButtonView` is provided, it uses the custom send button view.
   * 
   * @returns JSX.Element The mic or send button element.
   */
  function getMicOrSendButton(): JSX.Element {
    const showSend = shouldShowSendButton();
    const isRecordingActive = state.contentToDisplay === "voiceRecording";

    // If editing a message, only show send button, never mic
    if (state.textMessageToEdit !== null) {
      if (sendButtonView) {
        return <div onClick={onSendclick}>{sendButtonView}</div>;
      }
      return (
        <div className={`cometchat-message-composer__send-button ${showSend ? "cometchat-message-composer__send-button-active" : ""}`}>
          <CometChatButton
            onClick={onSendclick}
            iconURL={SendIconFill}
            hoverText={getLocalizedString("message_composer_send_message_icon_hover")}
          />
        </div>
      );
    }

    // Show send button when voice recording is active
    if (isRecordingActive) {
      return (
        <div className="cometchat-message-composer__send-button cometchat-message-composer__send-button-active">
          <CometChatButton
            onClick={() => mediaRecorderRef.current?.submit()}
            iconURL={SendIconFill}
            hoverText={getLocalizedString("message_composer_send_message_icon_hover")}
          />
        </div>
      );
    }

    // Show mic icon when composer is empty
    if (!showSend && !hideVoiceRecordingButton) {
      const micButton = (
        <div
          className={`cometchat-message-composer__voice-recording-action`}
        >
          <CometChatButton
            onClick={onVoiceRecordingBtnClick}
            hoverText={getLocalizedString(
              "message_composer_voice_notes_icon_hover"
            )}
            iconURL={MicIcon}
          />
        </div>
      );

      return (
        <div className="cometchat-message-composer__voice-recording-button">
          {micButton}
        </div>
      );
    }

    // Show send icon when there's text
    return (
      <div
        className={`cometchat-message-composer__send-button ${showSend ? "cometchat-message-composer__send-button-active" : ""}`}
      >
        <CometChatButton
          onClick={onSendclick}
          iconURL={SendIconFill}
          hoverText={getLocalizedString("message_composer_send_message_icon_hover")}
        />
      </div>
    );
  }
  /**
 * Function to handle the auxiliary button click event (likely emoji keyboard).
 * - Depending on the current `state.contentToDisplay`, it changes the view to emoji keyboard or hides it.
 */
  function onEmojiButtonClick() {try {
    
    switch (state.contentToDisplay) {
      case "attachments":
        attachmentsBtnRef.current?.closePopover()
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "emojiKeyboard",
        });
        break;
      case "voiceRecording":

        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "emojiKeyboard",
        });
        break;
      case "emojiKeyboard":
        dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
        break;
      case "ai":
        aiBtnRef.current?.closePopover()

        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "emojiKeyboard",
        });
        break;
      case "none":
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "emojiKeyboard",
        });
        break;
      default: {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const x: never = state.contentToDisplay;
      }
    }
    setActivePopover(state.contentToDisplay)
  } catch (error) {
    errorHandler(error, "onEmojiButtonClick")
  }

  }
  /**
 * Function to handle voice recording button click event.
 * - Depending on the current `state.contentToDisplay`, it switches between voice recording and other modes.
 */
  function onVoiceRecordingBtnClick() {
   try {
    switch (state.contentToDisplay) {
      case "attachments":
        attachmentsBtnRef.current?.closePopover()
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "voiceRecording",
        });
        break;
      case "emojiKeyboard":
        emojiBtnRef.current?.closePopover()
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "voiceRecording",
        });
        break;
      case "voiceRecording":
        dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
        break;
      case "ai":
        aiBtnRef.current?.closePopover()
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "voiceRecording",
        });
        break;
      case "none":
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "voiceRecording",
        });
        break;
      default: {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const x: never = state.contentToDisplay;
      }
    }
    setActivePopover(state.contentToDisplay)

   } catch (error) {
    errorHandler(error,"onVoiceRecordingBtnClick")
   }
  }
  /**
 * Function to handle the text input change event.
 * - Dispatches the new text value.
 * - Updates the typing status and executes the `onTextChange` callback if available.
 * 
 * @param e Event object from the input.
 * @param text Optional text to set instead of using the event target's innerText.
 */
  function onTextInputChange(e: any, text?: string) {
try {
  const newText = text ?? e.target.innerText;
  if (typeof newText === "string") {
    handleTyping();
    dispatch({ type: "setText", text: newText });
    mySetAddToMsgInputText("")
    let displayText = newText;
    if (text) {
      const contentEditable = getCurrentInput();
      if (contentEditable) {
        displayText = contentEditable.innerText;
      }
    }
    if (onTextChange !== undefined) onTextChange(displayText);
  }
} catch (error) {
  errorHandler(error,"onTextInputChange")
}
  }
  /**
 * Callback for handling the Enter key press in the text input.
 * - Sends the message when Enter is pressed.
 * - Clears the mentions list and resets the text in the message composer.
 * 
 * @param text The current input text when Enter is pressed.
 */
  const onTextInputEnter = useCallback(async () => {
    setShowListForMentions(false);
    try {
      await sendComposerContent();
    } catch (error) {
      errorHandler(error, "onTextInputEnter");
    }
  }, [errorHandler, sendComposerContent, setShowListForMentions]);
  /**
 * Callback to handle the send button click event.
 * - Triggers the send message action using the current text from the state.
 */
  const onSendclick = useCallback(async () => {
    try {
      await sendComposerContent();
    } catch (error) {
      errorHandler(error, "onSendclick");
    }
  }, [errorHandler, sendComposerContent]);

  /**
 * Function to handle emoji click events.
 * - Adds the clicked emoji to the message input.
 * 
 * @param input Object containing the clicked emoji.
 */
  const onEmojiClicked = (emoji: string) => {
 try {
  dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
  emojiBtnRef.current?.closePopover()
  if (typeof emoji === "string") pasteHtmlAtCaret(emoji);
  dispatch({ type: "setText", text: emoji });
 } catch (error) {
  errorHandler(error,"onEmojiClicked")
 }

  }
  function shouldShowAttachmentButton() {
    return hideAttachmentButton || (ChatConfigurator.getDataSource().getAttachmentOptions(
      getComposerId(),
      { hideAudioAttachmentOption, hideCollaborativeDocumentOption, hideCollaborativeWhiteboardOption, hideFileAttachmentOption, hideImageAttachmentOption, hideVideoAttachmentOption, hidePollsOption }
    ).length === 0) || (attachmentOptions && attachmentOptions?.length == 0);
  }

  /**
   * Creates the action sheet view for attachments and other actions.
   * - This function builds a button that, when clicked, opens a popover with available actions.
   * 
   * @returns JSX.Element The action sheet view component.
   */
  function getActionsheetView() {
   try {
    const defaultSecondaryBtn = (
      <CometChatButton
        hoverText={getLocalizedString("message_composer_attach_icon_hover")}
        onClick={onSecondaryBtnClick}
        iconURL={
          state.contentToDisplay === "attachments"
            ? PlusIconFill
            : PlusIcon
        }
      />
    );
    // Use default secondary content
    let actions: CometChatMessageComposerAction[];
    if(attachmentOptions && attachmentOptions.length == 0){
      return;
    }
    if (
      attachmentOptions &&
      (user !== undefined || group !== undefined)
    ) {
      actions = attachmentOptions;
    } else {
      actions = ChatConfigurator.getDataSource().getAttachmentOptions(
        getComposerId(),
        {hideAudioAttachmentOption,hideCollaborativeDocumentOption,hideCollaborativeWhiteboardOption,hideFileAttachmentOption,hideImageAttachmentOption,hideVideoAttachmentOption,hidePollsOption, messageToReplyRef, closeReplyPreview}
      );
    }
    for (let i = 0; i < actions.length; i++) {
      const curAction = actions[i];
      const { id } = curAction;
      if (typeof id === "string") {
        let overrideOnClick = curAction.onClick;
        if (id === "extension_poll") {
          overrideOnClick = () => {
            (curAction as any).onClick([user, group])

          };
        }
        actionIdToActionOnClick.current.set(
          id,
          overrideOnClick ? overrideOnClick : null
        );
      }
    }
    const defaultSecondaryContent = (
      <CometChatActionSheet
        actions={actions}
        onActionItemClick={(action: CometChatMessageComposerAction | CometChatActionsView) => {
          showAttachments(action);

        }}
      />
    );
    return (
      <div

        className={`cometchat-message-composer__secondary-button-view-attachment-button ${state.contentToDisplay === "attachments" ? "cometchat-message-composer__secondary-button-view-attachment-button-active" : ""} cometchat-message-composer__secondary-button-view-attachment-button-${actions?.length}`}
      >  <CometChatPopover
        useParentHeight={false}
        useParentContainer={true}
        onOutsideClick={() => {
          dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
        }}
        placement={Placement.top}
        closeOnOutsideClick={true}
        ref={attachmentsBtnRef}
        content={
          defaultSecondaryContent
        }
      >
          {defaultSecondaryBtn}

        </CometChatPopover>

      </div>

    );
   } catch (error) {
    errorHandler(error,"getActionsheetView")
   }
  }

  /**
 * Renders the default buttons in the message composer.
 * - This function lays out the buttons in a flex container.
 * 
 * @returns JSX.Element The default buttons container.
 */
  function getDefaultButtons() {
    try {
      const stickerButton = ChatConfigurator.getDataSource().getStickerButton(
        getComposerId(),
        user,
        group,
        messageToReplyRef.current,
        closeReplyPreview
      );
  
      return (
        <div className="cometchat-message-composer__default-buttons">
          {hideEmojiKeyboardButton || isMobileDevice() ? null : getEmojiKeyboardView()}
          {hideStickersButton ? null : stickerButton}
        </div>
      );
    } catch (error) {
      errorHandler(error, "getDefaultButtons");
    }
  }
  /**
 * Handles the secondary button click event.
 * - This function toggles the visibility of the attachment options based on the current content display state.
 */
  const onSecondaryBtnClick = useCallback(
    () => {
   try {
    switch (state.contentToDisplay) {
      case "attachments":
        dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
        break;
      case "emojiKeyboard":
        emojiBtnRef.current?.closePopover()
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "attachments",
        });
        break;
      case "voiceRecording":
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "attachments",
        });
        break;
      case "ai":
        aiBtnRef.current?.closePopover()
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "attachments",
        });
        break;
      case "none":
        dispatch({
          type: "setContentToDisplay",
          contentToDisplay: "attachments",
        });
        break;
      default: {
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const x: never = state.contentToDisplay;
      }
    }
    setActivePopover(state.contentToDisplay)

   } catch (error) {
    errorHandler(error,"onSecondaryBtnClick")
   }
    }, [state.contentToDisplay,aiBtnRef,emojiBtnRef]
  )

  function onEditPreviewClose(){
    if(state.textMessageToEdit){
      CometChatMessageEvents.ccMessageEdited.next({
        message: state.textMessageToEdit,
        status:MessageStatus.cancelled
      })
    }
    onPreviewCloseClick()
  }


  function onReplyPreviewClose(){
    if(state.messageToReply){
      CometChatMessageEvents.ccReplyToMessage.next({
        message: state.messageToReply,
        status:MessageStatus.cancelled
      })
    }
    messageToReplyRef.current = null;
    dispatch({
      type: "setMessageToReply",
      messageToReply: null,
    });
  }

  function closeReplyPreview(){
    messageToReplyRef.current = null;
    dispatch({
      type: "setMessageToReply",
      messageToReply: null,
    });
  }
  /**
 * Handles the close event for the preview.
 * - Resets the text message to edit and clears the text input field.
 */

  function onPreviewCloseClick() {
    dispatch({ type: "setTextMessageToEdit", textMessageToEdit: null });
    // Empty the text in the message composer
    dispatch({ type: "setText", text: "" });
    emptyInputField()
    mySetAddToMsgInputText("");
  }
 function setActivePopover(id:string){
  CometChatUIEvents.ccActivePopover.next(id);

  }
  /**
 * Displays attachments based on the selected action.
 * - It dispatches the content display state to none and executes the corresponding action if it exists.
 * 
 * @param action The action item clicked to show attachments.
 */
  function showAttachments(action: CometChatActionsView | CometChatMessageComposerAction) {
    try {
      const actionOnClick = actionIdToActionOnClick.current.get(
        `${action.id}`
      );
      if (typeof actionOnClick === "function") {
        actionOnClick();
      } else {
        // Open the correct file picker
        const acceptMap: Record<string, string> = {
          [CometChatUIKitConstants.MessageTypes.image]: IMAGE_ATTACHMENT_ACCEPT,
          [CometChatUIKitConstants.MessageTypes.video]: "video/*",
          [CometChatUIKitConstants.MessageTypes.audio]: "audio/*",
          [CometChatUIKitConstants.MessageTypes.file]: "*/*"
        };
        const acceptValue = acceptMap[action.id] ?? "*/*";
        mediaFilePickerRef.current!.accept = acceptValue;
        mediaFilePickerRef.current!.click();
      }
      dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
      attachmentsBtnRef.current?.closePopover()
    } catch (error) {
      errorHandler(error,"showAttachments")
    }
  }

  const createUniqueUUID = useMemo(() => {
    const parentMessageId = parentMessageIdPropRef.current ? parentMessageIdPropRef.current + "_" : "";
    const uid = user?.getUid() ? user.getUid() + "_" : "";
    const guid = group?.getGuid() ? group.getGuid() + "_" : "";
    const uuid = uid + guid + parentMessageId + CometChatUIKitUtility.ID();
    const currentId = uid + guid + parentMessageId;
    if (!uniqueIdRef.current || !uniqueIdRef.current.includes(currentId)){
      uniqueIdRef.current = "cometchat-message-composer__input-" + uuid;
    }
    return uniqueIdRef.current;
  }, [user, group, parentMessageIdPropRef]);

  function getCurrentInput(): HTMLElement | null {
    if (!uniqueIdRef.current) {
      return null;
    }
    return getCurrentDocument()?.querySelector<HTMLElement>(`.${uniqueIdRef.current}`)
  }


  /**
    * Creates the header view for the message composer, displaying 
    * either the provided headerView or the text message edit preview.
    */
  function getClipboardPreview(): JSX.Element | null {
    if (!clipboardPreview) {
      return null;
    }

    const cancelLabel = getLocalizedString("change_scope_confirm_no");
    const fallbackName = getLocalizedString("message_composer_attach_image");
    const fileName =
      clipboardPreview.file.name && clipboardPreview.file.name.trim().length
        ? clipboardPreview.file.name
        : fallbackName;

    return (
      <CometChatClipboardImagePreview
        imageUrl={clipboardPreview.objectUrl}
        fileName={fileName}
        cancelLabel={cancelLabel}
        isSending={isSendingClipboardPreview}
        statusText={isSendingClipboardPreview ? UPLOADING_STATUS_TEXT : undefined}
        onCancel={clearClipboardPreview}
      />
    );
  }

  function getPendingAttachmentPreview(): JSX.Element | null {
    if (!pendingAttachment) {
      return null;
    }

    const cancelLabel = getLocalizedString("change_scope_confirm_no");
    const fallbackName = getLocalizedString("message_composer_attach_file");
    const fileName =
      pendingAttachment.file.name && pendingAttachment.file.name.trim().length
        ? pendingAttachment.file.name
        : fallbackName;

    const statusText = isSendingPendingAttachment ? UPLOADING_STATUS_TEXT : undefined;
    if (
      pendingAttachment.objectUrl &&
      pendingAttachment.fileType === CometChatUIKitConstants.MessageTypes.image
    ) {
      return (
        <CometChatClipboardImagePreview
          imageUrl={pendingAttachment.objectUrl}
          fileName={fileName}
          cancelLabel={cancelLabel}
          isSending={isSendingPendingAttachment}
          statusText={statusText}
          onCancel={clearPendingAttachment}
        />
      );
    }

    return (
      <div className="cometchat-message-composer__clipboard-preview">
        <div className="cometchat-message-composer__clipboard-preview-details">
          <span className="cometchat-message-composer__clipboard-preview-title">
            {fileName}
          </span>
          {statusText ? (
            <span className="cometchat-message-composer__clipboard-preview-status">
              {statusText}
            </span>
          ) : null}
          <div className="cometchat-message-composer__clipboard-preview-actions">
            <button
              type="button"
              onClick={clearPendingAttachment}
              className="cometchat-message-composer__clipboard-preview-cancel"
              disabled={isSendingPendingAttachment}
            >
              {cancelLabel}
            </button>
          </div>
        </div>
      </div>
    );
  }

  function getHeaderView(): JSX.Element {
      if(state.showValidationError){
        setTimeout(() => {
          dispatch({ type: "setShowValidationError", showValidationError: false });
        }, 5000);
      }
  
      let errorText = state.showMentionsCountWarning ? getLocalizedString("message_composer_mention_limit_warning") : getLocalizedString("message_composer_wrong_file_type");
      const clipboardPreviewElement = getClipboardPreview();
      const pendingAttachmentPreview = getPendingAttachmentPreview();
      const defaultHeaderContent = getTextMessageEditPreview() || getReplyMessagePreview();
      const headerContent =
        clipboardPreviewElement ??
        pendingAttachmentPreview ??
        (headerView ?? defaultHeaderContent);
      return (
        <div
          className='cometchat-message-composer__header'
        >
          {state.showMentionsCountWarning || state.showValidationError ? (
            <div className='cometchat-message-composer__header-error-state'
            >
              <div className='cometchat-message-composer__header-error-state-icon-wrapper'>
                <div className='cometchat-message-composer__header-error-state-icon
           '></div>
              </div>
              <span className='cometchat-message-composer__header-error-state-text
           '>{errorText}</span>
  
            </div>
          ) : null}
          {headerContent}
        </div>
      );
    }

  function handleVoiceRecordingClose() {
    try {
      dispatch({
        type: "setContentToDisplay",
        contentToDisplay: "none",
      });
      setActivePopover("none");
    } catch (error) {
      errorHandler(error, "handleVoiceRecordingClose");
    }
  }

  /**
   * Creates the auxiliary view that may include additional 
   * functionalities or buttons specific to the message composer. 
   * It integrates AI options and any auxiliary buttons provided.
   */
  function getAuxiliaryView(): JSX.Element | undefined {

      

    return auxiliaryButtonView ?   <div
        className="cometchat-message-composer__auxilary-button-view"
      >
  {auxiliaryButtonView}
      </div> : undefined;
    
 

    

  }
  /**
  * Creates the emoji keyboard view, displaying a button to toggle 
  * the emoji keyboard and the keyboard itself when activated. 
  * The button's appearance reflects the current display state.
  */
  function getEmojiKeyboardView() {
    // Use default auxiliary button
    const defaultAuxiliaryBtn = (
      <CometChatButton
        onClick={onEmojiButtonClick}
        aria-haspopup="dialog"
        aria-expanded={state.contentToDisplay === "emojiKeyboard"}
        aria-controls={state.contentToDisplay === "emojiKeyboard" ? emojiPickerId : undefined}
        hoverText={getLocalizedString("message_composer_emoji_icon_hover")}
        iconURL={
          state.contentToDisplay === "emojiKeyboard"
            ? SmileysIconFill
            : SmileysIcon
        }
      />
    );
    // Use default auxiliary content
    const defaultAuxiliaryContent = (
      <CometChatEmojiKeyboard
        id={emojiPickerId}
        role="dialog"
        aria-label={getLocalizedString("message_composer_emoji_icon_hover")}
        onEmojiClick={onEmojiClicked}
      />
    );
    return (
      <div
        className={`cometchat-message-composer__emoji-keyboard-button ${state.contentToDisplay === "emojiKeyboard" ? "cometchat-message-composer__emoji-keyboard-button-active" : ""}`}
      >
        <CometChatPopover
          useParentHeight={false}
          useParentContainer={true}
          ref={emojiBtnRef}
          closeOnOutsideClick={true}
          onOutsideClick={() => {
            dispatch({ type: "setContentToDisplay", contentToDisplay: "none" });
          }}
          placement={Placement.top}
          content={defaultAuxiliaryContent}
        >
          {defaultAuxiliaryBtn}

        </CometChatPopover>
      </div>
    );
  }

  /**
    * Creates the preview view for text messages being edited, 
    * formatting mentions within the message and returning a preview 
    * component with the formatted text.
    */
  function getTextMessageEditPreview(): JSX.Element | null {
    const checkForMentions = (message: CometChat.TextMessage) => {
      const regex = /<@uid:(.*?)>/g;
      const channelRegex = /<@all:(.*?)>/g;
      let messageText = getMessageTextOverride(message) ?? message.getText();
      let messageTextTmp = messageText;
      let match = regex.exec(messageText);
      let channelMatch = channelRegex.exec(messageText);
      let cometChatUsersGroupMembers = [];
      const cometChatMentionedChannels: string[] = [];
      let mentionedUsers = message.getMentionedUsers();
      while (match !== null) {
        let user;
        for (let i = 0; i < mentionedUsers.length; i++) {
          if (match[1] === mentionedUsers[i].getUid()) {
            user = mentionedUsers[i];
          }
        }
        if (user) {
          messageTextTmp = messageTextTmp.replace(
            match[0],
            "@" + resolveDisplayName(user.getName(), user)
          );
          cometChatUsersGroupMembers.push(user);
        }
        match = regex.exec(messageText);
      }
      while (channelMatch !== null) {
        messageTextTmp = messageTextTmp.replace(
          channelMatch[0],
          "@" + channelMatch[1]
        );
        cometChatMentionedChannels.push(channelMatch[1]);
        channelMatch = channelRegex.exec(messageText);
      }
      mentionsTextFormatterInstanceRef.current.setCometChatUserGroupMembers(
        cometChatUsersGroupMembers
      );
      mentionsTextFormatterInstanceRef.current.setCometChatMentionedChannels(
        cometChatMentionedChannels
      );
      mentionsTextFormatterInstanceRef.current.setLoggedInUser(
        CometChatUIKitLoginListener.getLoggedInUser()!
      );
      return messageTextTmp;
    };

    if (state.textMessageToEdit === null) {
      return null;
    }
    const messageToBeEdited = state.textMessageToEdit;
    return (
      <CometChatEditPreview
        onClose={onEditPreviewClose}
        previewSubtitle={checkForMentions(messageToBeEdited)}
      />
    );
  }

   /**
    * Creates the preview view for text messages being edited, 
    * formatting mentions within the message and returning a preview 
    * component with the formatted text.
    */
   function getReplyMessagePreview(): JSX.Element | null {
    if (state.messageToReply === null) {
      return null;
    }
    messageToReplyRef.current = state.messageToReply;
    return (
      <CometChatMessagePreview
      onClose={onReplyPreviewClose}
      message={messageToReplyRef.current}
      hideCloseButton={false}
      previewTitle={ChatConfigurator.getDataSource().getMessagePreviewTitle(messageToReplyRef.current)}
      previewSubtitle={ChatConfigurator.getDataSource().getMessagePreviewSubtitle(messageToReplyRef.current)}
    />
    );
  }


  /**
   * Creates the file picker component for selecting media files to send. 
   * The input element is hidden and triggers the media message 
   * send handler when a file is selected.
   */
  function getMediaFilePicker(): JSX.Element {
    // Purposely not given classname
    return (
      <input
        style={{
          display: "none"
        }}
        ref={mediaFilePickerRef}
        type='file'
        onChange={handleMediaMessageSendWrapper}
      />
    );
  }
  /**
 * Handles mouse down events to hide the mentions list 
 * when the click occurs outside of the user member wrapper.
 */
  const handleMouseDown = useCallback(
    (event: { target: any }) => {
      if (
        userMemberWrapperRef.current &&
        !userMemberWrapperRef.current.contains(event.target)
      ) {
        setShowListForMentions(false);
      }
    }, [showListForMentions]
  );
  /**
 * Function to update selection when the focus changes from composer.
 * @returns void
 */
 const updateSelection = useCallback(() => {
  const selection = getCurrentWindow()?.getSelection();
  if (selection && selection.rangeCount > 0) {
    const currentRange = selection.getRangeAt(0);
    const inputElement =getCurrentInput();
    if (inputElement && inputElement.contains(currentRange.startContainer)) {
      sel.current = selection;
      range.current = currentRange.cloneRange();
    }
  }
}, [textInputRef]);

  /**
  * Handles key down events for the message composer input, 
  * capturing the Enter key to dispatch the text message, 
  * and applying any relevant text formatting before sending.
  */
  const onKeyDown = useCallback(
    async (event: any) => {
      var contenteditable = getCurrentInput();
      if (event.keyCode === 13 && !event.shiftKey) {
        if(enterKeyBehavior == EnterKeyBehavior.NewLine){
          return;
        }
        event.preventDefault();
        if(enterKeyBehavior == EnterKeyBehavior.None){
          return;
        }
        await onTextInputEnter();
        return;
      }
      if (textFormatterArray && textFormatterArray.length) {
        for (let i = 0; i < textFormatterArray.length; i++) {
          if (contenteditable) {
            textFormatterArray[i].setInputElementReference(contenteditable as HTMLElement);
          }
          textFormatterArray[i].setCaretPositionAndRange(
            currentSelectionForRegex.current!,
            currentSelectionForRegexRange.current!
          );
          textFormatterArray[i].onKeyDown(event);
        }
      }
    }, [enterKeyBehavior, onTextInputEnter, textFormatterArray, user, group]
  )

  /**
   * On Every KeyUp Event, pass the event to registered text formatters in order to track characters
   * and format the text in real time.
   */
  const onKeyUp = useCallback(
    (event: any) => {
      const keyUpCheck = event.keyCode === 13 && !event.shiftKey;
      if (keyUpCheck || 
          (keyUpCheck && enterKeyBehavior == EnterKeyBehavior.None)) {
        event.preventDefault();
        return;
      }
      
      // Add this check to prevent infinite loops
      if (!event.isTrusted) {
        return;
      }
      
      if(isSafari()){
        updateSelection()
      }
      
      const element = getCurrentInput() as HTMLElement;
      
      if (event.keyCode === 8) {
        if (element.innerHTML === '<br>') {
          emptyInputField();
        }
      }
      
      if (textFormatterArray && textFormatterArray.length) {
        for (let i = 0; i < textFormatterArray.length; i++) {
          if (element) {
            textFormatterArray[i].setInputElementReference(element);
          }
          textFormatterArray[i].setCaretPositionAndRange(
            currentSelectionForRegex.current!,
            currentSelectionForRegexRange.current!
          );
          
          // Add try-catch and prevent event propagation
          try {
            textFormatterArray[i].onKeyUp(event);
          } catch (error) {
            console.error('Error in text formatter onKeyUp:', error);
          }
        }
      }
    }, [textFormatterArray, user, group]
  );
  /**
  * Checks if the provided selection is a descendant of the 
  * message composer input element. Returns true if the selection 
  * is within the input, and false if it is not, including checks 
  * for specific node types.
  */
  function isDescendant(sel: Selection): boolean {
    if (sel.rangeCount > 0) {
      let range = sel.getRangeAt(0);
      let elm = getCurrentInput();
      let parentElm = range.commonAncestorContainer.parentNode;
      if (parentElm?.nodeName === "SPAN") {
        return false;
      }

      if (
        elm?.contains(range.startContainer) &&
        elm?.contains(range.endContainer)
      ) {
        return true;
      } else {
        return false;
      }
    } else {
      return false;
    }
  }
  /**
  * Empties the content of the message composer input field 
  * and sets focus back to it for immediate user input.
  */
  function emptyInputField(): void {
    try {
      const contentEditable = getCurrentInput() as HTMLElement | null;
      if (contentEditable) {
        contentEditable.textContent = "";
        contentEditable.focus();
      }
    } catch (error) {
      errorHandler(error, "emptyInputField");
    }
  }
  /**
 * Sets the current selection and updates caret position and 
 * range for text formatting tools if the selection is a 
 * descendant of the message composer input.
 */
  function setSelection(selection: Selection | null) {
   try {
    if (selection && selection.rangeCount) {
      if (isDescendant(selection)) {
        sel.current = selection;
        range.current = sel.current.getRangeAt(0);
        currentSelectionForRegex.current = sel.current;
        if (sel.current.getRangeAt && sel.current.rangeCount) {
          range.current = sel.current.getRangeAt(0);
          currentSelectionForRegexRange.current = sel.current.getRangeAt(0);

          if (textFormatterArray && textFormatterArray.length) {
            for (let i = 0; i < textFormatterArray.length; i++) {
              textFormatterArray[i].setCaretPositionAndRange(
                currentSelectionForRegex.current!,
                currentSelectionForRegexRange.current!
              );
            }
            onKeyUp(new Event("mention_keyup_event"));
          }
        }
      }
    }
   } catch (error) {
    errorHandler(error,"setSelection");
   }
  }
  /**
 * Checks the availability of the 'plaintext-only' content 
 * editable option in the browser. Returns 'plaintext-only' if 
 * supported and not disabled; otherwise, returns false.
 */
  const checkPlainTextAvailability = (disabled?: boolean): any => {
    try {
      const temp = getCurrentDocument()?.createElement('div');
      // Type cast to 'any' to bypass the type check
      temp.contentEditable = 'plaintext-only';
      const value = temp.contentEditable === 'plaintext-only';

      if (!disabled && value) {
        return 'plaintext-only';
      } else {
        return false;
      }
    } catch (error) {
      errorHandler(error,"checkPlainTextAvailability")
      return !disabled;
    }

  };
  /**
  * Inserts HTML content at the current caret position in the 
  * message composer input. It handles text formatting and updates 
  * the content based on any registered text formatter functions.
  * If selection is not valid, it handles pasting behavior accordingly.
  */
  const pasteHtmlAtCaret = useCallback(
    (html: string) => {
      try {
        if (sel.current && range.current) {
          range.current.deleteContents();
          let el = document?.createElement("div");
          el.innerHTML = html;
          let frag = document?.createDocumentFragment(),
            node,

            lastNode;
          while ((node = el.firstChild)) {
            if (node instanceof HTMLElement) {
              if (textFormatterArray && textFormatterArray.length) {
                for (let i = 0; i < textFormatterArray.length; i++) {
                  node = textFormatterArray[i].registerEventListeners(
                    node,
                    node.classList
                  );
                }
              }
              lastNode = frag.appendChild(el.removeChild(node));
            } else if (node instanceof Text) {
              lastNode = frag.appendChild(el.removeChild(node));
            }
          }
          range.current.insertNode(frag);
          if (lastNode) {
            range.current = range.current.cloneRange();
            range.current.setStartAfter(lastNode);
            range.current.collapse(true);
            sel.current.removeAllRanges();
            sel.current.addRange(range.current);
            const contentEditable = getCurrentInput();
            let textToDispatch = contentEditable?.innerHTML?.trim() == "<br>" ? undefined : decodeHTML(contentEditable?.innerHTML!);
            if (contentEditable?.innerHTML?.trim() == "<br>") {
              contentEditable.innerHTML = "";
            }
            if (textFormatterArray && textFormatterArray.length) {
              for (let i = 0; i < textFormatterArray.length; i++) {
                textToDispatch =
                  textFormatterArray[i].getOriginalText(textToDispatch);
              }
            }
            mySetAddToMsgInputText(textToDispatch!);

          }
        } else if (sel.current && sel.current.type != "Control") {
          (sel as any).current.createRange().pasteHTML(html);
        } else {
          const contentEditable: any = getCurrentInput();
          contentEditable.textContent = state.addToMsgInputText;
        }
      } catch (error) {
        errorHandler(error, "pasteHtmlAtCaret")
      }
    }, [state.addToMsgInputText, state.text]
  )


  const renderSanitizedHtml = useCallback(
    (html: string) => {
      try {
        if (sel.current && range.current) {
          range.current.deleteContents();
          // crucial: DO NOT use innerHTML. Build a fragment from raw string.
          const frag = sanitizeHtmlStringToFragment(html, textFormatterArray);
          range.current.insertNode(frag);

          // restore caret
          const contentEditable = getCurrentInput();
          const lastNode = contentEditable?.lastChild || null;
          if (lastNode) {
            range.current = range.current.cloneRange();
            range.current.setStartAfter(lastNode);
            range.current.collapse(true);
            sel.current.removeAllRanges();
            sel.current.addRange(range.current);
          }

          // downstream state handling (unchanged)
          if (contentEditable?.innerHTML?.trim() == "<br>") {
            contentEditable.innerHTML = "";
          }
          let textToDispatch =
            contentEditable?.innerHTML?.trim() == "<br>"
              ? undefined
              : decodeHTML(contentEditable?.innerHTML!);

          if (textFormatterArray && textFormatterArray.length) {
            for (let i = 0; i < textFormatterArray.length; i++) {
              textToDispatch = textFormatterArray[i].getOriginalText(textToDispatch);
            }
          }
          mySetAddToMsgInputText(textToDispatch!);

        } else if (sel.current && sel.current.type != "Control") {
          (sel as any).current.createRange().pasteHTML(html);
        } else {
          const contentEditable: any = getCurrentInput();
          contentEditable.textContent = state.addToMsgInputText;
        }
      } catch (error) {
        errorHandler(error, "renderSanitizedHtml");
      }
    },
    [state.addToMsgInputText, state.text, textFormatterArray]
  );




  /**
   * Creates the message input component, which includes a content 
   * editable div for user input and additional UI elements like 
   * buttons and views for sending messages, creating polls, etc.
   */
  function getTextInput(): JSX.Element {
    const isRecording = state.contentToDisplay === "voiceRecording";
    const hasAttachmentButton = !shouldShowAttachmentButton();
    const hasAuxiliaryView = !!auxiliaryButtonView;
    const hasSecondaryButton = !!secondaryButtonView;
    const showFirstButtonsDiv = hasAttachmentButton || hasAuxiliaryView || hasSecondaryButton;
    
    return (
      <div className="cometchat-message-composer__input-container">
        {showFirstButtonsDiv && (
          <div
            className='cometchat-message-composer__buttons'
            style={{
              display: "flex",
              padding: `${getThemeVariable(
                "--cometchat-padding-2"
              )} ${getThemeVariable("--cometchat-padding-2")}`,
              justifyContent: "space-between",
              alignItems: "center",
              alignSelf: "stretch",
              gap: getThemeVariable("--cometchat-padding-4"),
            }}
          >
            {secondaryButtonView}
            {hasAttachmentButton && getActionsheetView()}
            {getAuxiliaryView()}
          </div>
        )}
        <div className={`cometchat-message-composer__input-wrapper ${hasAttachmentButton ? "cometchat-message-composer__input-wrapper--with-attachment" : ""}`}>
        {isRecording ? (
          <CometChatMediaRecorder
            ref={mediaRecorderRef}
            onSubmitRecording={handleSendVoiceMessage}
            onCloseRecording={handleVoiceRecordingClose}
            autoRecording={true}
            inline={true}
          />
        ) : (
        <>
        <div
          onKeyUp={onKeyUp}
          onKeyDown={onKeyDown}
          contentEditable={
            isRecording ? false : checkPlainTextAvailability(false)
          }
          onMouseDown={handleMouseDown}
          onInput={onTextInputChange}
          onPaste={handleComposerPaste}
          className={`cometchat-message-composer__input ${
            parentMessageIdPropRef.current
              ? "cometchat-message-composer__input-thread"
              : ""
          } ${
            isMobileDevice() ? "cometchat-message-composer__input-mobile" : ""
          } ${createUniqueUUID} ${
            isRecording ? "cometchat-message-composer__input-disabled" : ""
          }`}
          data-placeholder={placeholderText}
          ref={textInputRef}
        ></div>
          <div
            className='cometchat-message-composer__buttons emoji'
            style={{
              display: "flex",
              padding: `0 ${getThemeVariable(
                "--cometchat-padding-2"
              )} 0 ${getThemeVariable("--cometchat-padding-2")}`,
              justifyContent: "space-between",
              alignItems: "center",
              alignSelf: "stretch",
              gap: getThemeVariable("--cometchat-padding-4"),
            }}
          >
          {getDefaultButtons()}
          </div>
        </>
        )}
        </div>
        <div
          className='cometchat-message-composer__buttons'
          style={{
            display: "flex",
            padding: `${getThemeVariable(
              "--cometchat-padding-2"
            )} ${getThemeVariable("--cometchat-padding-2")}`,
            justifyContent: "space-between",
            alignItems: "center",
            alignSelf: "stretch",
            gap: getThemeVariable("--cometchat-padding-4"),
          }}
        >
          {hideSendButton ? null : getMicOrSendButton()}
        </div>
      </div>
    );
  }
  /**
   * Returns a modal for creating a poll if the state indicates that 
   * the poll creation view should be shown. Returns null if the view 
   * is not currently active.
   */
  function getCreatePollModal(): JSX.Element | null {
    if (state.showPoll && createPollViewRef?.current) {
      return createPollViewRef.current;
    }

    return null;
  }

  // Hook to manage state and effects related to message composition, including
  // selection management, user interactions, text formatting, and mentions handling.
  useCometChatMessageComposer({
    currentSelectionForRegex,
    currentSelectionForRegexRange,
    setSelection,
    dispatch,
    textInputRef,
    mySetAddToMsgInputText,
    errorHandler,
    createPollViewRef,
    textFormatters,
    disableMentions,
    textFormatterArray,
    mentionsTextFormatterInstanceRef,
    setTextFormatters,
    CometChatUIKitLoginListener,
    group,
    user,
    userPropRef,
    groupPropRef,
    setShowListForMentions,
    searchMentions,
    mentionsFormatterInstanceId,
    setUsersRequestBuilder,
    setGroupMembersRequestBuilder,
    setUserMemberListType,
    getComposerId,
    pasteHtmlAtCaret,
    renderSanitizedHtml,
    parentMessageIdPropRef,
    emptyInputField,
    text: state.text,
    propsText: props.initialComposerText,
    getCurrentInput,
    isPartOfCurrentChatForUIEvent,
    textMessageToEdit:state.textMessageToEdit,
    getCurrentWindow,
    getCurrentDocument,
    onTextChange,
    messageToReplyRef
  });
  // Main rendering of the message composer component
  return (
    <>
      {getCreatePollModal()}
      <div className="cometchat" style={{height:"fit-content", width: "100%", position: "relative" }}>
        {showListForMentions && !disableMentions && (
          <div
            className='cometchat-mention-list'
            ref={userMemberWrapperRef}>
            <CometChatUserMemberWrapper
              userMemberListType={userMemberListType}
              onItemClick={defaultMentionsItemClickHandler}
              usersRequestBuilder={usersRequestBuilder}
              searchKeyword={mentionsSearchTerm}
              onEmpty={defaultOnEmptyForMentions}
              group={group}
              groupMemberRequestBuilder={groupMembersRequestBuilder}
              onError={defaultOnEmptyForMentions}
              showScrollbar={showScrollbar}
              disableMentionAll={disableMentionAll}
              mentionAllLabel={mentionAllLabel}
            />
          </div>
        )}
        <div
          key={getComposerId()?.group || getComposerId()?.user}
          className={`cometchat-message-composer ${!showScrollbar ? 'cometchat-message-composer-hide-scrollbar' : ''}`}
        >
          {getMediaFilePicker()}
            { state.showValidationError
              || state.showMentionsCountWarning
              || headerView
              || clipboardPreview
              || pendingAttachment
              || getTextMessageEditPreview()
              || getReplyMessagePreview()
              ? getHeaderView()
              : null}
          {getTextInput()}
        </div>
      </div></>
  );
}
