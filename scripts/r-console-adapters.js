"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { listArtifactFiles, fileSha256, hashHelperSourceFiles } = require("./r-helper-artifact-files");

const targets = ["darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64", "win32-x64"];
const directory = "r-runtime/adapters";
const native = "src/runtime/providers/r/native";
const modules = ["dialogforgeruntime", "dialogforgeconnections", "dialogforgegraphics"];
const payloads = targets.flatMap(target => {
    const extension = target.startsWith("win32-") ? ".dll" : ".so";
    return modules.map(name => target + "/" + name + extension);
});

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
    for (const payload of payloads) {
        const file = path.join(input, payload);
        if (!fs.lstatSync(file).isFile()) {
            throw new Error("Missing console adapter " + file);
        }
        binaries[payload] = fileSha256(file);
    }
    return { format: 2, sourceSha256: adapterSources(root), binaries };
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
    if (files.length !== payloads.length) {
        throw new Error("Unexpected R console adapter payload.");
    }
    const delivered = {};
    for (const payload of payloads) {
        const relative = path.join(directory, payload);
        const file = path.join(output, relative);
        if (!fs.lstatSync(file).isFile()) {
            throw new Error("Expected a regular R console module " + file);
        }
        delivered[payload] = fileSha256(file);
        const signedWindows = verifySignature && os === "win32" && payload.startsWith("win32-x64/");
        if (delivered[payload] !== receipt.binaries[payload] || signedWindows) {
            if (!verifySignature || !payload.startsWith(os + "-")) {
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
    for (const payload of payloads) {
        const relative = path.join(directory, payload);
        fs.mkdirSync(path.dirname(path.join(output, relative)), { recursive: true });
        fs.copyFileSync(path.join(root, "vendor", relative), path.join(output, relative));
    }
    checkAdapters(root, output);
};

module.exports = { adapterReceipt, stageAdapters, checkAdapters };
