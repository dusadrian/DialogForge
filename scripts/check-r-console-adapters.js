"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { checkAdapters, stageAdapters } = require("./r-console-adapters");
const { consoleTarget, prepareNativeRSession } = require("../dist/src/runtime/providers/r/session/nativeRCompatibility");

const root = path.resolve(__dirname, "..");
const provider = "src/runtime/providers/r";
const wrappers = provider + "/native/dialogforgeruntime/R";
const source = path.join(root, "dist", provider, "r-sources");

const check = async function(output) {
    assert.equal(consoleTarget("darwin", "x86_64-apple-darwin20"), "darwin-x64");
    assert.equal(consoleTarget("linux", "aarch64-unknown-linux-gnu"), "linux-arm64");
    assert.throws(() => consoleTarget("darwin", "x86_64-w64-mingw32"), /No console adapter/);
    assert.throws(() => checkAdapters(root, output, "windows", "arm64"), /No R console adapter/);
    fs.cpSync(path.join(root, wrappers), path.join(output, wrappers), { recursive: true });
    stageAdapters(root, output);

    require("./windows-r-host-artifact").stageWindowsRHost(root, output);
    const adapters = path.join(output, "r-runtime/adapters");
    const binary = process.env.DIALOGFORGE_R_BINARY || (process.platform === "win32" ? "Rterm.exe" : "R");
    const prepare = () => prepareNativeRSession(binary, {
        ...process.env, R_HOME: path.join(output, "wrong-home")
    }, adapters, process.platform, source);
    const { env } = await prepare();
    const directory = env.DM_RUNTIME_NATIVE_LIBRARY;
    assert.equal(path.dirname(directory), adapters);
    assert.ok(!directory.includes(env.DM_R_VERSION));
    const file = path.join(directory, fs.readdirSync(directory)[0]);
    fs.appendFileSync(file, "tampered");
    assert.throws(() => checkAdapters(root, output), /Unexpected change/);
    fs.unlinkSync(file);
    await assert.rejects(prepare(), /missing the .* console adapter/);
    stageAdapters(root, output);
    fs.appendFileSync(path.join(output, wrappers, "bounded-input.R"), "# changed");
    assert.throws(() => checkAdapters(root, output), /source differs/);
    console.log("Standalone console adapter selection and delivery passed for " + env.DM_RUNTIME_NATIVE_ID);
};

const output = fs.mkdtempSync(path.join(os.tmpdir(), "console-adapters-"));
check(output).finally(() => fs.rmSync(output, { recursive: true, force: true })).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
