"use strict";

// Pass the desktop executable and WebR URL. For a staged build, append Electron's app arguments.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { _electron, chromium } = require("playwright");
const { findMainWindowPage } = require("./product-launch");

async function readAboutSize(body) {
    await body.locator("#feedbackOpen").waitFor({ state: "visible" });
    return body.evaluate((element) => {
        const content = element.querySelector(".about");
        const feedback = element.querySelector("#feedbackOpen");
        const height = element.ownerDocument.defaultView.innerHeight;
        return {
            title: element.querySelector("#aboutTitle").textContent,
            width: element.ownerDocument.defaultView.innerWidth,
            height,
            bottomGap: height - feedback.getBoundingClientRect().bottom,
            padding: parseFloat(getComputedStyle(content).paddingBottom)
        };
    });
}

async function verify(executablePath, webUrl, ...appArgs) {
    assert.ok(executablePath && webUrl, "Pass the product executable and the matching WebR URL.");
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), "about-parity-"));
    let app;
    let browser;
    try {
        app = await _electron.launch({
            executablePath: path.resolve(executablePath),
            args: ["--user-data-dir=" + profile, ...appArgs],
            env: { ...process.env, DIALOGFORGE_TEST_USER_DATA_PATH: profile }
        });
        await findMainWindowPage(app);
        const opened = app.waitForEvent("window", {
            predicate: (page) => page.url().endsWith("/about.html")
        });
        await app.evaluate(({ Menu }) => Menu.getApplicationMenu().getMenuItemById("AppAbout").click());
        const about = await opened;
        await about.waitForFunction(() => document.querySelector("#aboutVersion")?.textContent);
        await app.evaluate(async ({ BrowserWindow }) => {
            const window = BrowserWindow.getAllWindows().find(w => w.webContents.getURL().endsWith("/about.html"));
            if (!window.isVisible()) await new Promise(resolve => window.once("show", resolve));
        });
        const native = await readAboutSize(about.locator("body"));

        browser = await chromium.launch();
        const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
        await page.goto(webUrl, { waitUntil: "domcontentloaded" });
        const frame = page.frameLocator('[data-surface-id="about"] iframe');
        await frame.locator("#aboutVersion").filter({ hasText: /\S/ }).waitFor({
            state: "attached", timeout: 120000
        });
        await page.locator("#webMenuBar .web-menu-button", { hasText: "About" }).click();
        await page.locator("#webMenuBar .web-menu-item", { hasText: "Application" }).click();
        const web = await readAboutSize(frame.locator("body"));

        for (const size of [native, web]) {
            assert.ok(Math.abs(size.bottomGap - size.padding) <= 2, JSON.stringify(size));
        }
        assert.equal(native.title, web.title);
        assert.equal(native.width, web.width);
        assert.ok(Math.abs(native.height - web.height) <= 2, JSON.stringify({ native, web }));
        console.log({ native, web });
    } finally {
        try {
            await browser?.close();
            await app?.close();
        } finally {
            fs.rmSync(profile, { recursive: true, force: true });
        }
    }
}

verify(...process.argv.slice(2)).catch(error => {
    console.error(error);
    process.exitCode = 1;
});
