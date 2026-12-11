import * as path from "path";
import {
    BrowserWindow,
    type BrowserWindowConstructorOptions
} from "electron";
import {
    applySavedWindowState,
    wireWindowStatePersistence
} from "../windows/windowState";
import { readDialogContentSize } from "../../base-app/features/dialog-host/dialogContentSize";
import { trackProductDialogWindowGeometry } from "./productDialogWindowGeometry";
import type {
    ProductDialogWindowRegistry
} from "../../dialog-runtime/dialog-builder/productDialogWindowRegistry";
import type {
    ProductDialogSessionStore
} from "../../dialog-runtime/dialog-builder/productDialogSessionStore";
import {
    dialogRuntimeEventChannels
} from "../../dialog-runtime/dialogRuntimeIpc";
import type {
    ProductDialogDefinition
} from "../../dialog-runtime/dialog-builder/productDialogDefinition";
import {
    captureProductDialogWorkspaceTarget,
    createProductDialogWorkspaceDelivery,
    type ProductDialogWorkspaceDeliveryResult
} from "../../dialog-runtime/dialog-builder/productDialogWorkspaceDelivery";


export interface ProductDialogOpenReadiness {
    ok: boolean;
    error: string;
    status?: string;
}


export interface ProductDialogWindowControllerOptions<WorkspaceSource> {
    rootDir: string;
    productId: string;
    nativeWindowIconPath?: string;
    windows: ProductDialogWindowRegistry<BrowserWindow>;
    sessions: ProductDialogSessionStore;
    readDialog(dialogId: string): ProductDialogDefinition;
    readWorkspaceData(source?: WorkspaceSource): Promise<unknown>;
    readInitialWorkspaceData(source?: WorkspaceSource): Promise<unknown>;
    getActiveDatasetName(): string;
    getSessionScope?(): unknown;
    getParentWindow(): BrowserWindow | null;
    getZoomFactor(): number;
    trackWindowZoom(window: BrowserWindow, onZoom: (factor: number) => void): void;
    windowClosed(dialogId: string): void;
    prepareDialog?(
        dialogId: string,
        dialog: ProductDialogDefinition
    ): Promise<ProductDialogOpenReadiness>;
}


export interface ProductDialogWindowController<WorkspaceSource> {
    open(dialogId: string): BrowserWindow;
    setToolbarHeight(window: BrowserWindow, height: number): void;
    prepareOpen(dialogId: string): Promise<ProductDialogOpenReadiness>;
    refreshWorkspaceData(
        dialogId?: string,
        source?: WorkspaceSource
    ): Promise<ProductDialogWorkspaceDeliveryResult>;
    refreshLanguage(): Promise<void>;
}


/**
 * Size of the element that absorbs the growth, when the dialog declares one.
 * Preserving the window's own width-to-height ratio is not enough for a plot:
 * the fixed controls around it mean the two axes gain different amounts of
 * space, so the drawing keeps its shape while an ever wider gutter opens up
 * beside it. Feeding this size to setAspectRatio as the ratio, with the rest
 * of the layout declared as extra size, keeps the growing element itself at
 * its authored proportions instead.
 */
const readGrowingElementSize = function(
    runtimeDialog: ProductDialogDefinition
): { width: number; height: number } | null {
    const elements =
        runtimeDialog.elements
        && typeof runtimeDialog.elements === "object"
            ? runtimeDialog.elements
            : {};
    const growing = Object.values(elements).find(function(spec): boolean {
        return String(
            (spec as Record<string, unknown>)?.resizeWithDialog
        ) === "true";
    }) as Record<string, unknown> | undefined;

    if (!growing) {
        return null;
    }

    const width = Math.round(Number(growing.width));
    const height = Math.round(Number(growing.height));

    if (!Number.isFinite(width) || !Number.isFinite(height)) {
        return null;
    }

    if (width <= 0 || height <= 0) {
        return null;
    }

    return {
        width,
        height
    };
};


