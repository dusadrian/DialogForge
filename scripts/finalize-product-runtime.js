"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { Arch } = require("builder-util");
const { assertMacHelperSigningOnly } = require("./mac-r-helper-code-signature");
const { assertWindowsHelperSigningOnly } = require("./windows-r-helper-code-signature");
const productRuntimeArtifactRoot = require("./product-runtime-artifact-root");

module.exports = async function finalizeProductRuntime(context) {
    const sourceRoot = path.resolve(process.env.DIALOGFORGE_SOURCE_ROOT || path.join(__dirname, ".."));
    const runtimeRoot = productRuntimeArtifactRoot(context);
    const arch = typeof context.arch === "string" ? context.arch : Arch[context.arch];
    let verifySignature;
    if (context.electronPlatformName === "darwin") {
        verifySignature = assertMacHelperSigningOnly;
    }
    if (context.electronPlatformName === "win32") {
        const publisher = context.packager.platformSpecificBuildOptions.azureSignOptions?.publisherName;
        if (publisher) {
            verifySignature = (supplied, packaged) => assertWindowsHelperSigningOnly(supplied, packaged, publisher);
        }
    }
    const windowsHostSha256 = require("./windows-r-host-artifact").checkWindowsRHost(
        sourceRoot, runtimeRoot, context.electronPlatformName === "win32" ? verifySignature : undefined
    );
    const adapters = require("./r-console-adapters").checkAdapters(
        sourceRoot, runtimeRoot, context.electronPlatformName, arch, verifySignature
    );
    // Keep the final-byte receipt outside the signed app; writing inside its
    // sealed resources after signing would invalidate the app signature.
    fs.writeFileSync(path.join(context.outDir, "r-runtime-delivery-" + context.electronPlatformName + "-" + arch + ".json"),
        JSON.stringify({
            format: 2, platform: context.electronPlatformName, arch,
            windowsHostSha256, adapters,
            signingTransformationChecked: Boolean(verifySignature)
        }, null, 4) + "\n");
    console.log("Packaged R adapters match the supplied pins after signing.");
};
