# Run only in the disposable --vanilla child, before starting a user session.
local({
    library <- Sys.getenv("DM_RUNTIME_NATIVE_LIBRARY")
    sys.source(file.path(Sys.getenv("DM_RUNTIME_R_DIR"), "runtimeNativeAdapter.R"), environment())
    namespace <- runtime_load_native_adapter(library, Sys.getenv("DM_RUNTIME_API_SOURCES"))
    stopifnot(
        identical(normalizePath(R.home()), normalizePath(Sys.getenv("DM_R_HOME"))),
        identical(namespace$binding_info(environment(), "namespace")$value, namespace)
    )

    delayedAssign("pending", stop("A binding was evaluated during inspection."))
    stopifnot(identical(namespace$binding_info(environment(), "pending")$state, "delayed"))

    initial <- interactive()
    reply <- namespace$with_runtime_console_input(
        function() namespace$read_runtime_console_line("input"),
        function(prompt) paste0(prompt, "-reply")
    )
    stopifnot(identical(reply, "input-reply"), identical(interactive(), initial))

    writer <- rawConnection(raw(), "wb")
    namespace$write_checked_runtime_frame(writer, "frame")
    reader <- rawConnection(rawConnectionValue(writer), "rb")
    close(writer)
    frame <- namespace$read_bounded_runtime_request(reader)
    close(reader)
    stopifnot(identical(frame$status, "line"), identical(frame$bytes, charToRaw("frame")))

    capture <- namespace$open_output_capture(tempfile())
    cat("out", file = capture$stdout)
    cat("err", file = capture$stderr)
    seal <- namespace$seal_output_capture(capture)
    close(capture$stdout)
    close(capture$stderr)
    stopifnot(seal == 3)

    grDevices::pdf(NULL)
    device <- grDevices::dev.cur()
    token <- namespace$observe_graphics_device(device)
    stopifnot(namespace$graphics_device_is_current(token, device))
    grDevices::dev.off()
    stopifnot(!namespace$graphics_device_is_open(token, device))

    cat(paste(R.version$platform, getRversion(), sep = "-"))
})
