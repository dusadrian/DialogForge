# Load the physical interfaces independently. The full console requires all
# three. Never substitute a module from the user's library or another session.
runtime_load_native_adapter <- function(directory, sources) {
    module_names <- c("dialogforgeruntime", "dialogforgeconnections", "dialogforgegraphics")
    files <- file.path(directory, paste0(module_names, .Platform$dynlib.ext))
    if (any(is.element(module_names, names(getLoadedDLLs())))) {
        stop("A different console adapter is already loaded.")
    }
    if (!all(file.exists(files))) {
        stop("Missing console module: ", basename(files[!file.exists(files)][1L]))
    }

    modules <- lapply(files, function(file) {
        module <- dyn.load(file, local = TRUE, now = TRUE)
        if (
            !identical(normalizePath(module[["path"]]), normalizePath(file)) ||
            !identical(module[["dynamicLookup"]], FALSE)
        ) {
            stop("Unexpected native console module: ", file)
        }
        module
    })
    runtime_bind_console_routines(modules, sources)
}


runtime_bind_console_routines <- function(modules, sources) {
    api <- new.env(parent = baseenv())
    for (module in modules) {
        routines <- getDLLRegisteredRoutines(module)[[".Call"]]
        for (name in names(routines)) {
            binding <- paste0("C_", name)
            if (exists(binding, envir = api, inherits = FALSE)) {
                stop("Duplicate native console operation: ", name)
            }
            assign(binding, routines[[name]], envir = api)
        }
    }
    for (name in c("binding-info.R", "bounded-input.R", "output-capture.R")) {
        sys.source(file.path(sources, name), envir = api)
    }
    lockEnvironment(api, bindings = TRUE)
    api
}
