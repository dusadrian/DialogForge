#!/bin/sh
# Maintainer build, launched by _WindowsBuild/bin/build-r-console.
set -eu
cd "$(dirname "$0")/.."
sdk="${WINDOWS_BUILD_ROOT:?Use windows-env}/build/windows-release/r-console"
tools="${LLVM_MINGW_ROOT:?Use windows-env}/bin/x86_64-w64-mingw32"
output=${1:?Specify a fresh staging directory}
mkdir "$output"
output=$(cd "$output" && pwd)
native=src/runtime/providers/r/native
sources="$native/dialogforgeruntime/src"
host="$output/dialogforge-r-host.exe"
"$tools-windres" -I "$sources" -i "$sources/windows-console-host.rc" -o "$output/resource.o"
"$tools-clang" -s -O2 -Wall -I"$sdk/4.6.1/include" \
    -Wl,--stack,10485760,--no-insert-timestamp -o "$host" \
    "$native/windows/host.c" "$output/resource.o"
R_INCLUDE="$sdk/4.5.3/include" R_CONFIG="$sdk/4.5.3/include/Rconfig.h" \
    R_DLL="$sdk/4.6.1/libR.dll.a" sh scripts/build-r-console-adapter.sh win32-x64 "$output"
"$tools-clang" --version
for file in "$host" "$output"/*.dll; do
    "$tools-objdump" -p "$file" > "$file.headers"
    grep 'DLL Name:' "$file.headers"
done
shasum -a 256 "$host" "$output"/*.dll
grep -q 'dialogforge_console_bridge' "$host.headers"
if grep 'DLL Name:' "$host.headers" | grep -Eiv 'DLL Name: (KERNEL32|api-ms-win-crt-[a-z0-9-]+)\.dll$'; then
    echo "Unexpected Windows console host dependency" >&2
    exit 1
fi
for module in dialogforgeruntime dialogforgeconnections dialogforgegraphics; do
    headers="$output/$module.dll.headers"
    grep -q "R_init_$module" "$headers"
    grep -qi 'DLL Name: R\.dll$' "$headers"
    if grep 'DLL Name:' "$headers" | grep -Eiv 'DLL Name: (KERNEL32|api-ms-win-crt-[a-z0-9-]+|R)\.dll$'; then
        echo "Unexpected dependency in $module" >&2
        exit 1
    fi
done
if grep -E 'R_new_custom_connection|R_.*Connection|GEgetDevice|R_GE_getVersion' "$output/dialogforgeruntime.dll.headers"; then
    echo "Console core depends on connection or graphics interfaces" >&2
    exit 1
fi
