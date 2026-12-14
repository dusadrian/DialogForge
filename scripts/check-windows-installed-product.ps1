# Only run on disposable, non-publishing Windows Actions runners.
param([Parameter(Mandatory)][ValidateSet("DialogQCA", "DialogR")][string]$Product)
$ErrorActionPreference = "Stop"
$PSNativeCommandUseErrorActionPreference = $true
if ($env:GITHUB_ACTIONS -ne "true" -or $env:RUNNER_OS -ne "Windows") {
    throw "This test installs software on a disposable Windows runner."
}
$versions = [ordered]@{
    "4.6.1" = "c5424c40cd70ef85765a55d2ff96bb602b5f30ed536938ff004f14db5db3c2df"
    "4.6.2" = "b0b0053baa1963b6d8a28c9642d50107ef9ce2f41c8b9a90e952846c8918b38a"
    "4.5.3" = "768ae31bb0b6056def5b1a9789a7dc49306bd037d69b0a99cdd90183aa0c1a31"
}
function Install-TestInterpreter($version) {
    $file = "$env:RUNNER_TEMP\R-$version-win.exe"
    $base = "https://cran.r-project.org/bin/windows/base"
    try {
        Invoke-WebRequest "$base/old/$version/R-$version-win.exe" -OutFile $file
    } catch {
        Invoke-WebRequest "$base/R-$version-win.exe" -OutFile $file
    }
    if ((Get-FileHash $file).Hash -ne $versions[$version]) {
        throw "R $version installer digest mismatch"
    }
    $folder = "$env:RUNNER_TEMP\R-$version"
    $installation = Start-Process $file -ArgumentList "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /DIR=`"$folder`"" -PassThru -Wait
    if ($installation.ExitCode) { throw "R $version installation failed" }
    $script = "$folder\bin\x64\Rscript.exe"
    & $script --vanilla -e 'packages <- c("jsonlite","later","digest","cli","rlang","askpass","admisc","declared","venn","QCA"); install.packages(packages, repos="https://cloud.r-project.org",type="binary"); stopifnot(all(vapply(packages,requireNamespace,logical(1),quietly=TRUE)))'
}

function Test-InstalledConsole($version, $stage) {
    $folder = "$env:RUNNER_TEMP\R-$version"
    $env:DIALOGFORGE_R_BINARY = "$folder\bin\x64\Rterm.exe"
    $env:DIALOGFORGE_RSCRIPT_BINARY = "$folder\bin\x64\Rscript.exe"
    if ($stage -eq "automatic") {
        Remove-Item Env:DIALOGFORGE_R_BINARY, Env:DIALOGFORGE_RSCRIPT_BINARY
        $env:PATH = "$env:RUNNER_TEMP\R-4.5.3\bin\x64;$folder\bin\x64;$env:PATH"
        Get-ChildItem "$env:ProgramFiles\R" -ErrorAction SilentlyContinue | Select-Object Name
        foreach ($candidate in (where.exe Rterm.exe)) {
            Write-Host "Automatic discovery candidate $candidate"
            & $candidate --version
        }
        node -e 'require("./dist/src/runtime/providers/r/session/rBinaryDiscovery").findLatestInstalledRBinary("R").then(console.log)'
    }
    $env:DIALOGFORGE_EXPECT_R_HOME = $folder
    $env:DIALOGFORGE_EXPECT_R_VERSION = $version
    $env:DIALOGFORGE_EXPECT_QCA = if ($Product -eq "DialogQCA") { "1" } else { "0" }
    foreach ($file in $hashes.Keys) {
        if ((Get-FileHash $file).Hash -ne $hashes[$file]) { throw "Changed application bytes in $file" }
    }
    Write-Host "Checking $Product $stage with R $version"
    node scripts/verify-console-command-parity.js --host native --electron-app "$app" --timeout-ms 60000 --report "artifacts/console-command-parity/$stage.json"
}

Install-TestInterpreter "4.6.1"
$env:PATH = "$env:RUNNER_TEMP\R-4.6.1\bin\x64;$env:PATH"
npm run sdk:core
New-Item -ItemType Directory -Force external-product/node_modules/@dialogforge | Out-Null
Copy-Item -Recurse dist/sdk/core external-product/node_modules/@dialogforge/core
npm run build -- --product-path ./external-product --platform windows --output-dir ./external-product/build/output
$setup = (Resolve-Path "external-product/build/output/${Product}_setup_intel.exe").Path
$installed = "$env:RUNNER_TEMP\installed-$Product"
$process = Start-Process $setup -ArgumentList "/S /D=$installed" -PassThru -Wait
if ($process.ExitCode) { throw "Product installation failed" }
$app = "$installed\$Product.exe"
$runtime = "$installed\resources\app.asar.unpacked\r-runtime"
if (Test-Path "$runtime\native") { throw "Unexpected release-specific helper" }
$hashes = @{}
foreach ($file in @($setup, $app, "$installed\resources\app.asar",
        "$runtime\hosts\win32-x64\dialogforge-r-host.exe", "$runtime\adapters\win32-x64\dialogforgeruntime.dll",
        "$runtime\adapters\win32-x64\dialogforgeconnections.dll", "$runtime\adapters\win32-x64\dialogforgegraphics.dll")) {
    $hashes[$file] = (Get-FileHash $file).Hash
    Write-Host "$file $($hashes[$file])"
}
Test-InstalledConsole "4.6.1" "original"
Install-TestInterpreter "4.6.2"
Test-InstalledConsole "4.6.2" "upgrade"
Test-InstalledConsole "4.6.1" "rollback"
Install-TestInterpreter "4.5.3"
$env:R_BINARY = "$env:RUNNER_TEMP\R-4.6.2\bin\x64\Rterm.exe"
Test-InstalledConsole "4.5.3" "previous-series"
Remove-Item Env:R_BINARY
Rename-Item "$env:RUNNER_TEMP\R-4.6.1" "original-unavailable"
Rename-Item "$env:RUNNER_TEMP\R-4.6.2\include" "headers-unavailable"
Test-InstalledConsole "4.6.2" "headerless"
Test-InstalledConsole "4.6.2" "automatic"

# Exercise the installed console without compilers, headers, ambient R or
# external network access. Keep loopback available to the console and Help.
$originalPath = $env:PATH
$nodeDir = Split-Path (Get-Command node.exe).Source
$bin = "$env:RUNNER_TEMP\R-4.6.2\bin\x64"
$rules = @()
try {
    foreach ($program in @($app, "$runtime\hosts\win32-x64\dialogforge-r-host.exe",
            "$bin\Rterm.exe", "$bin\Rscript.exe", "$bin\R.exe")) {
        $rules += New-NetFirewallRule -DisplayName "Offline $Product $program" -Program $program `
            -Direction Outbound -Action Block -Profile Any `
            -RemoteAddress @("0.0.0.0-126.255.255.255", "128.0.0.0-255.255.255.255", "::2-ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff")
    }
    $active = Get-NetConnectionProfile
    if (!$active -or (Get-NetFirewallProfile | Where-Object { $_.Enabled -ne "True" })) {
        throw "Cannot confirm firewall enforcement for the offline case"
    }
    $env:PATH = "$nodeDir;$env:SystemRoot\System32;$env:SystemRoot"
    if (Get-Command gcc.exe, clang.exe, cl.exe, make.exe, Rterm.exe -ErrorAction SilentlyContinue) {
        throw "Unexpected compiler or R on the clean PATH"
    }
    Test-InstalledConsole "4.6.2" "offline"
} finally {
    $env:PATH = $originalPath
    foreach ($rule in $rules) {
        Remove-NetFirewallRule -Name $rule.Name
    }
}
