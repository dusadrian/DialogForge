# Build the test-only altrepprobe DLL for the target runtime before sourcing.
# The same source is intended for native R and WebR; no R-level mock is used.
local({
    dll_path <- Sys.getenv("DIALOGFORGE_ALTREP_PROBE_DLL")
    if (!nzchar(dll_path)) {
        stop("Set DIALOGFORGE_ALTREP_PROBE_DLL to the test-only compiled fixture.")
    }
    dll <- dyn.load(dll_path)
    make_probe <- getNativeSymbolInfo("make_probe", PACKAGE = dll)
    count <- getNativeSymbolInfo("callback_count", PACKAGE = dll)
    make_wrapped_probe <- getNativeSymbolInfo("make_wrapped_probe", PACKAGE = dll)
    value <- .Call(make_probe)
    before <- .Call(count)
    invisible(length(value))
    stopifnot(.Call(count) > before)

    runtime <- new.env(parent = globalenv())
    runtime$opts <- list()
    runtime$runtime_native_api <- if (is.element("dialogforgeruntime", loadedNamespaces())) {
        asNamespace("dialogforgeruntime")
    } else {
        source("scripts/native-r-test-library.R", local = TRUE)$value()
    }
    for (file in c(
        "runtimePrelude.R", "runtimeBindingInspection.R", "runtimeWorkspaceCore.R",
        "runtimeDatasetCore.R", "runtimeDatasetStateCore.R"
    )) {
        sys.source(file.path("src/runtime/providers/r/r-sources", file), runtime)
    }
    runtime$runtime_diagnostic_count <- runtime$runtime_diagnostic_mark <- function(...) NULL
    name <- "DF_altrep_probe"
    stopifnot(!exists(name, .GlobalEnv, inherits = FALSE))
    on.exit(rm(list = name, envir = .GlobalEnv), add = TRUE)
    runtime$runtime_global_names <- function() name

    for (candidate in list(
        value, list(value), structure(1, metadata = value),
        structure(1, first = 42L, metadata = value),
        structure(1, metadata = value, last = 42L),
        structure(list(column = value), class = "data.frame", row.names = c(NA_integer_, -3L))
    )) {
        assign(name, candidate, .GlobalEnv)
        before <- .Call(count)
        snapshot <- runtime$workspace_snapshot()
        update <- runtime$collect_workspace_update(runtime$workspace_state_from_snapshot(snapshot))
        stopifnot(
            identical(snapshot$variables[[1]]$display_value, ""),
            !snapshot$variables[[1]]$has_viewer,
            identical(update$state$variables[[name]]$display_value, ""),
            !runtime$workspace_copy_value_is_reusable(candidate),
            .Call(count) == before
        )
    }
    assign(name, 1:3, .GlobalEnv)
    stopifnot(identical(runtime$workspace_snapshot()$variables[[1]]$display_value, "1, 2, 3"))

    # Exercise Positron's locked-wrapper case and measure storage before and
    # after each observation. Only the diagnostic DLL reads reference counts.
    storage_probe <- Sys.getenv("DIALOGFORGE_STORAGE_PROBE_DLL")
    if (nzchar(storage_probe)) {
        measure <- getNativeSymbolInfo("observe_storage", PACKAGE = dyn.load(storage_probe))
        observe <- function() .Call(measure, get(name, .GlobalEnv, inherits = FALSE))
        original_digest <- runtime$workspace_digest_func
        for (hash in list(original_digest, NULL)) {
            runtime$workspace_digest_func <- hash
            for (expression in list(
                quote(drop(matrix(as.double(1:64), ncol = 1))),
                quote(1:100000)
            )) {
                assign(name, eval(expression), .GlobalEnv)
                before <- observe()
                snapshot <- runtime$workspace_snapshot()
                stopifnot(identical(before, observe()))
                a <- get(name, .GlobalEnv) + 1
                locked <- observe()
                update <- runtime$collect_workspace_update(runtime$workspace_state_from_snapshot(snapshot))
                stopifnot(identical(locked, observe()))
                b <- get(name, .GlobalEnv) + 2
                stopifnot(identical(b, a + 1))
            }
        }
        runtime$workspace_digest_func <- original_digest
        cat("Workspace observation preserved backing storage, reference counts and materialization.\n")
    }

    # Base attribute assignment wraps long compact sequences. These are stock
    # R representations, not foreign callback-backed ALTREP implementations.
    for (candidate in list(
        structure(1:10000, label = "Integer wrapper"),
        structure(2147483648:2147493647, label = "Real wrapper"),
        structure(rep("Survey text", 10000L), label = "String wrapper")
    )) {
        stopifnot(runtime$runtime_stored_graph_is_inspectable(candidate))
    }

    # Accepting a stock wrapper must not accept a foreign ALTREP inside it.
    wrapper_template <- structure(1:10000, label = "Stock wrapper template")
    wrapped_probe <- .Call(make_wrapped_probe, wrapper_template)
    before <- .Call(count)
    stopifnot(
        !runtime$runtime_stored_graph_is_inspectable(wrapped_probe),
        .Call(count) == before
    )

    # A real survey can exceed 4096 structural nodes through column metadata
    # alone. Keep both snapshot paths eligible without stripping any metadata.
    survey_column <- structure(
        rep("RO", 1846L),
        label = "Country",
        spss_metadata = list(
            format = "A2", measure = "nominal", alignment = "left", width = 2L
        ),
        date = FALSE,
        class = c("declared", "character")
    )
    survey <- structure(
        rep(list(survey_column), 338L),
        names = paste0("v", seq_len(338L)),
        row.names = c(NA_integer_, -1846L),
        class = "data.frame"
    )
    assign(name, survey, .GlobalEnv)
    survey_before <- serialize(survey, NULL)
    snapshot <- runtime$workspace_snapshot()
    update <- runtime$collect_workspace_update(runtime$workspace_state_from_snapshot(snapshot))
    stopifnot(
        snapshot$variables[[1]]$has_viewer,
        update$state$variables[[name]]$has_viewer,
        identical(serialize(get(name, .GlobalEnv), NULL), survey_before)
    )
    # Insert the hostile vector without data.frame replacement inspecting it.
    unsafe_survey <- unclass(survey)
    unsafe_survey[338L] <- list(wrapped_probe)
    class(unsafe_survey) <- "data.frame"
    before <- .Call(count)
    stopifnot(
        !runtime$runtime_stored_graph_is_inspectable(unsafe_survey),
        .Call(count) == before
    )

    # Use the same helpers as Variables and Data edits, with declared present.
    # Small vectors do not exercise R's long-sequence wrapper representation.
    if (!requireNamespace("declared", quietly = TRUE)) {
        stop("Editor wrapper acceptance requires the declared package.")
    }
    frame <- as.data.frame(setNames(
        rep(list(seq_len(10000L)), 80L), paste0("v", seq_len(80L))
    ))
    frame$v1[1L] <- 11L
    attr(frame$v1, "label") <- "Viewport fixture"
    assign(name, frame, .GlobalEnv)
    previous <- runtime$workspace_snapshot()
    stopifnot(previous$variables[[1]]$has_viewer)
    metadata <- runtime$workspace_dataset_update_variable(name, "v1", label = "Updated viewport label")
    cell <- runtime$workspace_dataset_update_cell(name, 1L, "v1", "42")
    stopifnot(metadata$ok, cell$ok)
    updated <- runtime$collect_workspace_update(runtime$workspace_state_from_snapshot(previous))
    snapshot <- runtime$workspace_snapshot()
    stored <- get(name, .GlobalEnv, inherits = FALSE)
    stopifnot(
        snapshot$variables[[1]]$has_viewer,
        updated$state$variables[[name]]$has_viewer,
        runtime$runtime_stored_graph_is_inspectable(stored),
        stored$v1[1L] == 42L,
        identical(attr(stored$v1, "label"), "Updated viewport label")
    )

    # Member discovery reads only stored names/class and the requested pointer.
    # It must not visit an ALTREP child or an unrelated callback-backed attribute.
    members <- structure(list(alpha = value), unrelated = value)
    before <- .Call(count)
    fields <- runtime$runtime_native_api$stored_list_fields(members, "alpha")
    stopifnot(
        fields$inspectable, identical(fields$names, "alpha"),
        !runtime$runtime_native_api$stored_list_fields(fields$value)$inspectable,
        .Call(count) == before
    )
    cat("Stock wrappers remain visible after editor writes; foreign ALTREP callbacks stayed unchanged during automatic inspection.\n")
    # Keep the DLL loaded until this disposable R session ends: ALTREP instances
    # retain class/method pointers into it even after their bindings disappear.
})
