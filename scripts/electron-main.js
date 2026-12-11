"use strict";

const fs = require("fs");
const path = require("path");
const electron = require("electron");
const composeApplicationModule = require("../src/base-app/bootstrap/composeApplication");
const productResolver = require("../src/base-app/bootstrap/productResolver");
const applicationEvents = require("../src/base-app/bootstrap/applicationEvents");
const consoleHistorySettingsStoreModule = require("../src/console/services/consoleHistorySettingsStore");
const consoleHistoryIpcController = require("../src/shell-electron/console/consoleHistoryIpcController");
const importFileControllerModule = require("../src/runtime/tabular-data/importFileController");
const importFileIpcController = require("../src/shell-electron/runtime/importFileIpcController");
const externalCallIpcController = require("../src/shell-electron/dialog-runtime/externalCallIpcController");
const productDialogRuntimeComposition = require("../src/shell-electron/dialog-runtime/productDialogRuntimeComposition");
const productDialogCompositionModule = require("../src/shell-electron/dialog-runtime/productDialogComposition");
const datasetEditorWarmCacheModule = require("../src/dataset-editor/datasetEditorWarmCache");
const datasetEditorCompositionModule = require("../src/shell-electron/dataset-editor/datasetEditorComposition");
const datasetEditorSettingsModule = require("../src/dataset-editor/datasetEditorSettings");
const datasetViewerReadIpcController = require("../src/shell-electron/dataset-editor/datasetViewerReadIpcController");
const scriptEditorCompositionModule = require("../src/shell-electron/script-editor/scriptEditorComposition");
const liveScriptRendezvousModule = require("../src/script-editor/collaboration/liveScriptRendezvous");
const shellFileDialogControllerModule = require("../src/shell-electron/filesystem/shellFileDialogController");
const shellFileDialogIpcController = require("../src/shell-electron/filesystem/shellFileDialogIpcController");
const plotDownloadControllerModule = require("../src/shell-electron/external/plotDownloadController");
const externalWindowCompositionModule = require("../src/shell-electron/external/externalWindowComposition");
const mainWindowCompositionModule = require("../src/shell-electron/windows/mainWindowComposition");
const workspacePaneWindowComposition = require("../src/shell-electron/windows/workspacePaneWindowComposition");
const applicationShellIpcComposition = require("../src/shell-electron/windows/applicationShellIpcComposition");
const runtimeLifecycleCompositionModule = require("../src/shell-electron/lifecycle/runtimeLifecycleComposition");
const electronApplicationLifecycle = require("../src/shell-electron/lifecycle/electronApplicationLifecycle");
const workspaceQuitDialogControllerModule = require("../src/shell-electron/lifecycle/workspaceQuitDialogController");
const runtimeRecoveryDialogControllerModule = require("../src/shell-electron/lifecycle/runtimeRecoveryDialogController");
const runtimeRestartComposition = require("../src/shell-electron/lifecycle/runtimeRestartComposition");
const runtimeIpcCompositionModule = require("../src/shell-electron/runtime/runtimeIpcComposition");
const { runApplicationStartupTasks } = require("../src/runtime/session/runtimeStartupStage");
const runtimeSessionCompositionModule = require("../src/shell-electron/runtime/runtimeSessionComposition");
const { createDialogFilterStateDelivery } = require("../src/dialog-runtime/custom-js/dialogStateCallRouter");
const { createActiveDatasetStateChipReader } = require("../src/base-app/features/workspace-pane/activeDatasetStateChips");
const { readSelectedWorkspaceDatasetName, readWorkspaceActiveDatasetScope } = require("../src/runtime/workspace/workspaceActiveDatasetDelivery");
const electronSmokeRunner = require("../src/shell-electron/smoke/electronSmokeRunner");
const rHelpServerModule = require("../src/runtime/providers/r/help/rHelpServer");
const rHelpPageProxyModule = require("../src/runtime/providers/r/help/rHelpPageProxy");
const nodeResourceClientModule = require("../src/core/host/nodeResourceClient");
const packageInstallDialogControllerModule = require("../src/shell-electron/runtime/packageInstallDialogController");
const rPackageCompatibilityModule = require("../src/runtime/providers/r/dependencies/rPackageCompatibility");
const electronUpdateServiceModule = require("../src/shell-electron/updater/electronUpdateService");
const settingsStorage = require("../src/shell-electron/settings/settingsStorage");
const applicationSupportWindowCompositionModule = require("../src/shell-electron/windows/applicationSupportWindowComposition");
const args = process.argv.slice(2);


/**
 * Read the last occurrence of a named command-line option from Electron's
 * argv. Environment variables handle packaged product selection separately.
 *
 * @param {string} name
 * @param {string} fallback
 * @returns {string}
 */
