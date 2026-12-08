import * as fs from "fs";
import * as path from "path";
import type { BrowserWindow, IpcMain } from "electron";
import type {
    RuntimeSessionManager,
    RuntimeSessionSnapshot
} from "../../runtime/provider-contract/runtimeProvider";
import type {
    PackageInstallDialogController
} from "../runtime/packageInstallDialogController";
import {
    createPackageInstallIpcController
} from "../runtime/packageInstallIpcController";
import { createRuntimeRestartController } from "./runtimeRestartController";


export interface RuntimeRestartCompositionOptions {
    finishProductStartup(snapshot: RuntimeSessionSnapshot): Promise<boolean>;
    ipcMain: IpcMain;
    runtimeSessionManager: RuntimeSessionManager;
    temporaryDirectory: string;
    packageInstallDialogController: PackageInstallDialogController;
    getMainWindow(): BrowserWindow | null;
    productId: string;
    invalidateDatasetPreview(): void;
    stopAuxiliaryProcesses(): Promise<void>;
    deferRuntimeSessionReady(): () => void;
    setRuntimeSession(snapshot: RuntimeSessionSnapshot): void;
    sendRuntimeSession(snapshot: RuntimeSessionSnapshot): void;
    refreshWorkspace(): Promise<unknown>;
    captureWorkspaceBaseline(source: string): Promise<void>;
}


export const registerRuntimeRestartComposition = function(
    options: RuntimeRestartCompositionOptions
): void {
    const controller = createRuntimeRestartController({
        runtimeSessionManager: options.runtimeSessionManager,
        finishProductStartup: options.finishProductStartup,
        // The native control socket can persist while the console waits for input.
        canPersistWorkspaceNow: () => true,
        createWorkspacePath: function(): string {
            return path.join(
                options.temporaryDirectory,
                `dialogforge-runtime-restart-${process.pid}-${Date.now()}.RData`
            );
        },
        removeWorkspaceFile: function(filePath): void {
            try {
                fs.rmSync(filePath, { force: true });
            } catch {}
        },
        invalidateDatasetPreview: options.invalidateDatasetPreview,
        stopAuxiliaryProcesses: options.stopAuxiliaryProcesses,
        deferRuntimeSessionReady: options.deferRuntimeSessionReady,
        setRuntimeSession: options.setRuntimeSession,
        sendRuntimeSession: options.sendRuntimeSession,
        refreshWorkspace: options.refreshWorkspace,
        captureWorkspaceBaseline: options.captureWorkspaceBaseline
    });

    createPackageInstallIpcController({
        ipcMain: options.ipcMain,
        dialogController: options.packageInstallDialogController,
        getMainWindow: options.getMainWindow,
        getProductId: function(): string {
            return options.productId;
        },
        restartRuntime: controller.restart
    });
};
