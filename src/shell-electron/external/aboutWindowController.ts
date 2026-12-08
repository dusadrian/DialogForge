import { screen, type BrowserWindow } from "electron";


import type { AboutWindowPayload } from "../../base-app/features/about/aboutPayload";
export type { AboutWindowPayload } from "../../base-app/features/about/aboutPayload";


export interface AboutWindowControllerOptions {
    createWindow(title: string): BrowserWindow;
    pagePath: string;
    hideMenuBar: boolean;
}


export interface AboutWindowController {
    getWindow(): BrowserWindow | null;
    open(payload: AboutWindowPayload): BrowserWindow;
    refresh(payload: AboutWindowPayload): void;
}


const aboutHeightChannel = "about:content-height";


const renderScript = function(payload: AboutWindowPayload): string {
    return `
        window.renderDialogForgeAbout(${JSON.stringify(payload)});
    `;
};


export const createAboutWindowController = function(
    options: AboutWindowControllerOptions
): AboutWindowController {
    let win: BrowserWindow | null = null;
    let ready = false;
    let pendingPayload: AboutWindowPayload | null = null;

    const render = function(payload: AboutWindowPayload): void {
        if (!win || win.isDestroyed()) {
            return;
        }

        win.setTitle(payload.title);
        void win.webContents.executeJavaScript(
            renderScript(payload),
            true
        ).catch(() => {});
    };
    const open = function(payload: AboutWindowPayload): BrowserWindow {
        pendingPayload = payload;

        if (win && !win.isDestroyed()) {
            win.focus();

            if (ready) {
                pendingPayload = null;
                render(payload);
            }

            return win;
        }

        const nextWindow = options.createWindow(payload.title);
        win = nextWindow;
        ready = false;

        if (options.hideMenuBar) {
            nextWindow.removeMenu();
            nextWindow.setMenuBarVisibility(false);
        }

        nextWindow.on("closed", () => {
            if (win === nextWindow) {
                win = null;
                ready = false;
                pendingPayload = null;
            }
        });
        let firstFit = true;
        nextWindow.webContents.ipc.on(aboutHeightChannel, (event, height: number) => {
            if (event.senderFrame !== nextWindow.webContents.mainFrame || !Number.isFinite(height) || height <= 0) {
                return;
            }
            const bounds = nextWindow.getBounds();
            const [width, currentHeight] = nextWindow.getContentSize();
            const workArea = screen.getDisplayMatching(bounds).workArea;
            const chromeHeight = bounds.height - currentHeight;
            const nextHeight = Math.min(Math.ceil(height * nextWindow.webContents.getZoomFactor()),
                workArea.height - chromeHeight);
            if (nextHeight !== currentHeight) {
                nextWindow.setContentSize(width, nextHeight);
            }
            if (firstFit) {
                firstFit = false;
                nextWindow.center();
                nextWindow.show();
            }
            else if (bounds.y + nextHeight + chromeHeight > workArea.y + workArea.height) {
                nextWindow.setPosition(bounds.x, workArea.y + workArea.height - nextHeight - chromeHeight);
            }
        });
        nextWindow.webContents.once("did-finish-load", () => {
            if (win !== nextWindow || nextWindow.isDestroyed()) {
                return;
            }

            ready = true;
            const queuedPayload = pendingPayload;
            pendingPayload = null;

            if (queuedPayload) {
                render(queuedPayload);
            }
            void nextWindow.webContents.executeJavaScript(`
                window.observeDialogForgeAboutHeight(height =>
                    require("electron").ipcRenderer.send(${JSON.stringify(aboutHeightChannel)}, height)
                )
            `).catch(error => {
                if (!nextWindow.isDestroyed()) {
                    console.error("Could not fit the About window.", error);
                    nextWindow.show();
                }
            });
        });
        void nextWindow.loadFile(options.pagePath);

        return nextWindow;
    };

    return {
        getWindow: function(): BrowserWindow | null {
            return win && !win.isDestroyed() ? win : null;
        },
        open,
        refresh: function(payload): void {
            pendingPayload = payload;

            if (ready) {
                pendingPayload = null;
                render(payload);
            }
        }
    };
};
