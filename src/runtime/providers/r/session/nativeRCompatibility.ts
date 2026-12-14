import { execFile } from "child_process";
import { promises as fs } from "fs";
import * as path from "path";
import { promisify } from "util";
import { resolveWindowsRConsoleHost } from "./windowsRConsoleHost";

const run = promisify(execFile);

// Use the architecture of the selected interpreter. A translated x64 R may
// legitimately differ from the CPU running Electron.
export const consoleTarget = function(platform: string, runtimePlatform: string): string {
    const [cpu] = runtimePlatform.split("-");
    const arch = cpu === "x86_64" ? "x64" : ["aarch64", "arm64"].includes(cpu) ? "arm64" : "";
    if (arch && (
        (platform === "darwin" && /-apple-darwin[0-9.]*$/.test(runtimePlatform))
        || (platform === "linux" && /-linux-gnu$/.test(runtimePlatform))
        || (platform === "win32" && runtimePlatform === "x86_64-w64-mingw32")
    )) {
        return platform + "-" + arch;
    }
    throw new Error(`No console adapter for ${runtimePlatform} on ${platform}.`);
};

const identify = [
    'cat(R.version$platform, as.character(getRversion()),',
    'normalizePath(R.home(), winslash="/"), normalizePath(R.home("bin"), winslash="/"), sep="\\n")'
].join(" ");

export const prepareNativeRSession = async function(
    command: string, env: Record<string, string>, root: string, platform: string, sourceDir: string
): Promise<{ command: string; env: Record<string, string> }> {
    const clean = { ...env };
    for (const key of Object.keys(clean)) {
        if (key.toUpperCase() === "R_HOME") {
            delete clean[key];
        }
    }
    const options = { windowsHide: true, timeout: 10000, maxBuffer: 65536, killSignal: "SIGKILL" as const };
    const flags = ["--vanilla", "--slave", "-e"];
    const result = await run(command, [...flags, identify], {
        ...options, env: { ...clean, R_DEFAULT_PACKAGES: "NULL" }
    });
    const fields = result.stdout.trim().split(/\r?\n/);
    const [runtimePlatform, version, home, bin] = fields;
    if (fields.length !== 4 || !/^[\w.-]+$/.test(runtimePlatform) || !/^\d+\.\d+\.\d+$/.test(version)
        || !home || !bin) {
        throw new Error(`Cannot identify the selected R installation at "${command}".`);
    }
    if (platform === "win32" && (
        !path.win32.isAbsolute(home) ||
        path.win32.resolve(bin).toLowerCase() !== path.win32.resolve(home, "bin", "x64").toLowerCase()
    )) {
        throw new Error(`The selected R binary directory "${bin}" does not belong to "${home}".`);
    }
    const target = consoleTarget(platform, runtimePlatform);
    const library = path.join(root, target);
    const extension = platform === "win32" ? ".dll" : ".so";
    for (const name of ["dialogforgeruntime", "dialogforgeconnections", "dialogforgegraphics"]) {
        const file = path.join(library, name + extension);
        const module = await fs.lstat(file).catch(() => null);
        if (!module?.isFile()) {
            throw new Error(`This installation is missing the ${target} console adapter ${name} for R ${version}.`);
        }
    }
    const selected = {
        ...clean, DM_R_HOME: home, DM_R_BIN: bin, DM_R_VERSION: version,
        DM_RUNTIME_NATIVE_ID: runtimePlatform + "-" + version,
        DM_RUNTIME_NATIVE_LIBRARY: library, DM_RUNTIME_R_DIR: sourceDir,
        DM_RUNTIME_API_SOURCES: path.resolve(sourceDir, "../native/dialogforgeruntime/R")
    };
    const host = platform === "win32"
        ? resolveWindowsRConsoleHost(selected, root)
        : { command, env: selected };
    const probe = 'source(Sys.getenv("DM_R_PREFLIGHT"), local=TRUE)';
    const check = await run(host.command, [...flags, probe], {
        ...options,
        env: {
            ...host.env, R_DEFAULT_PACKAGES: "NULL",
            DM_R_PREFLIGHT: path.join(sourceDir, "runtimeNativePreflight.R")
        }
    });
    if (check.stdout.trim() !== selected.DM_RUNTIME_NATIVE_ID) {
        throw new Error(`The console host loaded a different installation of R at "${home}".`);
    }
    return host;
};