export const createProductDialogWindowController = function<WorkspaceSource>(
    options: ProductDialogWindowControllerOptions<WorkspaceSource>
): ProductDialogWindowController<WorkspaceSource> {
    const geometries = new WeakMap<BrowserWindow, ReturnType<typeof trackProductDialogWindowGeometry>>();
    const sendWorkspaceData = function(
        workspaceData: unknown,
        dialogId = ""
    ): void {
        if (dialogId) {
            const target = options.windows.get(dialogId);

            if (target) {
                target.webContents.send(
                    dialogRuntimeEventChannels.incomingData,
                    workspaceData
                );
            }

            return;
        }

        options.windows.forEachLive(function(_id, window): void {
            window.webContents.send(
                dialogRuntimeEventChannels.incomingData,
                workspaceData
            );
        });
    };
    const workspaceDelivery = createProductDialogWorkspaceDelivery({
        readWorkspaceData: options.readWorkspaceData,
        readInitialWorkspaceData: options.readInitialWorkspaceData,
        getActiveDatasetName: options.getActiveDatasetName,
        getSessionScope: options.getSessionScope,
        sendWorkspaceData
    });
    const refreshWorkspaceData = workspaceDelivery.refreshWorkspaceData;
    const prepareOpen = async function(
        dialogId: string
    ): Promise<ProductDialogOpenReadiness> {
        const runtimeDialog = options.readDialog(dialogId);

        if (!options.prepareDialog) {
            return {
                ok: true,
                error: ""
            };
        }

        return options.prepareDialog(dialogId, runtimeDialog);
    };
    const sendCreated = function(
        window: BrowserWindow,
        dialogId: string,
        runtimeDialog: ProductDialogDefinition,
        workspaceData: unknown
    ): void {
        if (window.isDestroyed()) {
            return;
        }

        const currentWorkspaceData = workspaceData;
        window.setTitle(String(
            runtimeDialog.properties?.title || dialogId
        ));
        window.webContents.send(dialogRuntimeEventChannels.created, {
            dialogID: dialogId,
            data: runtimeDialog,
            lastState: options.sessions.getState(dialogId),
            workspaceData: currentWorkspaceData
        });
    };
    const open = function(dialogId: string): BrowserWindow {
        const existing = options.windows.focusExisting(dialogId);

        if (existing) {
            return existing;
        }

        const runtimeDialog = options.readDialog(dialogId);
        const properties =
            runtimeDialog.properties
            && typeof runtimeDialog.properties === "object"
                ? runtimeDialog.properties
                : {};
        const authoredSize = readDialogContentSize(properties);
        const zoom = options.getZoomFactor();
        const resizable = properties.resizable === true;
        const preserveAspectRatio = properties.preserveAspectRatio === true;
        const settingsPath = path.join(
            options.rootDir,
            "products",
            options.productId,
            "settings/settings.json"
        );
        const windowKey =
            `${options.productId}.dialog.${dialogId}`;
        const parent = options.getParentWindow();
        const baseOptions: BrowserWindowConstructorOptions = {
            ...authoredSize,
            useContentSize: true,
            resizable,
            show: false,
            title: String(properties.title || dialogId),
            parent: parent && !parent.isDestroyed()
                ? parent
                : undefined,
            backgroundColor: "#ffffff",
            icon: options.nativeWindowIconPath || undefined,
            webPreferences: {
                zoomFactor: zoom,
                contextIsolation: false,
                nodeIntegration: true,
                preload: path.join(
                    options.rootDir,
                    "src/shell-electron/dialog-runtime/productDialogPreload.js"
                )
            }
        };
        const windowOptions = applySavedWindowState(
            settingsPath,
            windowKey,
            baseOptions,
            {
                persistSize: resizable
            }
        );
        const savedSize = {
            width: Math.max(authoredSize.width, windowOptions.width ?? authoredSize.width),
            height: Math.max(authoredSize.height, windowOptions.height ?? authoredSize.height)
        };
        // Create the native frame at its authored size so restoration can apply
        // the display limits before showing a zoomed or manually enlarged window.
        const window = new BrowserWindow({ ...windowOptions, ...authoredSize });
        const geometry = trackProductDialogWindowGeometry(window, {
            authoredSize,
            savedSize,
            zoom,
            resizable,
            aspectTarget: preserveAspectRatio
                ? readGrowingElementSize(runtimeDialog) || authoredSize
                : undefined
        });
        geometries.set(window, geometry);
        options.trackWindowZoom(window, geometry.setZoom);

        options.windows.register(dialogId, window);
        const isCurrentDialogTarget = captureProductDialogWorkspaceTarget(
            () => options.windows.get(dialogId)
        );
        wireWindowStatePersistence(
            window,
            settingsPath,
            windowKey,
            {
                persistSize: resizable,
                readSize: geometry.readSize
            }
        );
        window.setMenu(null);
        window.loadFile(path.join(
            options.rootDir,
            "src/base-app/pages/dialogBuilder.html"
        ));
        window.webContents.once("did-finish-load", function(): void {
            void workspaceDelivery.publishPreparedWorkspaceData(function(
                initialWorkspaceData
            ): void {
                sendCreated(
                    window,
                    dialogId,
                    runtimeDialog,
                    initialWorkspaceData
                );
            }, { isCurrent: isCurrentDialogTarget }).catch((error) => {
                console.error("Unable to prepare dialog workspace data.", error);
            });
        });
        window.once("ready-to-show", function(): void {
            if (!window.isDestroyed()) {
                window.show();
                void window.webContents.executeJavaScript(
                    "document.getElementById('paper')?.focus({ preventScroll: true });"
                );
            }
        });
        window.on("closed", function(): void {
            options.windowClosed(dialogId);
        });

        return window;
    };

    return {
        open,
        setToolbarHeight: function(window, height): void {
            geometries.get(window)?.setToolbarHeight(height);
        },
        prepareOpen,
        refreshWorkspaceData,
        refreshLanguage: async function(): Promise<void> {
            await workspaceDelivery.publishPreparedWorkspaceData((workspaceData) => {
                options.windows.forEachLive(function(dialogId, window): void {
                    sendCreated(
                        window,
                        dialogId,
                        options.readDialog(dialogId),
                        workspaceData
                    );
                });
            });
        }
    };
};