const readOption = function (name, fallback) {
    for (let index = args.length - 2; index >= 0; index -= 1) {
        if (args[index] === "--" + name && args[index + 1]) {
            return args[index + 1];
        }
    }
    return fallback;
};
const rootDir = path.resolve(__dirname, "..");
const productPathArg = readOption("product-path", "")
    || String(process.env.DIALOGFORGE_PRODUCT_PATH || "").trim();
const requestedProduct = readOption("product", "") || "base";
const runtime = readOption("runtime", "r");
const requestedLocale = readOption("locale", "");
const developerToolsEnabled = args.includes("--devtools");
const electronSmokeMode = process.env.DIALOGFORGE_ELECTRON_SMOKE === "1";
const electronSmokeTarget = String(process.env.DIALOGFORGE_ELECTRON_SMOKE_TARGET || "console").trim();
let packageInstallSmokePrompt = null;
const testUserDataPath = String(process.env.DIALOGFORGE_TEST_USER_DATA_PATH || "").trim();
if (testUserDataPath) {
    electron.app.setPath("userData", testUserDataPath);
}
let location;
try {
    location = productResolver.resolveProductLocation(rootDir, requestedProduct, productPathArg);
}
catch (error) {
    console.error("Startup Error:", error.message);
    electron.dialog.showErrorBox("Startup Error", error.message);
    electron.app.quit();
    process.exit(1);
}
const product = location.id;
process.env.DIALOGFORGE_PRODUCT_COMPILED_ROOT =
    String(location.compiledRootPath || location.rootPath || "").trim();
const settingsStoragePaths = function () {
    return {
        systemSettingsPath: location.settingsPath,
        userSettingsPath: path.join(electron.app.getPath("userData"), "settings.json")
    };
};
const initialSettings = settingsStorage.readEffectiveSettings(settingsStoragePaths());
const readRuntimeSettings = function (providerId) {
    const settings = settingsStorage.readEffectiveSettings(settingsStoragePaths());
    const locations = settings.runtimeLocations
        && typeof settings.runtimeLocations === "object"
        ? settings.runtimeLocations
        : {};
    const detection = settings.runtimeDetectionAtStartup
        && typeof settings.runtimeDetectionAtStartup === "object"
        ? settings.runtimeDetectionAtStartup
        : {};
    const location = String(locations[providerId] || "").trim();
    const automatic = Object.prototype.hasOwnProperty.call(
        detection,
        providerId
    )
        ? detection[providerId] !== false
        : !location;

    return {
        automatic,
        location
    };
};
let locale = requestedLocale
    || String(initialSettings.defaultLanguage
        || initialSettings.languageNS
        || "en_US");
const composition = composeApplicationModule.composeApplication({
    rootDir,
    location,
    runtime,
    persistedRuntimeProvider: initialSettings.runtimeStartup
        ? initialSettings.runtimeStartup.providerId
        : "",
    hostKind: "electron",
    locale
});


/**
 * Recompose locale-owned application state without replacing the long-lived
 * runtime/session objects.
 *
 * @param {string} nextLocale
 */
const applyLocale = function (nextLocale) {
    const localizedComposition = composeApplicationModule.composeApplication({
        rootDir,
        location,
        runtime,
        persistedRuntimeProvider: initialSettings.runtimeStartup
            ? initialSettings.runtimeStartup.providerId
            : "",
        hostKind: "electron",
        locale: nextLocale
    });
    locale = localizedComposition.locale;
    composition.locale = localizedComposition.locale;
    composition.i18n = localizedComposition.i18n;
    composition.features = localizedComposition.features;
    composition.productCapabilities =
        localizedComposition.productCapabilities;
    composition.productAbout = localizedComposition.productAbout;
    composition.startupTasks = localizedComposition.startupTasks;
    composition.menu = localizedComposition.menu;
    try {
        void productDialogComposition.windowController.refreshLanguage();
    }
    catch { }
};
process.env.DIALOGFORGE_PRODUCT = product;
process.env.DIALOGFORGE_ROOT = composition.rootDir;
const rHelpServer = rHelpServerModule.createRHelpServer({
    readRuntimeLocation: function () {
        return readRuntimeSettings("r").location;
    },
    readRuntimeDetectionAtStartup: function () {
        return readRuntimeSettings("r").automatic;
    }
});
const resourceClient = nodeResourceClientModule.createNodeResourceClient();
const rHelpPageProxy = rHelpPageProxyModule.createRHelpPageProxy({
    rewriteUrl: rHelpServer.rewriteUrl,
    captureOwner: rHelpServer.captureOwner,
    resourceClient
});
let runtimeSessionManager;
let mainWindow = null;
let runtimeLifecycleComposition;
let productDialogComposition;
let datasetEditorComposition;
let installApplicationMenu = function () { };
const mainWindowMinWidth = 800;
const mainWindowMinHeight = 600;
const plotDownloadController = plotDownloadControllerModule.createPlotDownloadController({
    resourceClient
});
let externalWindowComposition;
let scriptEditorComposition;
const runtimeBootLogPath = "/tmp/dialogforge-runtime-boot.log";
const appendRuntimeBootLog = function (message) {
    try {
        fs.appendFileSync(runtimeBootLogPath, `${new Date().toISOString()} pid=${process.pid} ${message}\n`);
    }
    catch { }
};


