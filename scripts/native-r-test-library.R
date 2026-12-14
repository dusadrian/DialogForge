# Package qualification supplies its own library. Desktop regression tests
# exercise the same source loader and registered symbols as the application.
function(root = ".", library = Sys.getenv("DIALOGFORGE_TEST_INSPECTION_LIBRARY")) {
    if (nzchar(library)) {
        api <- loadNamespace("dialogforgeruntime", lib.loc = library)
        stopifnot(identical(as.character(getNamespaceVersion(api)), "0.1.3"))
        return(api)
    }
    provider <- file.path(root, "src/runtime/providers/r")
    sys.source(file.path(provider, "r-sources/runtimeNativeAdapter.R"), environment())
    platform <- switch(Sys.info()[["sysname"]], Darwin = "darwin", Linux = "linux", Windows = "win32")
    arch <- if (startsWith(R.version$platform, "x86_64-")) "x64" else "arm64"
    directory <- Sys.getenv("DM_RUNTIME_NATIVE_LIBRARY", unset = file.path(
        root, "dist/r-runtime/adapters", paste(platform, arch, sep = "-")
    ))
    runtime_load_native_adapter(directory, file.path(provider, "native/dialogforgeruntime/R"))
}
