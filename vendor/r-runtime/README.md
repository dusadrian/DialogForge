# Prebuilt R runtime helpers

The versioned WebR archive and adjacent `.build.json` receipt are generated
artifacts intended to travel with the DialogForge source checkout. They are not
a second implementation. Native R and WebR compile the same package under
`src/runtime/providers/r/native/dialogforgeruntime`.

Normal web builds validate the canonical package, compiler scripts, installed
WebR SDK, toolchain selection and archive SHA256, then copy the package to
`dist/r-runtime`. No compiler, Docker image, network download or source-build
fallback is used to prepare the helper during deployment.

Regenerate with `npm run build:r-helper:webr` on a maintainer machine with R and
Docker. Include the archive and receipt whenever the matching source/build
identity changes. Never hand-edit a receipt to accept an old binary. The
canonical component licence notices remain inside the compiled package; this
distribution change does not relicense them.

Desktop products use `adapters/<os>-<cpu>/dialogforgeruntime.{so,dll}`.
The selected R loads the registered module and sources the same R wrappers
as WebR. Its exact version identifies the selected session for diagnostics
and consistency checks. There is no comparison with a build release or with
headers in the user's installation. The connection interface and graphics
callback layouts remain native dependencies. The reviewed baseline uses
connection API 1 and graphics engines 16 and 17. A new interface needs review.

For a maintainer rebuild, run the following for each target listed in
`adapters/manifest.json`. Use the R 4.5.3 include tree and the target's
Rconfig.h. Linux builds run on the target architecture. The Windows UCRT
cross-build also needs `R_DLL` pointing to the x64 R.dll or import library.

```sh
R_INCLUDE="$baseline" R_CONFIG="$config" sh scripts/build-r-console-adapter.sh "$target" "$stage/$target"
```

After assembling the five builds in a fresh stage, generate a candidate
receipt outside the checkout. Compare the hashes, qualify the exact staged
bytes across the supported R installations and promote the reviewed files
and receipt together. A receipt records identity. It cannot prove behavior.

```sh
node -e 'const a = require("./scripts/r-console-adapters"); console.log(JSON.stringify(a.adapterReceipt(process.cwd(), process.argv[1]), null, 4))' "$stage" > "$stage/manifest.json"
```

Windows uses `hosts/win32-x64/dialogforge-r-host.exe` with the selected R home,
binary directory and runtime version. The version comparison is between discovery
and the loaded R.dll. The old executable inside the sealed package remains for
provenance. Its exact-version check is outside the new launch path. The host
receipt in `hosts/windows.json` covers the executable, bridge declaration,
resource, manifest and host source. Staging and signing check it separately.

To reproduce the unsigned x64 UCRT executable from the repository root, use the
toolchain recorded in the host receipt and set `R_INCLUDE` to the Windows R
include directory. Keep the output filename because the PE export table contains
it. Build into a fresh temporary directory and compare the SHA256 with the receipt.

```sh
sources=src/runtime/providers/r/native/dialogforgeruntime/src
output=$(mktemp -d)
x86_64-w64-mingw32-windres -I "$sources" -i "$sources/windows-console-host.rc" -o "$output/resource.o"
x86_64-w64-mingw32-gcc -mcrtdll=ucrt -s -O2 -Wall -I"$R_INCLUDE" \
    -Wl,--stack,10485760,--no-insert-timestamp -o "$output/dialogforge-r-host.exe" \
    src/runtime/providers/r/native/windows/host.c "$output/resource.o"
x86_64-w64-mingw32-objdump -p "$output/dialogforge-r-host.exe" | grep 'DLL Name'
shasum -a 256 "$output/dialogforge-r-host.exe"
```

Only Windows system and UCRT imports are expected. The ordinary product build
never compiles this executable or downloads a replacement.

The old `native/` packages, workflow and import commands remain available
for historical comparisons. Desktop builds neither stage nor consult them.
Run `npm run test:console` and the packaged console acceptance on each target
before promoting new desktop artifacts.

After a desktop build, run `npm run test:console:installed` with
`DIALOGFORGE_R_BINARY` set to the selected R executable (Rterm.exe on Windows).
The native suite needs the declared package. It builds only a test ALTREP
fixture in a temporary directory. To test an installation without development
headers, supply an appropriate fixture using `DIALOGFORGE_ALTREP_PROBE_DLL`.
