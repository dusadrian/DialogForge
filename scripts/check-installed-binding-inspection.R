# Run the package's passive inspection cases against the desktop module.
local({
    api <- source("scripts/native-r-test-library.R", local = TRUE)$value()
    cases <- parse("src/runtime/providers/r/native/dialogforgeruntime/tests/binding-info.R")
    stopifnot(identical(cases[[1L]], quote(library(dialogforgeruntime))))
    for (test in cases[-1L]) {
        eval(test, envir = new.env(parent = api))
    }
})