/**
 * @returns {Promise<string[]>}
 */
const listDatasetEditorDatasetNames = async function () {
    const workspace = await runtimeSessionManager.listWorkspaceObjects();
    return workspace.objects.filter((object) => {
        return object.capabilities.includes("tabular.read");
    }).map((object) => {
        return object.name;
    });
};
const workspacePaneWindowController = workspacePaneWindowComposition.createWorkspacePaneWindowComposition({
    ipcMain: electron.ipcMain,
    screen: electron.screen,
    minimumWidth: mainWindowMinWidth,
    readSettings: function () {
        return settingsStorage.readEffectiveSettings(settingsStoragePaths());
    },
    writeSettings: function (settings) {
        settingsStorage.writeUserSettings(settingsStoragePaths(), settings);
    }
});
const userDialogsDirectory = function () {
    return path.join(electron.app.getPath("userData"), "dialogs");
};
const datasetEditorSettings = datasetEditorSettingsModule.createDatasetEditorSettings({
    readSettings: function () {
        return settingsStorage.readEffectiveSettings(settingsStoragePaths());
    },
    writeSettings: function (settings) {
        settingsStorage.writeUserSettings(settingsStoragePaths(), settings);
    }
});
const readDatasetEditorVariableColumnWidths = datasetEditorSettings.readVariableColumnWidths;
const writeDatasetEditorVariableColumnWidths = datasetEditorSettings.writeVariableColumnWidths;
const datasetEditorUiCommandVisibility = datasetEditorSettings.uiCommandVisibility;
const uiActionCommandVisibility = datasetEditorSettings.uiCommandVisibility;
const consoleHistorySettingsStore = consoleHistorySettingsStoreModule.createConsoleHistorySettingsStore({
    defaultProductId: product,
    defaultRuntimeId: runtime,
    readSettings: function () {
        return settingsStorage.readEffectiveSettings(settingsStoragePaths());
    },
    writeSettings: function (settings) {
        settingsStorage.writeUserSettings(settingsStoragePaths(), settings);
    }
});
consoleHistoryIpcController.createConsoleHistoryIpcController({
    ipcMain: electron.ipcMain,
    historyStore: consoleHistorySettingsStore
});
const deliverDialogFilterState = createDialogFilterStateDelivery({
    readFilterState: (dataset) => readDialogFilterState(dataset),
    getSessionScope: () => readWorkspaceActiveDatasetScope(runtimeSessionManager?.getWorkspaceSnapshot()),
    refreshDialogs: async () => productDialogComposition?.windowController.refreshWorkspaceData(
        "", runtimeSessionManager.getWorkspaceSnapshot()
    ),
    publishFilterState: (payload) => sendToAllWindows("filterStateChanged", payload),
    reportWarning: (message) => sendTranscriptEvents([{
        type: "output", commandKind: "visible", source: "dialog-state.filter",
        text: "", createdAt: new Date().toISOString(),
        message: `Warning: ${message}\n`, streamName: "stderr"
    }])
});
const runtimeSessionBootstrap = runtimeSessionCompositionModule.createRuntimeSessionComposition({
    location,
    composition,
    runtimeId: runtime,
    productId: product,
    readRuntimeLocation: function () {
        return readRuntimeSettings(composition.runtime.id).location;
    },
    readRuntimeDetectionAtStartup: function () {
        return readRuntimeSettings(composition.runtime.id).automatic;
    },
    forwardTranscriptEvents: function (events) {
        sendTranscriptEvents(events);
    },
    retireRuntimeResources: function () {
        externalWindowComposition?.plotViewerController.retireResources();
    },
    onFilterStateChanged: deliverDialogFilterState,
    onConsoleStateChanged: async function (dataset) {
        await activeDatasetStateChipReader.refresh(dataset);
    },
    handleUnexpectedExit: function (details) {
        void handleUnexpectedRuntimeExit(details);
    }
});
runtimeSessionManager = runtimeSessionBootstrap.runtimeSessionManager;
const dialogExternalCallHost = runtimeSessionBootstrap.dialogExternalCallHost;
const readDialogFilterState = runtimeSessionBootstrap.readFilterState;
const readConsoleStateChips = runtimeSessionBootstrap.readConsoleStateChips;
const activeDatasetStateChipReader = createActiveDatasetStateChipReader({
    getActiveDatasetName: () => readSelectedWorkspaceDatasetName(runtimeSessionManager.getActiveDataset()),
    getSessionScope: () => readWorkspaceActiveDatasetScope(runtimeSessionManager.getWorkspaceSnapshot()),
    getSelectionRevision: () => runtimeSessionManager.getActiveDataset().selectionRevision,
    read: readConsoleStateChips,
    publish: function (snapshot) {
        sendToAllWindows(applicationEvents.applicationEventChannels.productConsoleStateChips, snapshot);
    }
});
const shouldPublishConsoleStateChips = runtimeSessionBootstrap.shouldPublishConsoleStateChips;
const datasetEditorWarmCache = datasetEditorWarmCacheModule.createDatasetEditorWarmCache(runtimeSessionManager);
const importFileController = importFileControllerModule.createImportFileController({
    executeRuntimeMethod: function (request) {
        return runtimeSessionManager.executeRuntimeMethod(request);
    }
});
importFileIpcController.createImportFileIpcController({
    ipcMain: electron.ipcMain,
    importFileController
});
const invalidateInitialDatasetPreview = datasetEditorWarmCache.invalidate;
const readInitialDatasetPreview = datasetEditorWarmCache.readPreview;
const readInitialVariableMetadataBatch = datasetEditorWarmCache.readVariableMetadata;
const warmInitialDatasetPreview = datasetEditorWarmCache.warmPreview;
const warmInitialVariableMetadata = datasetEditorWarmCache.warmVariableMetadata;
datasetViewerReadIpcController.createDatasetViewerReadIpcController({
    ipcMain: electron.ipcMain,
    runtimeSessionManager,
    readInitialDatasetPreview,
    readInitialVariableMetadataBatch,
    getFilterState: function (objectName) {
        return readDialogFilterState(objectName);
    }
});
composition.runtimeSession = runtimeSessionManager.getSnapshot();
const captureWorkspaceBaseline = async function (source) {
    await runtimeLifecycleComposition.captureWorkspaceBaseline(source);
};
const handleUnexpectedRuntimeExit = async function (details) {
    await runtimeLifecycleComposition.handleUnexpectedRuntimeExit(details);
};
const autoStartRuntime = async function () {
    await runtimeLifecycleComposition.autoStartRuntime();
};
const sendToAllWindows = function (channel, payload) {
    electron.BrowserWindow.getAllWindows().forEach((win) => {
        if (win.isDestroyed() || win.webContents.isDestroyed()) {
            return;
        }

        try {
            win.webContents.send(channel, payload);
        }
        catch (error) {
            if (!win.isDestroyed() && !win.webContents.isDestroyed()) {
                throw error;
            }
        }
    });
};
externalCallIpcController.createDialogExternalCallIpcController({
    ipcMain: electron.ipcMain,
    host: dialogExternalCallHost,
    shouldPublishConsoleStateChips,
    readConsoleStateChips,
    refreshConsoleStateChips: (dataset) => activeDatasetStateChipReader.refresh(dataset)
});
const sendMenuCommand = function (command) {
    if (mainWindowZoomController.handleMenuCommand(command)) {
        return;
    }
    if (command.command === "app.showSettings") {
        createSettingsWindow();
        return;
    }
    if (command.command === "app.showProductInfo") {
        createAboutWindow();
        return;
    }
    if (command.command === "app.showDialogRuntimeRequirements") {
        createDialogRuntimeRequirementsWindow();
        return;
    }
    sendToAllWindows(applicationEvents.applicationEventChannels.menuCommand, command);
};
const runtimeHelpEventDelivery = require("../src/runtime/help/runtimeHelpEventDelivery")
    .createRuntimeHelpEventDelivery({
        getRuntime: () => runtimeSessionManager,
        requests: {
            begin: () => externalWindowComposition.helpRequests.begin(),
            retire: () => externalWindowComposition.helpRequests.retire()
        },
        openPage: (path, isCurrent) => externalWindowComposition.openRHelpPage(path, isCurrent),
        reportError: (error) => console.error(error)
    });
