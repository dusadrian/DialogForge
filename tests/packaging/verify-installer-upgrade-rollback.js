"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const { _electron } = require("playwright");
const asar = require("@electron/asar");
const yaml = require("js-yaml");
const { findMainWindowPage } = require("../electron/product-launch");

const [outputDirectory, previousInstaller, previousHash, previousVersion] = process.argv.slice(2);
const versionPattern = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
assert.ok(outputDirectory && previousInstaller && previousHash && previousVersion,
    "Usage: verify-installer-upgrade-rollback.js <output directory> <rollback installer> <rollback SHA256> <rollback version>");
assert.match(previousHash, /^[a-f0-9]{64}$/, "Rollback installer requires a pinned SHA256");
assert.match(previousVersion, versionPattern, "Rollback installer requires an explicit DialogR version");
const output = path.resolve(outputDirectory);
const previous = path.resolve(previousInstaller);
const temporary = fs.mkdtempSync(path.join(os.tmpdir(), "dialogforge-rollback-"));
const userData = path.join(temporary, "profile");
const installed = path.join(temporary, "installed");
const record = {
    platform: process.platform, arch: process.arch, previousHash, previousVersion,
    previousInstaller: path.basename(previous),
    phases: [], scope: "installer replacement and manual rollback, not automatic updater UI"
};
const run = function(command, args, options = {}) {
    return execFileSync(command, args, { timeout: 600000, maxBuffer: 32 * 1024 * 1024, ...options });
};

const install = function(artifact) {
    if (process.platform === "win32") {
        run(artifact, ["/S", `/D=${installed}`]);
        return { executable: path.join(installed, "DialogR.exe"), resources: path.join(installed, "resources") };
    }
    fs.rmSync(installed, {recursive: true, force: true});
    fs.mkdirSync(installed, {recursive: true});
    if (process.platform === "darwin") {
        const application = path.join(installed, "DialogR.app");
        if (artifact.endsWith(".dmg")) {
            const mount = path.join(temporary, "rollback-volume");
            run("hdiutil", ["attach", artifact, "-readonly", "-nobrowse", "-mountpoint", mount]);
            try {
                run("ditto", [path.join(mount, "DialogR.app"), application]);
            }
            finally {
                run("hdiutil", ["detach", mount]);
            }
        }
        else {
            run("ditto", ["-x", "-k", artifact, installed]);
        }
        run("codesign", ["--verify", "--deep", "--strict", application]);
        return { executable: path.join(application, "Contents/MacOS/DialogR"), resources: path.join(application, "Contents/Resources") };
    }
    fs.chmodSync(artifact, 0o755);
    run(artifact, ["--appimage-extract"], {cwd: installed});
    return {
        executable: path.join(installed, "squashfs-root/dialogr"),
        resources: path.join(installed, "squashfs-root/resources")
    };
};

const preservedFiles = {
    "research.R": "# țară\nx <- c(1, NA, 3)\n",
    "research.csv": "id,value\n1,3.14\n2,\n"
};

