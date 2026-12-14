"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { listArtifactFiles, fileSha256, hashHelperSourceFiles } = require("./r-helper-artifact-files");

const targets = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-x64"];
const directory = "r-runtime/adapters";
const native = "src/runtime/providers/r/native";
const moduleName = target => target.startsWith("win32-") ? "dialogforgeruntime.dll" : "dialogforgeruntime.so";

const adapterSources = function(root) {
    const files = [
        "scripts/build-r-console-adapter.sh",
        native + "/portable/adapter.c"
    ].map(file => path.join(root, file));
    files.push(...listArtifactFiles(path.join(root, native, "dialogforgeruntime")));
    return hashHelperSourceFiles(root, files);
};

const adapterReceipt = function(root, input) {
    const binaries = {};
    for (const target of targets) {
        const file = path.join(input, target, moduleName(target));
        if (!fs.lstatSync(file).isFile()) {
            throw new Error("Missing console adapter " + file);
        }
        binaries[target] = fileSha256(file);
    }
    return { format: 1, sourceSha256: adapterSources(root), binaries };
};

const readPins = function(root) {
    const input = path.join(root, "vendor", directory);
    const receipt = JSON.parse(fs.readFileSync(path.join(input, "manifest.json"), "utf8"));
    if (JSON.stringify(receipt) !== JSON.stringify(adapterReceipt(root, input))) {
        throw new Error("R adapter source or binary differs from the supplied build receipt.");
    }
    return receipt;
};

const checkAdapters = function(root, output, platform, arch, verifySignature) {
    const os = platform === "macos" ? "darwin" : platform === "windows" ? "win32" : platform;
    if (platform && !targets.includes(os + "-" + arch)) {
        throw new Error("No R console adapter for " + platform + "/" + arch);
    }
    const receipt = readPins(root);
    const files = listArtifactFiles(path.join(output, directory));
    if (files.length !== targets.length) {
        throw new Error("Unexpected R console adapter payload.");
    }
    const delivered = {};
    for (const target of targets) {
        const relative = path.join(directory, target, moduleName(target));
        const file = path.join(output, relative);
        if (!fs.lstatSync(file).isFile()) {
            throw new Error("Expected a regular R console module " + file);
        }
        delivered[target] = fileSha256(file);
        if (delivered[target] !== receipt.binaries[target] || (verifySignature && target === "win32-x64" && os === "win32")) {
            if (!verifySignature || !target.startsWith(os + "-")) {
                throw new Error("Unexpected change in the packaged console module " + file);
            }
            verifySignature(path.join(root, "vendor", relative), file);
        }
    }
    const wrappers = path.join(native, "dialogforgeruntime/R");
    for (const name of fs.readdirSync(path.join(root, wrappers))) {
        const packaged = path.join(output, wrappers, name);
        if (!fs.lstatSync(packaged).isFile() || fileSha256(path.join(root, wrappers, name)) !== fileSha256(packaged)) {
            throw new Error("Packaged R console source differs from " + name);
        }
    }
    return { sourceSha256: receipt.sourceSha256, delivered };
};

const stageAdapters = function(root, output) {
    readPins(root);
    for (const target of targets) {
        const relative = path.join(directory, target, moduleName(target));
        fs.mkdirSync(path.dirname(path.join(output, relative)), { recursive: true });
        fs.copyFileSync(path.join(root, "vendor", relative), path.join(output, relative));
    }
    checkAdapters(root, output);
};

module.exports = { adapterReceipt, stageAdapters, checkAdapters };
