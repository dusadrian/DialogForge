"use strict";

const assert = require("node:assert/strict");
const {
    createMainStartupController
} = require("../dist/src/base-app/features/main-window/mainStartupController");
const { createConsoleSessionState } = require("../dist/src/console/services/consoleSessionState");
const { createConsoleRuntimeSessionController } = require("../dist/src/console/renderer/consoleRuntimeSessionController");


const runtimeSession = function (status) {
    return {
        providerId: "r",
        status,
        connection: "runtime-control",
        message: `Runtime is ${status}.`
    };
};


const compositionWithSession = function (session) {
    return {
        runtime: {
            id: "r",
            capabilities: []
        },
        runtimeSession: session,
        productSettings: {
            runtimeStartup: {
                autoStart: true,
                providerId: "r"
            }
        }
    };
};


const createBindings = function (composition, authoritativeSession, calls) {
    const noop = function () {};

    return {
        getComposition: async function () {
            return composition;
        },
        applyComposition: async function () {},
        readPersistedWorkspacePaneVisible: async function () {
            return false;
        },
        setWorkspacePaneVisible: async function () {},
        initializeWorkspacePane: noop,
        readApplicationSettings: async function () {
            return {};
        },
        readActiveDataset: async function () {
            return {
                status: "none",
                providerId: "r",
                objectName: "",
                message: "No active dataset."
            };
        },
        refreshConsoleWorkingDirectory: async function () {},
        initializeConsoleFlow: noop,
        bindMainUi: noop,
        bindRuntimeSessionEvents: function () {
            calls.push("events-bound");
        },
        readRuntimeSession: async function () {
            calls.push("session-read");
            return authoritativeSession;
        },
        refreshWorkspace: async function () {},
        initializeVisibleCommandEditor: async function () {},
        focusVisibleCommandInput: noop,
        markReady: () => calls.push("window-ready"),
        startRuntimeSession: async function () {
            calls.push("startup-requested");
            return runtimeSession("ready");
        },
        setBootStage: noop,
        renderMenu: noop,
        renderProductInfo: noop,
        renderProductSettings: noop,
        renderApplicationSettings: noop,
        applyApplicationSettings: noop,
        renderCapabilities: noop,
        renderRuntimeSession: function (session) {
            calls.push(`session-rendered:${session.status}`);
        },
        renderConsoleStatus: function (session) {
            calls.push(`console-rendered:${session.status}`);
        },
        renderRuntimeEvents: noop,
        renderPrompts: noop,
        renderFeatures: noop,
        renderProductCapabilities: noop,
        renderStartupTasks: noop,
        applyMainTranslations: noop,
        renderActiveDataset: noop,
        refreshProductConsoleStateChips: async function () {},
        renderDatasetEditorSelection: noop
    };
};


const verifyAuthoritativeReadyStateReplacesCompositionHint = async function () {
    const calls = [];
    const composition = compositionWithSession(runtimeSession("starting"));
    const controller = createMainStartupController(
        createBindings(composition, runtimeSession("ready"), calls)
    );

    await controller.start();

    assert.ok(calls.indexOf("events-bound") < calls.indexOf("session-read"));
    assert.ok(calls.includes("session-rendered:starting"));
    assert.ok(calls.includes("session-rendered:ready"));
    assert.ok(calls.includes("console-rendered:ready"));
    assert.equal(calls.filter(call => call === "startup-requested").length, 1,
        "An attached runtime still needs the shared product startup tasks.");
    assert.ok(calls.indexOf("console-rendered:ready") < calls.indexOf("startup-requested"));
    assert.ok(calls.indexOf("startup-requested") < calls.indexOf("window-ready"));
};

const verifyPromptWaitsForProductStartup = async function () {
    let session = runtimeSession("ready");
    let startupPending = false;
    let finishTasks;
    let finishStop;
    const consoleState = createConsoleSessionState(() => session.status, () => startupPending);
    const phases = [];
    consoleState.onDidSessionPhase(phase => phases.push(phase));
    const controller = createConsoleRuntimeSessionController({
        getSession: () => session,
        runStartupTasks: () => new Promise(resolve => { finishTasks = resolve; }),
        stopRuntime: () => new Promise(resolve => { finishStop = resolve; }),
        applySession: snapshot => { session = snapshot; },
        refreshRuntimeEvents() {},
        refreshPrompts() {},
        onStartupPendingChange(pending) {
            startupPending = pending;
            consoleState.notifySessionPhase();
        }
    });

    const startup = controller.start();
    assert.equal(controller.start(), startup);
    await Promise.resolve();
    assert.equal(consoleState.getSessionPhase(), "starting");
    finishTasks();
    await startup;
    assert.deepEqual(phases, ["ready", "starting", "ready"]);

    const nextStartup = controller.start();
    await Promise.resolve();
    const stop = controller.stop();
    finishTasks();
    assert.equal((await nextStartup).status, "stopped",
        "A retired task must not return its old ready snapshot.");
    assert.equal(consoleState.getSessionPhase(), "starting");
    finishStop(runtimeSession("stopped"));
    await stop;
    assert.equal(consoleState.getSessionPhase(), "stopped");
};


const verifyExistingStartupStillCompletesProductStartup = async function () {
    const calls = [];
    const composition = compositionWithSession(runtimeSession("not-started"));
    const controller = createMainStartupController(
        createBindings(composition, runtimeSession("starting"), calls)
    );

    await controller.start();

    assert.equal(calls.filter(call => call === "startup-requested").length, 1,
        "The session controller owns joining an existing start and completing its tasks.");
};


const verifyStartupFocus = async function () {
    const frame = global.requestAnimationFrame;
    const previousDocument = global.document;
    try {
        for (const interaction of ["pointerdown", "keydown", null]) {
            global.document = new EventTarget();
            let focusCount = 0;
            const bindings = createBindings(
                compositionWithSession(runtimeSession("ready")), runtimeSession("ready"), []
            );
            bindings.focusVisibleCommandInput = () => { focusCount++; };
            global.requestAnimationFrame = function(callback) {
                if (interaction) {
                    global.document.dispatchEvent(new Event(interaction));
                }
                callback();
                return 0;
            };
            await createMainStartupController(bindings).start();
            assert.equal(focusCount, interaction ? 1 : 4,
                "Late startup focus must yield to user input: " + interaction);
        }
    } finally {
        global.requestAnimationFrame = frame;
        if (previousDocument === undefined) {
            delete global.document;
        } else {
            global.document = previousDocument;
        }
    }
};

const main = async function () {
    const originalRequestAnimationFrame = global.requestAnimationFrame;
    const originalSetTimeout = global.setTimeout;

    global.requestAnimationFrame = function (callback) {
        callback();
        return 0;
    };
    global.setTimeout = function (callback, milliseconds) {
        if (milliseconds >= 30000) {
            return originalSetTimeout(callback, milliseconds);
        }
        callback();
        return 0;
    };

    try {
        await verifyAuthoritativeReadyStateReplacesCompositionHint();
        await verifyExistingStartupStillCompletesProductStartup();
        await verifyPromptWaitsForProductStartup();
        await verifyStartupFocus();
    }
    finally {
        global.requestAnimationFrame = originalRequestAnimationFrame;
        global.setTimeout = originalSetTimeout;
    }
};


main().catch(function (error) {
    console.error(error);
    process.exitCode = 1;
});
