"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { fileSha256 } = require("./r-helper-artifact-files");

const host = "r-runtime/hosts/win32-x64/dialogforge-r-host.exe";
const suppliedHost = function(sourceRoot) {
    const pins = require(path.join(sourceRoot, "vendor/r-runtime/hosts/windows.json"));
    const supplied = path.join(sourceRoot, "vendor", host);
    if (fileSha256(supplied) !== pins.sha256) {
        throw new Error("Windows R console host does not match its build receipt.");
    }
    for (const [file, digest] of Object.entries(pins.sources)) {
        if (fileSha256(path.join(sourceRoot, file)) !== digest) {
            throw new Error("Stale Windows R console host. Changed source " + file);
        }
    }
    return supplied;
};

exports.stageWindowsRHost = function(sourceRoot, outputRoot) {
    const supplied = suppliedHost(sourceRoot);
    const output = path.join(outputRoot, host);
    fs.mkdirSync(path.dirname(output), { recursive: true });
    fs.copyFileSync(supplied, output);
};

exports.checkWindowsRHost = function(sourceRoot, outputRoot, verifySignature) {
    const supplied = suppliedHost(sourceRoot);
    const output = path.join(outputRoot, host);
    if (!fs.lstatSync(output).isFile()) {
        throw new Error("Expected a regular Windows console executable.");
    }
    if (verifySignature) {
        verifySignature(supplied, output);
    } else if (fileSha256(supplied) !== fileSha256(output)) {
        throw new Error("Packaged Windows R console host differs from the supplied host.");
    }
    return fileSha256(output);
};
