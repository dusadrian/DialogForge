import type {
    CompletionModel
} from "../terminal/completionTypes";
import type {
    BuildContextualHelpRequest,
    ConsoleHelpTopicRequest,
    ParseConsoleHelpCommand
} from "../terminal/contextualHelp";
import type {
    ConsoleSessionState
} from "../services/consoleSessionState";
import { createConsoleTranscriptService } from "../services/consoleTranscriptService";
import { createConsoleFlowView } from "../views/consoleFlowView";
import { createConsoleRequestInputView } from "../views/requestInputView";
import { createTerminalConsoleEditorInputView } from "../views/terminalEditorInputView";
import type {
    ConsoleEditorSettings
} from "../consoleTypography";

type ConsoleTranscriptService = ReturnType<
    typeof createConsoleTranscriptService
>;
type ConsoleFlowView = ReturnType<typeof createConsoleFlowView>;
type ConsoleRequestInputView = ReturnType<
    typeof createConsoleRequestInputView
>;
type ConsoleEditorInputView = ReturnType<
    typeof createTerminalConsoleEditorInputView
>;

interface ConsoleInputHost extends HTMLElement {
    dialogForgeConsoleInputView?: ConsoleEditorInputView;
}

export interface ConsoleSurfaceOptions {
    document: Document;
    session: ConsoleSessionState;
    completionModel: CompletionModel;
    getHistory: () => string[];
    submitRequestReply: (
        reply: string,
        request: { activityId: string; promptId?: string }
    ) => Promise<void>;
    isCodeFragmentComplete: (
        code: string
    ) => Promise<"complete" | "incomplete" | "invalid" | "unknown">;
    executeCode: (
        code: string
    ) => Promise<"ok" | "incomplete" | void>;
    interruptExecution: () => Promise<void>;
    recordHelpCommand?: (code: string) => void;
    buildContextualHelpRequest?: BuildContextualHelpRequest;
    parseHelpCommand?: ParseConsoleHelpCommand;
    readClipboardText?: () => Promise<string> | string;
    showHelpTopic: (request: ConsoleHelpTopicRequest) => void;
    writeClipboardText: (text: string) => Promise<void> | void;
}

export interface ConsoleSurface {
    initializeFlow: () => void;
    initializeInput: () => Promise<void>;
    isInputReady: () => boolean;
    getTranscript: () => ConsoleTranscriptService | null;
    getText: () => string;
    setText: (value: string) => void;
    focus: () => void;
    clear: () => void;
    retireRuntimeExecution: () => void;
    resize: () => void;
    setSettings: (settings: ConsoleEditorSettings) => void;
    scrollToBottom: () => boolean;
    historyPrevious: () => boolean;
    historyNext: () => boolean;
}

const elementById = function(
    document: Document,
    id: string
): HTMLElement {
    const element = document.getElementById(id);

    if (!element) {
        throw new Error("Missing console surface element: " + id);
    }

    return element;
};

