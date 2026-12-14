#!/usr/bin/env bash
# Use the same packaged application after switching the runner's R installation.
set -euo pipefail
product=$1
stage=$2
out="$RUNNER_TEMP/$product"
arch=$(node -p process.arch)
platform=macos
display=(env)
if [[ "$RUNNER_OS" == Linux ]]; then
    platform=linux
    display=(xvfb-run -a)
fi

if [[ "$stage" == original ]]; then
    npm run sdk:core
    mkdir -p external-product/node_modules/@dialogforge
    cp -R dist/sdk/core external-product/node_modules/@dialogforge/core
    npm run build -- --product-path ./external-product --platform "$platform" --arch "$arch" --output-dir "$out"
    if [[ "$platform" == macos ]]; then
        mkdir "$out/installed"
        hdiutil attach "$out"/*.dmg -readonly -nobrowse -mountpoint "$out/volume"
        ditto "$out/volume/$product.app" "$out/installed/$product.app"
        hdiutil detach "$out/volume"
    else
        (cd "$out" && ./*.AppImage --appimage-extract >/dev/null)
    fi
fi

if [[ "$platform" == macos ]]; then
    app="$out/installed/$product.app/Contents/MacOS/$product"
    resources="$out/installed/$product.app/Contents/Resources"
else
    app="$out/squashfs-root/$product"
    if [[ ! -x "$app" ]]; then app="$out/squashfs-root/${product,,}"; fi
    resources="$out/squashfs-root/resources"
fi
runtime="$resources/app.asar.unpacked/r-runtime"
test ! -d "$runtime/native"
if [[ "$stage" == original ]]; then
    shasum -a 256 "$app" "$resources/app.asar" "$runtime"/adapters/*/dialogforgeruntime.* > "$out/hashes"
fi
shasum -a 256 -c "$out/hashes"

# Include transitive native dependencies in a fresh library for each R.
export R_LIBS_USER="$RUNNER_TEMP/packages-$stage"
mkdir -p "$R_LIBS_USER"
Rscript --vanilla -e '
    packages <- c("later", "jsonlite", "digest", "cli", "rlang", "askpass", "admisc", "declared", "venn", "QCA")
    type <- if (Sys.info()[["sysname"]] == "Darwin") "binary" else "source"
    install.packages(packages, type = type, repos = "https://cloud.r-project.org", Ncpus = 3)
    stopifnot(all(vapply(packages, requireNamespace, logical(1), quietly = TRUE)))'
export DIALOGFORGE_EXPECT_R_HOME="$(R RHOME)"
export DIALOGFORGE_R_BINARY="$DIALOGFORGE_EXPECT_R_HOME/bin/R"
export DIALOGFORGE_RSCRIPT_BINARY="$DIALOGFORGE_EXPECT_R_HOME/bin/Rscript"
export DIALOGFORGE_EXPECT_R_VERSION=$(Rscript --vanilla -e 'cat(as.character(getRversion()))')
if [[ "$stage" == original ]]; then
    test "$DIALOGFORGE_EXPECT_R_VERSION" == 4.5.3
else
    test "$DIALOGFORGE_EXPECT_R_VERSION" == 4.6.2
fi
if [[ "$product" == DialogQCA ]]; then export DIALOGFORGE_EXPECT_QCA=1; fi
"${display[@]}" node scripts/verify-console-command-parity.js --host native --electron-app "$app" --timeout-ms 60000
