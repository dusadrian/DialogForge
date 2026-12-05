"use strict";

const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const {
    assertBindingPinMatchesDependency,
    bindingTargetPath,
    fileDigest,
    nativeIrohBindingPin,
    requiresSelfBuiltBinding,
    sourceBuildReceiptPath
} = require("./nativeIrohBinding");


const run = function(command, args, cwd) {
    execFileSync(command, args, { cwd, stdio: "inherit" });
};


const main = function() {
    const root = path.resolve(__dirname, "..");

    if (!requiresSelfBuiltBinding(process.platform, process.arch)) {
        throw new Error("The Intel iroh source build requires an x64 macOS runner.");
    }

    const version = assertBindingPinMatchesDependency(root);
    const { sourceRevision, rustToolchain } = nativeIrohBindingPin;
    const source = fs.mkdtempSync(path.join(os.tmpdir(), "dialogforge-iroh-"));
    const target = bindingTargetPath(root);
    const receiptPath = sourceBuildReceiptPath(target);

    try {
        fs.rmSync(receiptPath, { force: true });
        run("git", ["init", "--quiet"], source);
        run("git", ["fetch", "--depth=1", "https://github.com/n0-computer/iroh-ffi.git", sourceRevision], source);
        run("git", ["checkout", "--quiet", "--detach", "FETCH_HEAD"], source);

        const revision = execFileSync("git", ["rev-parse", "HEAD"], { cwd: source, encoding: "utf8" }).trim();

        if (revision !== sourceRevision) {
            throw new Error(`Unexpected iroh-ffi source revision: ${revision}`);
        }

        run("rustup", ["toolchain", "install", rustToolchain, "--profile", "minimal"], source);
        run("rustup", ["run", rustToolchain, "rustc", "--version"], source);
        run("rustup", ["run", rustToolchain, "cargo", "build", "--release", "--locked", "-p", "number0_iroh"], source);

        const binary = path.join(source, nativeIrohBindingPin.assetName);
        fs.copyFileSync(path.join(source, "target/release/libnumber0_iroh.dylib"), binary);
        run(process.execPath, [path.join(__dirname, "probe-native-iroh.js"), "--binary", binary], source);

        const sha256 = fileDigest(binary);
        fs.copyFileSync(binary, target);
        const receipt = JSON.stringify({ version, sourceRevision, rustToolchain, sha256 }, null, 4) + "\n";
        fs.writeFileSync(receiptPath, receipt);
        console.log(receipt.trim());
    }
    finally {
        fs.rmSync(source, { recursive: true, force: true });
    }
};


main();