const acceptInstalled = async function(artifact, version, irohVersion, phase) {
    const application = install(artifact);
    asar.uncacheAll();
    const manifest = JSON.parse(asar.extractFile(path.join(application.resources, "app.asar"), "package.json"));
    assert.equal(manifest.version, version, `Installed DialogR version mismatch during ${phase}`);
    assert.equal(manifest.dependencies["@number0/iroh"], irohVersion);
    const app = await _electron.launch({
        executablePath: application.executable,
        args: process.platform === "linux" ? ["--no-sandbox"]
            : process.platform === "win32" ? ["--disable-gpu"] : [],
        cwd: installed,
        env: {...process.env, DIALOGFORGE_TEST_USER_DATA_PATH: userData},
        timeout: 60000
    });
    const child = app.process();
    let page;
    let processOutput = "";
    child.stdout?.on("data", chunk => { processOutput += chunk.toString(); });
    child.stderr?.on("data", chunk => { processOutput += chunk.toString(); });
    try {
        const identity = await app.evaluate(({app}) => ({
            version: app.getVersion(), profile: app.getPath("userData"),
            electron: process.versions.electron
        }));
        assert.equal(identity.version, version);
        assert.equal(identity.profile, userData);
        page = await findMainWindowPage(app);
        const settings = await page.evaluate(() => window.dialogForge.readSettings());
        assert.equal(settings.showAttributesColumn, true);
        assert.equal(settings.terminalSettings.cursorBlink, false);
        const runtime = await page.evaluate(() => window.dialogForge.startRuntime());
        for (const [name, content] of Object.entries(preservedFiles)) {
            assert.equal(fs.readFileSync(path.join(userData, name), "utf8"), content);
        }
        await page.screenshot({path: path.join(output, `${phase}.png`)});
        record.phases.push({
            phase, version, electron: identity.electron, runtime: runtime.status,
            iroh: manifest.dependencies["@number0/iroh"],
            runtimeMessage: runtime.message, settingsConsumed: true,
            preservedFiles: Object.keys(preservedFiles)
        });
        assert.equal(runtime.status, "ready", JSON.stringify(runtime));
    }
    finally {
        if (child.exitCode === null) {
            await app.close();
        }
        fs.writeFileSync(path.join(output, `${phase}.log`), processOutput);
    }
};

const main = async function() {
    try {
        const actualHash = crypto.createHash("sha256").update(fs.readFileSync(previous)).digest("hex");
        assert.equal(actualHash, previousHash, "Previous release changed; review its pin before retesting");
        fs.mkdirSync(userData, {recursive: true});
        fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({
            notifyUpdates: false, showAttributesColumn: true,
            terminalSettings: {cursorBlink: false, cursorStyle: "bar", inputMode: "console"}
        }));
        for (const [name, content] of Object.entries(preservedFiles)) {
            fs.writeFileSync(path.join(userData, name), content);
        }
        const channel = process.platform === "darwin" ? `latest-${process.arch}-mac.yml`
            : process.platform === "win32" ? "latest.yml" : "latest-linux.yml";
        const metadata = yaml.load(fs.readFileSync(path.join(output, channel), "utf8"));
        assert.match(metadata.version, versionPattern, "Candidate updater metadata requires a DialogR version");
        record.candidateVersion = metadata.version;
        assert.equal(path.basename(metadata.path), metadata.path, "Updater asset must be a local filename");
        const candidate = path.join(output, metadata.path);
        assert.equal(
            crypto.createHash("sha512").update(fs.readFileSync(candidate)).digest("base64"),
            metadata.sha512,
            "Candidate does not match its updater metadata"
        );
        const failures = [];
        for (const [artifact, version, irohVersion, phase] of [
            [previous, previousVersion, "0.35.0", "before-upgrade"],
            [candidate, metadata.version, "1.1.0", "after-upgrade"],
            [previous, previousVersion, "0.35.0", "after-rollback"]
        ]) {
            try {
                await acceptInstalled(artifact, version, irohVersion, phase);
            }
            catch (error) {
                failures.push({phase, error: error.stack});
            }
        }
        record.failures = failures;
        assert.equal(failures.length, 0, JSON.stringify(failures));
        record.result = "passed";
    }
    catch (error) {
        record.result = "failed";
        record.error = error.stack;
        throw error;
    }
    finally {
        fs.writeFileSync(path.join(output, "upgrade-rollback-acceptance.json"), JSON.stringify(record, null, 4));
        if (process.platform === "win32") {
            const uninstaller = path.join(installed, "Uninstall DialogR.exe");
            if (fs.existsSync(uninstaller)) {
                run(uninstaller, ["/S"]);
            }
        }
        fs.rmSync(temporary, {recursive: true, force: true, maxRetries: 20, retryDelay: 500});
    }
};

main().catch(error => {console.error(error); process.exitCode = 1;});
