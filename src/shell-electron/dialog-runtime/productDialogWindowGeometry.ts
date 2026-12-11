import { screen, type BrowserWindow } from "electron";
import type { DialogContentSize } from "../../base-app/features/dialog-host/dialogContentSize";


export const trackProductDialogWindowGeometry = function(
    window: BrowserWindow,
    options: {
        authoredSize: DialogContentSize;
        savedSize: DialogContentSize;
        zoom: number;
        resizable: boolean;
        aspectTarget?: DialogContentSize;
    }
) {
    const { authoredSize, resizable, aspectTarget } = options;
    let size = options.savedSize;
    let zoom = options.zoom;
    let toolbarHeight = 0;
    let appliedToolbarHeight = 0;
    let [currentWidth, currentHeight] = window.getContentSize();
    let applyingSize = false;

    const rememberResize = function(): void {
        if (!resizable || applyingSize || window.isMaximized() || window.isFullScreen()) {
            return;
        }

        const [width, height] = window.getContentSize();

        // Keep the requested size when a zoom change clips it to the display.
        if (width !== currentWidth || height !== currentHeight) {
            size = {
                width: width === currentWidth
                    ? size.width
                    : Math.max(authoredSize.width, width / zoom),
                height: height === currentHeight
                    ? size.height
                    : Math.max(authoredSize.height, (height - appliedToolbarHeight) / zoom)
            };
            currentWidth = width;
            currentHeight = height;
        }
    };

    const fitWindow = function(): void {
        if (window.isMaximized() || window.isFullScreen()) {
            return;
        }

        const bounds = window.getBounds();
        const workArea = screen.getDisplayMatching(bounds).workArea;
        const [width, height] = window.getContentSize();
        const frameWidth = bounds.width - width;
        const frameHeight = bounds.height - height;
        const limitWidth = Math.max(1, workArea.width - frameWidth);
        const limitHeight = Math.max(1, workArea.height - frameHeight);
        const nextWidth = Math.min(Math.round(size.width * zoom), limitWidth);
        const nextHeight = Math.min(Math.round((size.height + toolbarHeight) * zoom), limitHeight);
        const top = Math.max(workArea.y, Math.min(bounds.y, workArea.y + limitHeight - nextHeight));
        const left = Math.max(workArea.x, Math.min(bounds.x, workArea.x + limitWidth - nextWidth));

        applyingSize = true;
        try {
            if (resizable) {
                window.setMinimumSize(
                    Math.min(Math.round(authoredSize.width * zoom), limitWidth) + frameWidth,
                    Math.min(Math.round((authoredSize.height + toolbarHeight) * zoom), limitHeight) + frameHeight
                );
                if (aspectTarget) {
                    window.setAspectRatio(aspectTarget.width / aspectTarget.height, {
                        width: Math.round((authoredSize.width - aspectTarget.width) * zoom),
                        height: Math.round((authoredSize.height - aspectTarget.height + toolbarHeight) * zoom)
                    });
                }
            }
            if (width !== nextWidth || height !== nextHeight) {
                window.setContentSize(nextWidth, nextHeight);
            }
            if (left !== bounds.x || top !== bounds.y) {
                window.setPosition(left, top);
            }
            [currentWidth, currentHeight] = window.getContentSize();
            appliedToolbarHeight = Math.max(
                0,
                Math.min(currentHeight, nextHeight) - Math.round(size.height * zoom)
            );
        }
        finally {
            applyingSize = false;
        }
    };

    fitWindow();
    window.on("resize", rememberResize);
    window.on("unmaximize", fitWindow);
    window.on("leave-full-screen", fitWindow);

    return {
        readSize: function(): DialogContentSize {
            rememberResize();
            return size;
        },
        setZoom: function(factor: number): void {
            if (factor !== zoom) {
                rememberResize();
                zoom = factor;
                fitWindow();
            }
        },
        setToolbarHeight: function(height: number): void {
            if (height !== toolbarHeight) {
                rememberResize();
                toolbarHeight = height;
                fitWindow();
            }
        }
    };
};
