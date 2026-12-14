"use strict";

const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { setTimeout: pause } = require("node:timers/promises");
const path = require("node:path");
const { prepareNativeRSession } = require("../dist/src/runtime/providers/r/session/nativeRCompatibility");

const observe = async function(binary, args, env, action) {
    const child = spawn(binary, args, { env, windowsHide: true, stdio: "pipe" });
    const closed = once(child, "close");
    let output = "";
    let errors = "";
    child.stdout.on("data", bytes => { output += String(bytes); });
    child.stderr.on("data", bytes => { errors += String(bytes); });
    const wait = async function(marker) {
        const deadline = Date.now() + 15000;
        while (!output.includes(marker)) {
            if (child.exitCode !== null || Date.now() >= deadline) {
                throw Error("Missing " + marker + ": " + output + errors);
            }
            await pause(20);
        }
    };
    try {
        return await action(child, wait, () => [output, errors], closed);
    } finally {
        if (child.exitCode === null && child.signalCode === null) {
            child.kill();
        }
        await closed;
    }
};

const stock = function(binary, mode) {
    return observe(binary, ["--ess", "--quiet", "--vanilla"], { ...process.env, DF_READ: mode },
        async function(child, wait, transcript) {
            // Same command, echoed bytes and private-control traffic in both cases.
            child.stdin.write('local({cat("begin", "case", sep=""); flush.console(); '
                + 'if(Sys.getenv("DF_READ")=="yes") { x <- readLines(stdin(), n=1L); cat("reply", x) } '
                + 'else Sys.sleep(60) })\n');
            await wait("begincase");
            await pause(500);
            const bytes = transcript();
            if (mode === "yes") {
                child.stdin.write("answer\n");
                await wait("reply answer");
            }
            return bytes;
        });
};

const compare = async function() {
    const binary = process.env.DIALOGFORGE_R_BINARY;
    const compute = await stock(binary, "no");
    const read = await stock(binary, "yes");
    console.log("Stock Rterm output before the reply", { compute, read });
    assert.deepEqual(read, compute);
    const host = await prepareNativeRSession(binary, process.env,
        path.resolve("dist/r-runtime/adapters"), "win32", path.resolve("dist/src/runtime/providers/r/r-sources"));
    const code = [
        'n <- source("scripts/native-r-test-library.R", local=TRUE)$value()',
        'pid <- Sys.getpid()',
        'result <- tryCatch(n$with_runtime_console_input(function() readLines(stdin(), n=1L), function(prompt) {',
        'cat("READ_CALLBACK\\n"); flush.console(); n$read_runtime_console_line("", host_transport=TRUE)',
        '}), interrupt=function(e) "interrupted")',
        'stopifnot(result == "interrupted", !interactive(), pid == Sys.getpid())',
        'stopifnot(n$with_runtime_console_input(function() readLines(stdin(), n=1L), function(prompt) "again") == "again")',
        'cat("RECOVERED", pid, 6*7, "\\n")'
    ].join("\n");
    await observe(host.command, ["--vanilla", "--slave", "-e", code], host.env,
        async function(child, wait, transcript, closed) {
            await wait("READ_CALLBACK");
            await pause(250);
            execFileSync(host.command, ["--interrupt-pid", String(child.pid)], { timeout: 3000 });
            await wait("RECOVERED " + child.pid + " 42");
            child.stdin.end();
            assert.equal((await closed)[0], 0);
            console.log("Callback, blocked read interrupt and same-process recovery", transcript());
        });
};

compare().catch(error => {
    console.error(error);
    process.exitCode = 1;
});
