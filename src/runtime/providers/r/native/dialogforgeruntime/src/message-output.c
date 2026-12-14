#define R_NO_REMAP
#include <R.h>
#include <Rinternals.h>
#include "output-connection.h"
#include <stdint.h>
#include <stdio.h>

typedef struct {
    df_output_connection *output;
    SEXP call;
} df_message_selection;

static SEXP df_message_output_select(void *data)
{
    df_message_selection *selection = data;
    return Rf_eval(selection->call, R_BaseEnv);
}

static void df_message_output_selection_done(void *data, Rboolean jumped)
{
    df_message_selection *selection = data;
    selection->output->selecting = 0;
}

static size_t df_message_output_write(const void *bytes, size_t size, size_t count,
                                       Rconnection connection)
{
    df_output_connection *output = df_output_state(connection);
    if (size && count > SIZE_MAX / size) {
        Rf_error("DialogForge message output size overflow.");
    }
    if (output->selecting) {
        Rf_error("Message output selection cannot write to its own connection.");
    }

    SEXP call = PROTECT(Rf_lang1(VECTOR_ELT(output->owner, 2)));
    df_message_selection selection = { output, call };
    output->selecting = 1;
    SEXP selected = PROTECT(R_UnwindProtect(
        df_message_output_select, &selection,
        df_message_output_selection_done, &selection, NULL
    ));
    if (TYPEOF(selected) != LGLSXP || XLENGTH(selected) != 1 ||
        LOGICAL(selected)[0] == NA_LOGICAL) {
        UNPROTECT(2);
        Rf_error("Message output selector must return one non-missing logical value.");
    }

    SEXP target = VECTOR_ELT(output->owner, LOGICAL(selected)[0] ? 0 : 1);
    size_t length = size * count;
    size_t written = df_message_output_forward(target, bytes, length);
    UNPROTECT(2);
    if (written != length) {
        Rf_error("DialogForge message output forwarding was incomplete.");
    }
    return count;
}

SEXP df_message_output_open(SEXP stdout_connection, SEXP stderr_connection, SEXP selector)
{
    if (!Rf_inherits(stdout_connection, "connection") ||
        !Rf_inherits(stderr_connection, "connection") ||
        !Rf_isFunction(selector)) {
        Rf_error("Message output requires two open connections and a selector function.");
    }
    if (Rf_asInteger(stdout_connection) <= 2 || Rf_asInteger(stderr_connection) <= 2) {
        Rf_error("Message output destinations must be explicit non-console connections.");
    }
    if (!df_output_is_writable(stdout_connection) || !df_output_is_writable(stderr_connection)) {
        Rf_error("Message output destinations must be open writable connections.");
    }

    SEXP targets = PROTECT(Rf_allocVector(VECSXP, 3));
    SET_VECTOR_ELT(targets, 0, stdout_connection);
    SET_VECTOR_ELT(targets, 1, stderr_connection);
    SET_VECTOR_ELT(targets, 2, selector);
    SEXP result = df_open_output_connection(
        "DialogForge message output", "dialogforge_message_output",
        targets, 0, df_message_output_write, df_message_output_flush
    );
    UNPROTECT(1);
    return result;
}
