"use strict";

const fs = require("node:fs");
const { execFileSync } = require("node:child_process");

const readWindowsExecutable = function(filePath) {
    const contents = fs.readFileSync(filePath);
    if (contents.length < 64 || contents.readUInt16LE(0) !== 0x5a4d) {
        throw new Error("Invalid Windows executable: " + filePath);
    }

    const peHeader = contents.readUInt32LE(60);
    const optionalHeader = peHeader + 24;
    if (peHeader < 64 || optionalHeader + 2 > contents.length || contents.readUInt32LE(peHeader) !== 0x4550) {
        throw new Error("Invalid Windows PE header: " + filePath);
    }

    const magic = contents.readUInt16LE(optionalHeader);
    const directoryOffset = magic === 0x20b ? 112 : magic === 0x10b ? 96 : 0;
    const optionalHeaderEnd = optionalHeader + contents.readUInt16LE(peHeader + 20);
    // In the PE data directories, entry 4 describes the file-based certificate table.
    const certificateDirectory = optionalHeader + directoryOffset + 4 * 8;
    if (!directoryOffset || optionalHeaderEnd > contents.length || certificateDirectory + 8 > optionalHeaderEnd
        || contents.readUInt32LE(optionalHeader + directoryOffset - 4) < 5) {
        throw new Error("Invalid Windows PE data directories: " + filePath);
    }

    const certificateOffset = contents.readUInt32LE(certificateDirectory);
    const certificateSize = contents.readUInt32LE(certificateDirectory + 4);
    const hasSignature = certificateSize !== 0;
    if (hasSignature
        ? certificateSize <= 8 || certificateOffset < optionalHeaderEnd || certificateOffset % 8 !== 0
            || certificateOffset + certificateSize !== contents.length
        : certificateOffset !== 0) {
        throw new Error("Invalid Windows PE certificate table: " + filePath);
    }

    // Signing updates the PE checksum and certificate directory and appends
    // certificates. Preserve and compare every other byte of the pinned image.
    contents.fill(0, optionalHeader + 64, optionalHeader + 68);
    contents.fill(0, certificateDirectory, certificateDirectory + 8);
    return {
        image: contents.subarray(0, hasSignature ? certificateOffset : contents.length),
        hasSignature
    };
};

const assertWindowsExecutableSigningOnly = function(suppliedPath, packagedPath) {
    const supplied = readWindowsExecutable(suppliedPath);
    const packaged = readWindowsExecutable(packagedPath);
    if (!packaged.hasSignature) {
        throw new Error("Packaged Windows R console helper is unsigned: " + packagedPath);
    }

    const padding = (8 - supplied.image.length % 8) % 8;
    if (!packaged.image.subarray(0, supplied.image.length).equals(supplied.image)
        || packaged.image.length !== supplied.image.length + padding
        || packaged.image.subarray(supplied.image.length).some(byte => byte !== 0)) {
        throw new Error("Packaged Windows R console helper changed beyond Authenticode signing: " + packagedPath);
    }
};

const assertWindowsHelperSigningOnly = function(suppliedPath, packagedPath, publisher) {
    assertWindowsExecutableSigningOnly(suppliedPath, packagedPath);
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", [
        "$ErrorActionPreference = 'Stop'",
        "$signature = Get-AuthenticodeSignature -LiteralPath $env:DIALOGFORGE_SIGNED_HELPER",
        "if ($signature.Status -ne 'Valid' -or !$signature.TimeStamperCertificate) {",
        "    throw ('Windows R console helper needs a valid Authenticode signature and timestamp. Status: ' + $signature.Status)",
        "}",
        "$publisher = $signature.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName, $false)",
        "if ($publisher -cne $env:DIALOGFORGE_SIGNER_NAME) {",
        "    throw ('Unexpected Windows R console helper publisher: ' + $publisher)",
        "}"
    ].join("\n")], {
        env: { ...process.env, DIALOGFORGE_SIGNED_HELPER: packagedPath, DIALOGFORGE_SIGNER_NAME: publisher },
        stdio: "pipe",
        timeout: 30000,
        windowsHide: true
    });
};

module.exports = { assertWindowsExecutableSigningOnly, assertWindowsHelperSigningOnly };
