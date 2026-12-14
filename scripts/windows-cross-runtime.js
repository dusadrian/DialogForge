"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { packagedRuntimeDependenciesFor } = require("./packagedRuntimeDependencies");

const isMacWindowsBuild = function(selection) {
    return process.platform === "darwin" && selection.platform === "windows";
};

const stageWindowsCrossRuntime = function(sourceRoot, distDir, arch) {
    const modules = path.join(distDir, "node_modules");
    const lock = JSON.parse(fs.readFileSync(path.join(sourceRoot, "package-lock.json"), "utf8"));
    const dependencies = packagedRuntimeDependenciesFor("win32", arch);
    const bindings = dependencies.filter(name => name.startsWith("@number0/iroh-win32-"));

    for (const name of bindings) {
        const pin = lock.packages[`node_modules/${name}`];
        if (!pin || !pin.resolved || !pin.integrity?.startsWith("sha512-")
            || !pin.os?.includes("win32") || !pin.cpu?.includes(arch)) {
            throw new Error(`Missing Windows ${arch} package pin for ${name}.`);
        }

        const staging = fs.mkdtempSync(path.join(distDir, ".windows-runtime-"));
        try {
            const [archive] = JSON.parse(execFileSync("npm", [
                "pack", pin.resolved, "--ignore-scripts", "--json", "--pack-destination", staging
            ], { cwd: sourceRoot, encoding: "utf8", timeout: 120000 }));
            const filename = path.join(staging, path.basename(archive.filename));
            const integrity = "sha512-" + crypto.createHash("sha512")
                .update(fs.readFileSync(filename)).digest("base64");
            if (integrity !== pin.integrity) {
                throw new Error(`The Windows runtime package does not match the lockfile: ${name}.`);
            }

            const unpacked = path.join(staging, "unpacked");
            fs.mkdirSync(unpacked);
            execFileSync("tar", ["-xzf", filename, "--strip-components=1", "-C", unpacked]);
            const metadata = JSON.parse(fs.readFileSync(path.join(unpacked, "package.json"), "utf8"));
            if (metadata.name !== name || metadata.version !== pin.version) {
                throw new Error(`Unexpected Windows runtime package identity: ${name}.`);
            }
            const target = path.join(modules, name);
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.rmSync(target, { recursive: true, force: true });
            fs.renameSync(unpacked, target);
            console.log(`Staged ${name}@${pin.version} for Windows ${arch}.`);
        }
        finally {
            fs.rmSync(staging, { recursive: true, force: true });
        }
    }
};

const windowsCrossRuntimeFilePatterns = function(arch) {
    const hostDependencies = packagedRuntimeDependenciesFor(process.platform, process.arch);
    const targetDependencies = packagedRuntimeDependenciesFor("win32", arch);
    const hostOnly = hostDependencies.filter(name => !targetDependencies.includes(name));
    return [
        ...targetDependencies.filter(name => !hostDependencies.includes(name))
            .map(name => `node_modules/${name}/**/*`),
        ...hostOnly.map(name => `!node_modules/${name}/**/*`),
        "!node_modules/@number0/iroh/iroh.darwin-*.node"
    ];
};

module.exports = { isMacWindowsBuild, stageWindowsCrossRuntime, windowsCrossRuntimeFilePatterns };
