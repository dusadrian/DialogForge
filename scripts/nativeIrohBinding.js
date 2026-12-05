"use strict";

const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");


// iroh 1.1.0 publishes no Intel macOS binary. Keep the established source-build
// path, qualified on genuine Intel hardware by workflow run 39848814830.
// The exact accepted artifact is retained in the checksummed dependency release.
const nativeIrohBindingPin = {
    version: "1.1.0",
    sourceRevision: "5e451092dba0c1a09ee83ff6e5be37b1152a5c58",
    rustToolchain: "1.98.0",
    repository: "dusadrian/DialogForge",
    releaseTag: "iroh-bindings-1.1.0",
    assetName: "iroh.darwin-x64.node",
    // From the build workflow's output. Empty means "download but do not
    // verify", which the ensure step reports loudly.
    sha256: "50e901d3f6dbea918dd6002ec0d0e578275c936ae2c6a6d77e60757814c713be"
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


const sourceBuildRequired = function() {
    return process.env.DIALOGFORGE_INTEL_IROH_SOURCE_BUILD === "1";
};


const sourceBuildReceiptPath = function(targetPath) {
    return `${targetPath}.build.json`;
};


const verifySourceBinding = function(targetPath) {
    const receiptPath = sourceBuildReceiptPath(targetPath);

    if (!fs.existsSync(targetPath) || !fs.existsSync(receiptPath)) {
        throw new Error("Intel iroh release downloads are disabled. Run node scripts/build-intel-iroh.js first.");
    }

    const receipt = JSON.parse(fs.readFileSync(receiptPath, "utf8"));

    if (receipt.version !== nativeIrohBindingPin.version
        || receipt.sourceRevision !== nativeIrohBindingPin.sourceRevision
        || receipt.rustToolchain !== nativeIrohBindingPin.rustToolchain
        || receipt.sha256 !== fileDigest(targetPath)) {
        throw new Error("The Intel iroh binary does not match its source build receipt.");
    }

    return targetPath;
};


const downloadBinding = function(targetPath) {
    const url = `https://github.com/${nativeIrohBindingPin.repository}`
        + `/releases/download/${nativeIrohBindingPin.releaseTag}`
        + `/${nativeIrohBindingPin.assetName}`;

    fs.mkdirSync(path.dirname(targetPath), { recursive: true });

    const download = spawnSync(
        "curl",
        ["--fail", "--silent", "--show-error", "--location", url, "--output", targetPath],
        { encoding: "utf8", timeout: 300000 }
    );

    if (download.status !== 0) {
        throw new Error(
            `Downloading the Intel macOS iroh binding failed (${url}): `
            + `${(download.stderr || "").trim()}`
        );
    }

    return url;
};


// Intel macOS builds must carry a working iroh binding before the runtime
// dependencies are staged, or Live Script crashes the packaged application.
const ensureNativeIrohBinding = function(sourceRoot, platform, arch) {
    if (!requiresSelfBuiltBinding(platform || process.platform, arch || process.arch)) {
        return "";
    }

    const targetPath = bindingTargetPath(sourceRoot);

    if (sourceBuildRequired()) {
        assertBindingPinMatchesDependency(sourceRoot);
        return verifySourceBinding(targetPath);
    }

    if (!fs.existsSync(targetPath)) {
        const url = downloadBinding(targetPath);

        console.log(`Downloaded the Intel macOS iroh binding from ${url}`);
    }

    const digest = fileDigest(targetPath);

    if (!nativeIrohBindingPin.sha256) {
        console.warn(
            `The Intel macOS iroh binding is unpinned. Set sha256 in`
            + ` scripts/nativeIrohBinding.js to ${digest}`
        );

        return targetPath;
    }
    if (digest !== nativeIrohBindingPin.sha256) {
        fs.rmSync(targetPath, { force: true });

        throw new Error(
            "The Intel macOS iroh binding did not match its pinned checksum: "
            + `expected ${nativeIrohBindingPin.sha256}, got ${digest}`
        );
    }

    return targetPath;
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
            "Run the \"Build native iroh binding for Intel macOS\" workflow with"
            + ` iroh_version=${declared}, then update version and sha256 in`
            + " scripts/nativeIrohBinding.js."
        ].join("\n"));
    }

    return declared;
};


module.exports = {
    nativeIrohBindingPin,
    requiresSelfBuiltBinding,
    bindingTargetPath,
    fileDigest,
    sourceBuildRequired,
    sourceBuildReceiptPath,
    ensureNativeIrohBinding,
    assertBindingPinMatchesDependency
};