const runtimeIpcComposition = runtimeIpcCompositionModule.createRuntimeIpcComposition({
    ipcMain: electron.ipcMain,
    clipboard: electron.clipboard,
    runtimeSessionManager,
    datasetWarmCache: datasetEditorWarmCache,
    datasetEditorUiCommandVisibility,
    setRuntimeSessionSnapshot: function (snapshot) {
        composition.runtimeSession = snapshot;
    },
    captureWorkspaceBaseline,
    scriptEditorSessionState: function (channel, payload) {
        scriptEditorComposition.windowController.send(channel, payload);
    },
    refreshProductDialogWorkspaceData: function (snapshot) {
        return productDialogComposition.windowController
            .refreshWorkspaceData("", snapshot);
    },
    hasDatasetEditorWindow: function () {
        return Boolean(datasetEditorComposition.windowController.getWindow());
    },
    sendDatasetEditor: function (channel, payload) {
        datasetEditorComposition.windowController.send(channel, payload);
    },
    presentRuntimeEvents: function (snapshot) {
        runtimeHelpEventDelivery.present(snapshot);
        externalWindowComposition.plotViewerController
            .presentRuntimeEvents(snapshot);
    },
    reportError: function (error) {
        console.error(error instanceof Error ? error.stack : String(error));
    }
});
const { sendRuntimeSession, sendTranscriptEvents, refreshWorkspaceAndBroadcast, sendActiveDataset, broadcastRuntimeEvents, executeVisibleCommandReceiptAndBroadcast } = runtimeIpcComposition;
const translateCompositionText = function (key, values = {}) {
    let text = String(composition.i18n[key] || key);
    Object.entries(values).forEach(([name, value]) => {
        text = text.replaceAll(`{${name}}`, value);
    });
    return text;
};
const shellFileDialogController = shellFileDialogControllerModule.createShellFileDialogController({
    dialog: electron.dialog,
    translate: translateCompositionText
});
shellFileDialogIpcController.createShellFileDialogIpcController({
    ipcMain: electron.ipcMain,
    fileDialogController: shellFileDialogController
});
const productDialogRuntime = productDialogRuntimeComposition.registerProductDialogRuntimeComposition({
    ipcMain: electron.ipcMain,
    runtimeSessionManager,
    productId: product,
    packageRequirements: composition.productSettings.rPackageRequirements,
    openImportFile: function () {
        return shellFileDialogController.openImportFile();
    },
    previewImportFile: function (input) {
        return importFileController.previewFile(input || {});
    },
    getUiCommandVisibility: uiActionCommandVisibility,
    executeVisibleCommandReceiptAndBroadcast,
    sendTranscriptEvents,
    invalidateDatasetPreview: invalidateInitialDatasetPreview,
    refreshWorkspaceAndBroadcast,
    broadcastRuntimeEvents,
    reportError: function (error) {
        console.error(error instanceof Error ? error.stack : String(error));
    }
});
const finishProductStartup = async function (snapshot) {
    if (snapshot.status !== "ready") {
        return false;
    }
    const isCurrent = function () {
        const current = runtimeSessionManager.getSnapshot();
        return current.status === "ready" && current.lifecycleGeneration === snapshot.lifecycleGeneration;
    };
    await runApplicationStartupTasks({
        tasks: composition.startupTasks, session: snapshot, isCurrent,
        execute: request => runtimeSessionManager.executeStartupTask(request)
    });
    return isCurrent();
};
const ensureRuntimeReadyForScriptEditor = async function () {
    const snapshot = await runtimeSessionManager.start();
    return finishProductStartup(snapshot);
};
let mainWindowCloseApprovedForQuit = false;
const mainWindowComposition = mainWindowCompositionModule.createMainWindowComposition({
    rootDir: composition.rootDir,
    productId: product,
    settingsPath: location.settingsPath,
    title: composition.windowTitle,
    nativeWindowIconPath: composition.nativeWindowIconPath || undefined,
    minimumWidth: mainWindowMinWidth,
    minimumHeight: mainWindowMinHeight,
    openDeveloperTools: developerToolsEnabled,
    appendBootLog: appendRuntimeBootLog,
    showOnReady: function () {
        return !electronSmokeMode || electronSmokeTarget === "workspace-pane";
    },
    readSettings: function () {
        return settingsStorage.readEffectiveSettings(settingsStoragePaths());
    },
    writeSettings: function (settings) {
        settingsStorage.writeUserSettings(settingsStoragePaths(), settings);
    },
    workspacePaneWindowController,
    canCloseWindow: function () {
        return electronSmokeMode || mainWindowCloseApprovedForQuit;
    },
    requestCloseQuit: function () {
        electron.app.quit();
    }
});
const mainWindowZoomController = mainWindowComposition.zoomController;
const createMainWindow = mainWindowComposition.createWindow;
const packageInstallDialog = electronSmokeMode
    && electronSmokeTarget === "package-update-menu"
    ? {
        showMessageBox: async function (...args) {
            const messageOptions = args[args.length - 1] || {};
            packageInstallSmokePrompt = {
                title: String(messageOptions.title || ""),
                message: String(messageOptions.message || ""),
                detail: String(messageOptions.detail || ""),
                buttons: Array.isArray(messageOptions.buttons)
                    ? messageOptions.buttons.map(String)
                    : []
            };

            return {
                response: 0,
                checkboxChecked: false
            };
        }
    }
    : electron.dialog;
