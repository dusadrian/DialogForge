#!/bin/sh
# Maintainer build. R_INCLUDE contains the baseline interface definitions.
# R_CONFIG supplies the target's platform-specific Rconfig.h.
set -eu
: "${R_INCLUDE:?Supply the R 4.5 include directory}"
: "${R_CONFIG:=$R_INCLUDE/Rconfig.h}"
target=$1
output=$2
root=src/runtime/providers/r/native
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
mkdir -p "$output" "$stage/include"
cp -R "$R_INCLUDE/." "$stage/include/"
cp "$R_CONFIG" "$stage/include/Rconfig.h"
cp "$root"/dialogforgeruntime/src/*.[ch] "$stage/"
cp "$root/portable/adapter.c" "$stage/"
build_module() (
    name=$1
    role=$2
    base=$3
    shift 3
    output=$(cd "$output" && pwd)
    cd "$stage"
    set -- -O2 -Wall -DDF_DESKTOP "-DDF_$role" -I"$stage/include" -I"$stage" adapter.c "$@"
    case "$target" in
        darwin-arm64|darwin-x64)
            arch=arm64
            if test "$target" = darwin-x64; then arch=x86_64; fi
            clang -arch "$arch" -mmacosx-version-min=13.0 -bundle -undefined dynamic_lookup \
                "$@" -o "$output/$name.so" ;;
        linux-arm64|linux-x64)
            case "$target/$(uname -m)" in
                linux-arm64/aarch64|linux-x64/x86_64) ;;
                *) echo "Incorrect Linux target" >&2; exit 1 ;;
            esac
            cc -shared -fPIC -D_GNU_SOURCE "$@" -ldl -o "$output/$name.so" ;;
        win32-x64)
            : "${R_DLL:?Supply the Windows x64 R.dll import library or DLL}"
            "${LLVM_MINGW_ROOT:?Use the Windows build workspace}/bin/x86_64-w64-mingw32-clang" \
                -shared -Wl,--no-insert-timestamp,--image-base,$base -s \
                "$@" "$R_DLL" -o "$output/$name.dll" ;;
        *) echo "Unknown target $target" >&2; exit 1 ;;
    esac
)

build_module dialogforgeruntime CORE 0x2b4560000 binding-info.c bounded-input.c stored-graph.c stored-list.c
build_module dialogforgeconnections CONNECTIONS 0x2b4660000 frame-transport.c message-output.c output-capture.c output-connection.c
build_module dialogforgegraphics GRAPHICS 0x2b4760000 graphics-device.c
