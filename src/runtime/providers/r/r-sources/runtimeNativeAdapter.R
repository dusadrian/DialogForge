# The native frontend supplies the physical module. Source the same wrappers
# that are compiled into the WebR archive in this session's R interpreter.
runtime_load_native_adapter <- function(directory, sources) {
    file <- file.path(directory, paste0("dialogforgeruntime", .Platform$dynlib.ext))
    if (is.element("dialogforgeruntime", names(getLoadedDLLs()))) {
        stop("A different console adapter is already loaded.")
    }
    module <- dyn.load(file, local = TRUE, now = TRUE)
    if (!identical(normalizePath(module[["path"]]), normalizePath(file))) {
        stop("Unexpected native console adapter path.")
    }

    runtime_bind_console_routines(module, sources)
}


runtime_bind_console_routines <- function(module, sources) {
    api <- new.env(parent = baseenv())
    routines <- getDLLRegisteredRoutines(module)[[".Call"]]
    for (name in names(routines)) {
        assign(paste0("C_", name), routines[[name]], envir = api)
    }
    for (name in c("binding-info.R", "bounded-input.R", "output-capture.R")) {
        sys.source(file.path(sources, name), envir = api)
    }
    lockEnvironment(api, bindings = TRUE)
    api
}
