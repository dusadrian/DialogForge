"use strict";

// Run the canonical cases against the delivered module. Only the third-party
// ALTREP fixture needs a compiler. A supplied fixture also works offline.
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { prepareNativeRSession } = require("../dist/src/runtime/providers/r/session/nativeRCompatibility");
const { createRHelpServer } = require("../dist/src/runtime/providers/r/help/rHelpServer");
const root = path.resolve(__dirname, "..");
const provider = "src/runtime/providers/r";
const windows = process.platform === "win32";

const check = async function(temporary) {
    const binary = process.env.DIALOGFORGE_R_BINARY || (windows ? "Rterm.exe" : "R");
    const { command, env } = await prepareNativeRSession(
        binary, process.env, path.join(root, "dist/r-runtime/adapters"),
        process.platform, path.join(root, "dist", provider, "r-sources")
    );
    console.log("Testing " + env.DM_RUNTIME_NATIVE_ID + " using " + env.DM_RUNTIME_NATIVE_LIBRARY);
    for (const name of ["TEST_INSPECTION", "TRANSPORT", "OUTPUT"]) {
        delete env["DIALOGFORGE_" + name + "_LIBRARY"];
    }
    const options = { cwd: root, env, stdio: "inherit", windowsHide: true, timeout: 120000 };
    if (!env.DIALOGFORGE_ALTREP_PROBE_DLL) {
        const source = "altrepprobe.c";
        fs.copyFileSync(path.join(root, provider, "native/dialogforgeruntime/tests", source),
            path.join(temporary, source));
        const compiler = windows ? path.join(env.DM_R_BIN, "R.exe") : binary;
        execFileSync(compiler, ["CMD", "SHLIB", source], { ...options, cwd: temporary });
        env.DIALOGFORGE_ALTREP_PROBE_DLL = path.join(temporary, windows ? "altrepprobe.dll" : "altrepprobe.so");
        fs.copyFileSync(path.join(__dirname, "console-observation.c"), path.join(temporary, "observation.c"));
        execFileSync(compiler, ["CMD", "SHLIB", "observation.c"], { ...options, cwd: temporary });
        env.DIALOGFORGE_STORAGE_PROBE_DLL = path.join(temporary, windows ? "observation.dll" : "observation.so");
    }
    const cases = fs.readdirSync(__dirname).filter(name => /^check-.*\.R$/.test(name)).sort();
    for (const script of cases) {
        console.log(script);
        execFileSync(command, ["--vanilla", "--slave", "--file=" + path.join(__dirname, script)], options);
    }
    env.DIALOGFORGE_R_BINARY = command;
    execFileSync(process.execPath, ["scripts/check-native-console-input.js"], options);
    if (windows) {
        env.DIALOGFORGE_BUILD_R = binary;
        execFileSync(process.execPath, ["scripts/check-windows-console-host.js"], options);
    }
    const help = createRHelpServer({
        findRScriptBinary: async () => { throw Error("Help rediscovered a different R"); }
    });
    const installation = { home: env.DM_R_HOME, binaryDirectory: env.DM_R_BIN, version: env.DM_R_VERSION };
    try {
        help.useInstallation(installation);
        const url = await help.createUrl("/library/base/html/mean.html");
        const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (!response.ok || !(await response.text()).includes("mean")) {
            throw Error("Selected R Help did not return the mean documentation");
        }
        const ownsPage = help.captureOwner();
        help.useInstallation({ ...installation, version: "0.0.0" });
        if (ownsPage()) {
            throw Error("A previous R installation still owns Help");
        }
        await require("node:assert/strict").rejects(help.start(), /exited before reporting a port/);
        console.log("Help matched the session installation and rejected a version mismatch.");
    } finally {
        await help.stop();
    }
    console.log(cases.length + " R cases and physical console input passed on " + env.DM_RUNTIME_NATIVE_ID);
};

const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "installed-r-"));
check(temporary).finally(() => fs.rmSync(temporary, { recursive: true, force: true })).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