const packageInstallDialogController = packageInstallDialogControllerModule.createPackageInstallDialogController({
    dialog: packageInstallDialog,
    translate: translateCompositionText
});
const workspaceQuitDialogController = workspaceQuitDialogControllerModule.createWorkspaceQuitDialogController({
    dialog: electron.dialog,
    translate: translateCompositionText
});
const runtimeRecoveryDialogController = runtimeRecoveryDialogControllerModule.createRuntimeRecoveryDialogController({
    dialog: electron.dialog,
    productName: composition.product.name
});
const productAutoUpdateEnabled = function () {
    const policy = composition.product.autoUpdate || {};
    const updateNotificationsEnabled = initialSettings.notifyUpdates !== false;

    return updateNotificationsEnabled
        && Boolean(policy.url || (policy.releaseRepository && policy.releaseTag));
};
const electronUpdateService = electronUpdateServiceModule.createElectronUpdateService({
    app: electron.app,
    dialog: electron.dialog,
    productName: composition.product.name,
    enabled: productAutoUpdateEnabled(),
    smokeMode: electronSmokeMode,
    getMainWindow: function () {
        return mainWindow;
    },
    onDownloadProgress: function (state) {
        sendToAllWindows(
            applicationEvents.applicationEventChannels.updateDownloadProgress,
            state
        );
    },
    reportError: function (error) {
        console.error(error instanceof Error ? error.stack : String(error));
    }
});
runtimeLifecycleComposition = runtimeLifecycleCompositionModule.createRuntimeLifecycleComposition({
    runtimeSessionManager,
    composition,
    productId: product,
    runtimeId: runtime,
    appendBootLog: appendRuntimeBootLog,
    sendRuntimeSession,
    chooseRecoveryAction: runtimeRecoveryDialogController.chooseRecoveryAction,
    refreshWorkspaceAndBroadcast,
    getScriptEditor: function () {
        return {
            getWindow: scriptEditorComposition.windowController.getWindow,
            isDirty: scriptEditorComposition.isDirty,
            isRendererReady: scriptEditorComposition.isRendererReady,
            requestSaveForClose: scriptEditorComposition.requestSaveForClose,
            saveDirtyContent: scriptEditorComposition.saveDirtyContent,
            allowClose: scriptEditorComposition.allowClose
        };
    },
    getMainWindow: function () {
        return mainWindow;
    },
    chooseWorkspaceQuitAction: workspaceQuitDialogController.chooseWorkspaceQuitAction,
    showWorkspaceSaveFailure: workspaceQuitDialogController.showWorkspaceSaveFailure,
    stopCollaboration: function () {
        return scriptEditorComposition.shutdownCollaboration();
    },
    stopAuxiliaryProcesses: function () {
        return rHelpServer.stop();
    },
    beforeResumeQuit: function () {
        mainWindowCloseApprovedForQuit = true;
    },
    quitApp: function () {
        electron.app.quit();
    }
});
const applicationSupportWindows = applicationSupportWindowCompositionModule.createApplicationSupportWindowComposition({
    app: electron.app,
    ipcMain: electron.ipcMain,
    dialog: electron.dialog,
    composition,
    productId: product,
    settingsPath: location.settingsPath,
    localePath: location.i18nPath,
    nativeWindowIconPath: composition.nativeWindowIconPath || undefined,
    userDialogsDirectory,
    getMainWindow: function () {
        return mainWindow;
    },
    readSettings: function () {
        return settingsStorage.readEffectiveSettings(settingsStoragePaths());
    },
    writeSettings: function (settings) {
        settingsStorage.writeUserSettings(settingsStoragePaths(), settings);
    },
    sendMenuCommand,
    sendToAllWindows,
    applyLocale,
    translate: translateCompositionText
});
installApplicationMenu = applicationSupportWindows.installApplicationMenu;
const createSettingsWindow = applicationSupportWindows.createSettingsWindow;
const createDialogRuntimeRequirementsWindow = applicationSupportWindows.createDialogRuntimeRequirementsWindow;
const createMenuCustomizationWindow = applicationSupportWindows.createMenuCustomizationWindow;
const createAboutWindow = applicationSupportWindows.createAboutWindow;
const findDialogDefinitionForMenu = applicationSupportWindows.findDialogDefinition;
const findProductDialogDefinition = function (dialogId) {
    const registered = composition.productDialogs.find((dialogDefinition) => {
        return dialogDefinition.id === dialogId;
    });
    const definition = registered || findDialogDefinitionForMenu(dialogId);
    if (!definition) {
        return definition;
    }
    const settings = settingsStorage.readEffectiveSettings(settingsStoragePaths());
    const requirements = settings.dialogRuntimeRequirements
        && typeof settings.dialogRuntimeRequirements === "object"
        ? settings.dialogRuntimeRequirements[dialogId]
        : null;
    const configuredPackages = requirements
        && typeof requirements === "object"
        && Array.isArray(requirements.rPackages)
        ? requirements.rPackages
        : [];
    const rPackages = rPackageCompatibilityModule.mergeRPackageRequirements(
        Array.isArray(definition.rPackages) ? definition.rPackages : [],
        rPackageCompatibilityModule.normalizeRPackageRequirementsAtIngestion(
            configuredPackages
        )
    );

    return Object.assign({}, definition, {
        rPackages
    });
};
productDialogComposition = productDialogCompositionModule.createProductDialogComposition({
    ipcMain: electron.ipcMain,
    rootDir: composition.rootDir,
    productId: product,
    productRootPath: composition.location.rootPath,
    nativeWindowIconPath: composition.nativeWindowIconPath || undefined,
    runtimeSessionManager,
    findDefinition: findProductDialogDefinition,
    getZoomFactor: mainWindowZoomController.getZoomFactor,
    trackWindowZoom: mainWindowZoomController.trackWindowZoom,
    getParentWindow: function () {
        return mainWindow;
    },
    publishCommand: function (command) {
        if (mainWindow && !mainWindow.isDestroyed()) {
            mainWindow.webContents.send(applicationEvents.applicationEventChannels.dialogCommandPreview, command);
        }
    },
    getLocale: function () {
        return locale;
    },
    prepareDialog: function (dialogId, dialog) {
        return productDialogRuntime.prepareDialog(dialogId, dialog);
    }
});
const productDialogWindowController = productDialogComposition.windowController;
externalWindowComposition = externalWindowCompositionModule.createExternalWindowComposition({
    ipcMain: electron.ipcMain,
    shell: electron.shell,
    dialog: electron.dialog,
    clipboard: electron.clipboard,
    downloadsPath: electron.app.getPath("downloads"),
    rootDir: composition.rootDir,
    productId: product,
    settingsPath: location.settingsPath,
    nativeWindowIconPath: composition.nativeWindowIconPath || undefined,
    showOnOpen: !electronSmokeMode,
    getZoomFactor: function () {
        return mainWindowZoomController.getZoomFactor();
    },
    plotDownloadController,
    runtimeSessionManager,
    startHelpServer: function () {
        return rHelpServer.start();
    },
    executeVisibleCommand: executeVisibleCommandReceiptAndBroadcast,
    fetchHelpPage: function (value) {
        return rHelpPageProxy.fetchPage(value);
    }
});
const createDevDiagnosticsWindow = externalWindowComposition.createDevDiagnosticsWindow;
scriptEditorComposition = scriptEditorCompositionModule.createScriptEditorComposition({
    ipcMain: electron.ipcMain,
    rootDir: composition.rootDir,
    productId: product,
    settingsPath: location.settingsPath,
    userDataPath: electron.app.getPath("userData"),
    liveScriptEnabled: !/^(?:0|false|off)$/i.test(String(
        process.env.DIALOGFORGE_LIVE_SCRIPT_ENABLED || "true"
    ).trim()),
    liveScriptRendezvousUrl: String(
        process.env.DIALOGFORGE_LIVE_SCRIPT_RENDEZVOUS_URL
            || liveScriptRendezvousModule.defaultLiveScriptRendezvousUrl
    ).trim(),
    liveScriptBrowserJoinUrl: String(
        process.env.DIALOGFORGE_LIVE_SCRIPT_BROWSER_URL || ""
    ).trim(),
    title: translateCompositionText("Script editor"),
    nativeWindowIconPath: composition.nativeWindowIconPath || undefined,
    pagePath: path.join(composition.rootDir, "src/base-app/pages/scriptEditor.html"),
    showOnOpen: !electronSmokeMode,
    getZoomFactor: function () {
        return mainWindowZoomController.getZoomFactor();
    },
    readTerminalSettings: function () {
        const settings = settingsStorage.readEffectiveSettings(settingsStoragePaths());
        return settings.terminalSettings || {};
    },
    getLocale: function () {
        return locale;
    },
    getI18n: function () {
        return composition.i18n;
    },
    runtimeSessionManager,
    ensureRuntimeReady: ensureRuntimeReadyForScriptEditor,
    executeVisibleCommand: executeVisibleCommandReceiptAndBroadcast
});
const scriptEditorWindowController = scriptEditorComposition.windowController;
const openScriptEditorWindow = scriptEditorComposition.openWindow;
const insertCodeInScriptEditor = scriptEditorComposition.insertCode;
const openScriptFilePathInScriptEditor = scriptEditorComposition.openFilePath;
datasetEditorComposition = datasetEditorCompositionModule.createDatasetEditorComposition({
    ipcMain: electron.ipcMain,
    rootDir: composition.rootDir,
    productId: product,
    settingsPath: location.settingsPath,
    translate: translateCompositionText,
    nativeWindowIconPath: composition.nativeWindowIconPath || undefined,
    pagePath: path.join(composition.rootDir, "src/base-app/pages/datasetEditor.html"),
    showOnOpen: !electronSmokeMode,
    getZoomFactor: function () {
        return mainWindowZoomController.getZoomFactor();
    },
    getLocale: function () {
        return locale;
    },
    getI18n: function () {
        return composition.i18n;
    },
    readVariableColumnWidths: readDatasetEditorVariableColumnWidths,
    readShowAttributesColumn: function () {
        return settingsStorage.readEffectiveSettings(settingsStoragePaths())
            .showAttributesColumn === true;
    },
    readTerminalSettings: function () {
        return settingsStorage.readEffectiveSettings(settingsStoragePaths())
            .terminalSettings || {};
    },
    listDatasetNames: listDatasetEditorDatasetNames,
    runtimeSessionManager,
    writeVariableColumnWidths: writeDatasetEditorVariableColumnWidths,
    uiCommandVisibility: datasetEditorUiCommandVisibility,
    executeVisibleCommand: executeVisibleCommandReceiptAndBroadcast,
    refreshWorkspaceAndBroadcast,
    broadcastRuntimeEvents,
    sendActiveDataset,
    warmInitialDatasetPreview,
    warmInitialVariableMetadata,
    reportError: function (error) {
        console.error(error instanceof Error ? error.stack : String(error));
    }
});
const datasetEditorWindowController = datasetEditorComposition.windowController;
const openDatasetEditorWindow = datasetEditorComposition.open;
applicationShellIpcComposition.registerApplicationShellIpc({
    ipcMain: electron.ipcMain,
    getComposition: function () {
        return composition;
    },
    openDevDiagnostics: createDevDiagnosticsWindow,
    showDevDiagnostics: !electronSmokeMode
});
runtimeRestartComposition.registerRuntimeRestartComposition({
    finishProductStartup,
    ipcMain: electron.ipcMain,
    runtimeSessionManager,
    temporaryDirectory: electron.app.getPath("temp"),
    packageInstallDialogController,
    getMainWindow: function () {
        return mainWindow;
    },
    productId: product,
    invalidateDatasetPreview: invalidateInitialDatasetPreview,
    setRuntimeSession: function (snapshot) {
        composition.runtimeSession = snapshot;
    },
    sendRuntimeSession,
    refreshWorkspace: refreshWorkspaceAndBroadcast,
    deferRuntimeSessionReady: runtimeIpcComposition.deferRuntimeSessionReady,
    captureWorkspaceBaseline
});
electronApplicationLifecycle.bindElectronApplicationLifecycle({
    app: electron.app,
    smokeMode: electronSmokeMode,
    initializeZoom: mainWindowZoomController.initialize,
    bindWindowZoom: mainWindowZoomController.bindShortcuts,
    installApplicationMenu,
    createMainWindow,
    setMainWindow: function (win) {
        mainWindow = win;
    },
    autoStartRuntime,
    checkForUpdates: electronUpdateService.checkForUpdates,
    runSmoke: function (win) {
        return electronSmokeRunner.runElectronSmoke({
            win,
            product,
            runtime,
            target: electronSmokeTarget,
            getHelpWindow: externalWindowComposition.getHelpWindow,
            openHelpTopic: externalWindowComposition.openHelpTopic,
            getScriptEditorWindow: scriptEditorComposition.windowController.getWindow,
            insertScriptEditorCode: function (code) {
                return scriptEditorComposition.insertCode(code);
            },
            startRuntimeSession: async function () {
                if (runtimeSessionManager.getSnapshot().status !== "ready") {
                    await runtimeSessionManager.start();
                }

                for (let attempt = 0; attempt < 350; attempt += 1) {
                    const snapshot = runtimeSessionManager.getSnapshot();

                    if (snapshot.status === "ready") {
                        return snapshot;
                    }
                    if (snapshot.status === "error" || snapshot.status === "failed") {
                        throw new Error(snapshot.message || "R runtime failed to start.");
                    }

                    await new Promise((resolve) => {
                        setTimeout(resolve, 100);
                    });
                }

                throw new Error("R runtime did not become ready for smoke: "
                    + JSON.stringify(runtimeSessionManager.getSnapshot()));
            },
            readPackageInstallSmokePrompt: function () {
                return packageInstallSmokePrompt;
            }
        });
    },
    stopRuntime: async function () {
        await runtimeSessionManager.stop();
    },
    stopCollaboration: function () {
        return scriptEditorComposition.shutdownCollaboration();
    },
    preloadDatasetEditor: function () {
        return datasetEditorComposition.windowController.ensureLoaded();
    },
    appendBootLog: appendRuntimeBootLog,
    requestApplicationQuit: runtimeLifecycleComposition.requestApplicationQuit,
    runtimeQuitController: runtimeLifecycleComposition.runtimeQuitController,
    stopHelpServer: rHelpServer.stop,
    reportError: function (error) {
        console.error(error instanceof Error ? error.stack : String(error));
    }
});
