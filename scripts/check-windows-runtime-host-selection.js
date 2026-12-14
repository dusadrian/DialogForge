"use strict";

// Host selection is independent of the R installation used to build the package.
const assert = require("node:assert/strict");
const path = require("node:path");
const { resolveWindowsRConsoleHost } = require("../dist/src/runtime/providers/r/session/windowsRConsoleHost");

const root = path.resolve(__dirname, "../dist/r-runtime");
const expectedHost = path.join(root, "hosts/win32-x64/dialogforge-r-host.exe");
const helperRoot = path.join(root, "adapters");
const environment = {
    Path: "existing-directory", PATH: "duplicate-directory", R_HOME: "stale-home",
    DM_R_HOME: "C:/selected-R", DM_R_BIN: "C:/selected-R/bin/x64"
};

for (const version of ["4.5.3", "4.6.1", "4.6.2", "4.6.99"]) {
    const selected = resolveWindowsRConsoleHost({
        ...environment, DM_RUNTIME_NATIVE_ID: "x86_64-w64-mingw32-" + version,
        DM_R_VERSION: version
    }, helperRoot);
    assert.equal(selected.command, expectedHost);
    assert.equal(selected.env.R_HOME, "C:/selected-R");
    assert.equal(selected.env.PATH, "C:/selected-R/bin/x64;existing-directory");
    assert.equal(Object.hasOwn(selected.env, "Path"), false);
    assert.equal(environment.R_HOME, "stale-home");
}
for (const id of ["malformed", "i386-w64-mingw32-4.6.1", "x86_64-w64-mingw32-latest"]) {
    assert.throws(() => resolveWindowsRConsoleHost({ ...environment, DM_RUNTIME_NATIVE_ID: id }, helperRoot),
        /requires an x64 installation/);
}
assert.throws(() => resolveWindowsRConsoleHost({
    ...environment, DM_RUNTIME_NATIVE_ID: "x86_64-w64-mingw32-4.6.2"
}, path.join(root, "absent/adapters")), /missing from this app/);
console.log("Windows host selection contract passed; physical host acceptance is separate.");
