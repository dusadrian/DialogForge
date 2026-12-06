"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");


// The Node package has no Intel macOS binary. Build from the same pinned
// iroh-ffi source as the Node dependency.
const nativeIrohBindingPin = {
    version: "1.1.0",
    sourceRevision: "5e451092dba0c1a09ee83ff6e5be37b1152a5c58",
    rustToolchain: "1.98.0",
    assetName: "iroh.darwin-x64.node"
};


const requiresSelfBuiltBinding = function(platform, arch) {
    return platform === "darwin" && arch === "x64";
};


const bindingTargetPath = function(sourceRoot) {
    return path.join(
        sourceRoot,
        "node_modules",
        "@number0",
        "iroh",
        nativeIrohBindingPin.assetName
    );
};


const fileDigest = function(filePath) {
    return crypto
        .createHash("sha256")
        .update(fs.readFileSync(filePath))
        .digest("hex");
};


const sourceBuildReceiptPath = function(targetPath) {
    return `${targetPath}.build.json`;
};


const verifySourceBinding = function(targetPath) {
    const receiptPath = sourceBuildReceiptPath(targetPath);

    const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8"));

    if (receipt.version !== nativeIrohBindingPin.version
        || receipt.sourceRevision !== nativeIrohBindingPin.sourceRevision
        || receipt.rustToolchain !== nativeIrohBindingPin.rustToolchain
        || receipt.sha256 !== fileDigest(targetPath)) {
        throw new Error(
            "The Intel iroh binary does not match its source build receipt. "
            + "Rebuild it with node scripts/build-intel-iroh.js."
        );
    }

    return targetPath;
};


// Intel macOS builds must carry a working iroh binding before the runtime
// dependencies are staged, or Live Script crashes the packaged application.
const ensureNativeIrohBinding = function(sourceRoot, platform, arch) {
    if (!requiresSelfBuiltBinding(platform || process.platform, arch || process.arch)) {
        return "";
    }

    assertBindingPinMatchesDependency(sourceRoot);
    const targetPath = bindingTargetPath(sourceRoot);

    if (!fs.existsSync(targetPath) || !fs.existsSync(sourceBuildReceiptPath(targetPath))) {
        execFileSync(process.execPath, [path.join(sourceRoot, "scripts/build-intel-iroh.js")], {
            cwd: sourceRoot,
            stdio: "inherit"
        });
    }

    return verifySourceBinding(targetPath);
};


// Intel macOS is the only platform whose iroh binary is not the published one,
// so an @number0/iroh bump silently leaves it behind unless the pin moves too.
// Pre-release verification fails rather than shipping that mismatch.
const assertBindingPinMatchesDependency = function(sourceRoot) {
    const packagePath = path.join(sourceRoot, "package.json");

    if (!fs.existsSync(packagePath)) {
        throw new Error(`DialogForge package.json was not found: ${packagePath}`);
    }

    const packageJson = JSON.parse(fs.readFileSync(packagePath, "utf8"));
    const dependencies = packageJson.dependencies || {};
    const declared = String(dependencies["@number0/iroh"] || "").replace(/^[\^~]/, "").trim();

    if (!declared) {
        throw new Error("@number0/iroh is not a declared DialogForge dependency.");
    }
    if (declared !== nativeIrohBindingPin.version) {
        throw new Error([
            "The Intel macOS iroh binding pin does not match the declared"
            + " @number0/iroh dependency.",
            `  dependency: ${declared}`,
            `  binding pin: ${nativeIrohBindingPin.version}`,
            "Intel macOS would ship a binding built against a different iroh"
            + " than every other platform.",
            "Update the pinned iroh-ffi source revision and toolchain in scripts/nativeIrohBinding.js."
        ].join("\n"));
    }

    return declared;
};


module.exports = {
    nativeIrohBindingPin,
    requiresSelfBuiltBinding,
    bindingTargetPath,
    fileDigest,
    sourceBuildReceiptPath,
    ensureNativeIrohBinding,
    assertBindingPinMatchesDependency
};