export const createConsoleSurface = function(
    options: ConsoleSurfaceOptions
): ConsoleSurface {
    let transcript: ConsoleTranscriptService | null = null;
    let flow: ConsoleFlowView | null = null;
    let requestInput: ConsoleRequestInputView | null = null;
    let commandInput: ConsoleEditorInputView | null = null;
    let currentSettings: ConsoleEditorSettings = {};
    let inputReady = false;
    let activePromptId = "";

    const commandHost = function(): ConsoleInputHost {
        return elementById(
            options.document,
            "visibleCommandInput"
        ) as ConsoleInputHost;
    };

    const focus = function(): void {
        if (commandInput) {
            commandInput.focus();
            return;
        }

        commandHost().focus();
    };

    const initializeFlow = function(): void {
        if (flow) {
            return;
        }

        transcript = createConsoleTranscriptService({
            submitRequestReply: options.submitRequestReply
        });
        flow = createConsoleFlowView({
            consoleService: transcript,
            focusCommandInput: focus,
            focusRequestInput: function() {
                requestInput?.focus?.();
            },
            readClipboardText: options.readClipboardText,
            pasteIntoCommandInput: function(text): void {
                if (
                    !commandInput
                    || options.session.getSessionPhase() !== "ready"
                    || options.session.isRuntimeBusy()
                ) {
                    return;
                }

                commandInput.focus();
                commandInput.insertText(text);
            },
            writeClipboardText: options.writeClipboardText
        });
        flow.mount(elementById(options.document, "consoleTerminal"));

        requestInput = createConsoleRequestInputView({
            replyToRequest: async function(value: string) {
                return await transcript?.replyToPrompt?.(value) || false;
            },
            interruptExecution: options.interruptExecution
        });
        requestInput.mount(flow.getRequestInputHost?.());

        transcript.subscribe(function(): void {
            const activeRequest = transcript?.getActiveRequest?.() || null;
            const nextPromptId = String(activeRequest?.promptId || "");

            if (!nextPromptId) {
                const returningToCommandPrompt = Boolean(activePromptId);
                activePromptId = "";
                requestInput?.setPasswordMode?.(false);

                if (returningToCommandPrompt) {
                    requestAnimationFrame(function(): void {
                        commandInput?.focus?.();
                    });
                }

                return;
            }

            if (nextPromptId === activePromptId) {
                return;
            }

            activePromptId = nextPromptId;
            requestInput?.setPasswordMode?.(
                Boolean(activeRequest?.password)
            );
            requestInput?.clear?.();
            flow?.scrollToBottom?.();

            requestAnimationFrame(function(): void {
                requestInput?.focus?.();
            });
        });
    };

    const initializeInput = async function(): Promise<void> {
        if (inputReady) {
            return;
        }

        initializeFlow();
        const inputHost = flow?.getInputHost?.() as HTMLElement | null;

        if (!inputHost) {
            throw new Error("Console editor input view is not loaded.");
        }

        commandInput = createTerminalConsoleEditorInputView({
            reportSubmissionFailure(message) {
                transcript?.recordRuntimeMessageStream({ name: "stderr", origin: "console", text: message + "\n" });
            },
            isCodeFragmentComplete: options.isCodeFragmentComplete,
            executeCode: options.executeCode,
            getPromptState: function() {
                return options.session.getPromptState();
            },
            onDidPromptState: options.session.onDidPromptState,
            getSessionPhase: options.session.getSessionPhase,
            onDidSessionPhase: options.session.onDidSessionPhase,
            getRuntimeBusy: options.session.isRuntimeBusy,
            onDidRuntimeBusy: options.session.onDidRuntimeBusy,
            getHistory: options.getHistory,
            getCompletionModel: function() {
                return options.completionModel;
            },
            interruptExecution: options.interruptExecution,
            readClipboardText: options.readClipboardText,
            buildContextualHelpRequest: options.buildContextualHelpRequest,
            parseHelpCommand: options.parseHelpCommand,
            showHelpTopic: options.showHelpTopic,
            scrollToPrompt: function(): void {
                flow?.scrollToBottom?.();
            },
            recordHelpCommand: function(code: string): void {
                options.recordHelpCommand?.(code);
                transcript?.recordBlankInput?.(code);
            },
            recordBlankInput: function(code: string): void {
                transcript?.recordBlankInput?.(code);
            }
        });
        commandInput.setSettings(currentSettings);
        commandInput.mount(inputHost);
        commandHost().dialogForgeConsoleInputView = commandInput;

        inputReady = true;
        options.document.body.classList.add("consoleMonacoReady");
    };

    return {
        initializeFlow,
        initializeInput,
        isInputReady: function(): boolean {
            return inputReady;
        },
        getTranscript: function(): ConsoleTranscriptService | null {
            return transcript;
        },
        getText: function(): string {
            if (commandInput) {
                return String(commandInput.getText() || "");
            }

            return String(commandHost().textContent || "");
        },
        setText: function(value: string): void {
            const text = String(value || "")
                .replace(/\r\n/g, "\n")
                .replace(/\r/g, "\n");

            if (commandInput) {
                commandInput.setText(text);
                return;
            }

            commandHost().textContent = text;
        },
        focus,
        clear: function(): void {
            transcript?.clear?.();
        },
        retireRuntimeExecution: function(): void {
            requestInput?.retire();
            commandInput?.retireSubmission();
            transcript?.retireRuntimeActivities();
        },
        resize: function(): void {},
        setSettings: function(settings: ConsoleEditorSettings): void {
            currentSettings = Object.assign({}, settings);
            commandInput?.setSettings(settings);
            flow?.setTypography(settings);
        },
        scrollToBottom: function(): boolean {
            if (!flow) {
                return false;
            }

            flow.scrollToBottom();
            return true;
        },
        historyPrevious: function(): boolean {
            if (!commandInput) {
                return false;
            }

            commandInput.historyPrevious();
            return true;
        },
        historyNext: function(): boolean {
            if (!commandInput) {
                return false;
            }

            commandInput.historyNext();
            return true;
        }
    };
};
