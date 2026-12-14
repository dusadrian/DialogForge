import * as fs from "fs";
import * as path from "path";

// The executable is independent of the R package and its build directory.
export const resolveWindowsRConsoleHost = function(
    env: Record<string, string>,
    helperRoot: string
): { command: string; env: Record<string, string> } {
    if (!/^x86_64-w64-mingw32-\d+\.\d+\.\d+$/.test(env.DM_RUNTIME_NATIVE_ID)) {
        throw new Error("The Windows console requires an x64 installation of R.");
    }
    const command = path.resolve(helperRoot, "..", "hosts", "win32-x64", "dialogforge-r-host.exe");
    if (!fs.existsSync(command) || !fs.lstatSync(command).isFile()) {
        throw new Error("The Windows console host is missing from this app installation.");
    }
    const result = { ...env, R_HOME: env.DM_R_HOME } as Record<string, string>;
    const paths = Object.keys(result).filter(name => name.toLowerCase() === "path");
    const current = result[paths[0]] || "";
    for (const name of paths) {
        delete result[name];
    }
    result.PATH = env.DM_R_BIN + ";" + current;
    return { command, env: result };
};
