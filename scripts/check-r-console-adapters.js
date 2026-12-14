"use strict";

const assert = require("node:assert/strict");
const { execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { checkAdapters, stageAdapters } = require("./r-console-adapters");
const { consoleTarget, prepareNativeRSession } = require("../dist/src/runtime/providers/r/session/nativeRCompatibility");

const root = path.resolve(__dirname, "..");
const provider = "src/runtime/providers/r";
const wrappers = provider + "/native/dialogforgeruntime/R";
const source = path.join(root, "dist", provider, "r-sources");

const checkRediscovery = async function(output) {
    // Unix fixtures model an upgraded framework and a switched "current" link.
    if (process.platform === "win32") {
        return;
    }

    const { findLatestInstalledRBinary } = require("../dist/src/runtime/providers/r/session/rBinaryDiscovery");
    const install = function(name, version) {
        const folder = path.join(output, name);
        fs.mkdirSync(folder, { recursive: true });
        const file = path.join(folder, "R");
        fs.writeFileSync(file, "#!/bin/sh\necho 'R version " + version + "'\n", { mode: 0o755 });
        return file;
    };

    const original = install("framework", "4.5.3");
    const other = install("other", "4.6.1");
    const link = path.join(output, "R");
    fs.symlinkSync(original, link);
    const options = { R_BINARY: link, R_BIN: other };
    const select = () => findLatestInstalledRBinary("R", options);
    assert.equal(await select(), other);
    install("framework", "4.6.2");
    assert.equal(await select(), link, "Rediscover an upgrade at the same path");
    fs.unlinkSync(link);
    fs.symlinkSync(install("older", "4.5.0"), link);
    assert.equal(await select(), other, "Rediscover a retargeted symlink");
    assert.equal(await findLatestInstalledRBinary("R", {
        ...options, DIALOGFORGE_R_BINARY: link
    }), link, "Explicit application selection takes precedence over ambient R paths");
};

const check = async function(output) {
    await checkRediscovery(output);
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
    const names = fs.readdirSync(directory);
    assert.equal(names.length, 3);
    // Exercise the core with neither physical interface in its directory.
    const core = names.find(name => name.startsWith("dialogforgeruntime."));
    const isolated = path.join(output, core);
    fs.copyFileSync(path.join(directory, core), isolated);
    const testCore = [
        'dll <- dyn.load(Sys.getenv("DF_ISOLATED_CORE"), local=TRUE, now=TRUE)',
        'ops <- getDLLRegisteredRoutines(dll)[[".Call"]]',
        'stopifnot(length(ops)==8L, !dll[["dynamicLookup"]])',
        'x <- 42L',
        'stopifnot(identical(.Call(ops$df_binding_info, globalenv(), "x")$value, 42L))'
    ].join("; ");
    execFileSync(binary, ["--vanilla", "--slave", "-e", testCore], {
        env: { ...process.env, DF_ISOLATED_CORE: isolated }, timeout: 15000
    });
    for (const name of names) {
        const file = path.join(directory, name);
        fs.appendFileSync(file, "tampered");
        assert.throws(() => checkAdapters(root, output), /Unexpected change/);
        fs.unlinkSync(file);
        await assert.rejects(prepare(), /missing the .* console adapter/);
        stageAdapters(root, output);
    }
    fs.appendFileSync(path.join(output, wrappers, "bounded-input.R"), "# changed");
    assert.throws(() => checkAdapters(root, output), /source differs/);
    console.log("Standalone console adapter selection and delivery passed for " + env.DM_RUNTIME_NATIVE_ID);
};

const output = fs.mkdtempSync(path.join(os.tmpdir(), "console-adapters-"));
check(output).finally(() => fs.rmSync(output, { recursive: true, force: true })).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
