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

    makeActiveBinding("active", function() stop("Active binding invoked."), environment())
    stopifnot(
        identical(namespace$binding_info(environment(), "active")$state, "active"),
        identical(namespace$stored_list_fields(list(check = 42L), "check")$value, 42L),
        identical(namespace$match_stored_names("x", c("y", "x")), 2L),
        namespace$stored_graph_is_inspectable(1:10000)
    )

    compiled <- compiler::cmpfun(function() value)
    target <- list2env(list(value = 42L), parent = baseenv())
    rebound <- namespace$rebind_compiled_closure(compiled, target)
    stopifnot(
        namespace$closure_is_compiled(rebound),
        identical(environment(rebound), target),
        identical(rebound(), 42L)
    )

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

    journal <- tempfile()
    capture <- namespace$open_output_capture(journal)
    to_stdout <- TRUE
    proxy <- namespace$open_message_output(
        capture$stdout, capture$stderr, function() to_stdout
    )
    cat("out", file = proxy)
    to_stdout <- FALSE
    cat("err", file = proxy)
    flush(proxy)
    close(proxy)
    seal <- namespace$seal_output_capture(capture)
    close(capture$stdout)
    close(capture$stderr)
    # A fixed wire example checks both destinations and the producer seal.
    expected <- c(
        charToRaw("DFOUT001"),
        as.raw(c(1, rep(0, 7), 1, 0, 0, 0, 3)), charToRaw("out"),
        as.raw(c(2, rep(0, 7), 2, 0, 0, 0, 3)), charToRaw("err"),
        as.raw(c(0, rep(0, 7), 3, 0, 0, 0, 0))
    )
    stopifnot(
        seal == 3,
        identical(readBin(journal, "raw", length(expected) + 1L), expected)
    )

    grDevices::pdf(NULL)
    device <- grDevices::dev.cur()
    token <- namespace$observe_graphics_device(device)
    stopifnot(namespace$graphics_device_is_current(token, device))
    grDevices::dev.off()
    stopifnot(!namespace$graphics_device_is_open(token, device))

    grDevices::pdf(NULL)
    stopifnot(!namespace$graphics_device_is_current(token, grDevices::dev.cur()))
    grDevices::dev.off()

    cat(paste(R.version$platform, getRversion(), sep = "-"))
})
