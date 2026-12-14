#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#define R_NO_REMAP
#include <R.h>
#include <Rinternals.h>
#include <R_ext/Connections.h>
#include <R_ext/Utils.h>
#include <string.h>

#if defined(__EMSCRIPTEN__)
#include <emscripten/emscripten.h>
#elif defined(_WIN32)
#include <windows.h>
#else
#include <time.h>
#endif

#if R_CONNECTIONS_VERSION != 1
#error Unsupported R connection ABI for DialogForge transport prototype
#endif

static double df_frame_clock(void)
{
#if defined(__EMSCRIPTEN__)
    return emscripten_get_now() / 1000.0;
#elif defined(_WIN32)
    return (double)GetTickCount64() / 1000.0;
#else
    struct timespec now;
    if (clock_gettime(CLOCK_MONOTONIC, &now)) {
        Rf_error("DialogForge transport clock is unavailable.");
    }
    return (double)now.tv_sec + (double)now.tv_nsec / 1000000000.0;
#endif
}

static SEXP df_input_result(const char *status, const unsigned char *buffer, size_t used)
{
    SEXP result = PROTECT(Rf_allocVector(VECSXP, 2));
    SEXP names = PROTECT(Rf_allocVector(STRSXP, 2));
    SEXP bytes = PROTECT(Rf_allocVector(RAWSXP, (R_xlen_t)used));
    if (used) {
        memcpy(RAW(bytes), buffer, used);
    }
    SET_STRING_ELT(names, 0, Rf_mkChar("status"));
    SET_STRING_ELT(names, 1, Rf_mkChar("bytes"));
    SET_VECTOR_ELT(result, 0, Rf_mkString(status));
    SET_VECTOR_ELT(result, 1, bytes);
    Rf_setAttrib(result, R_NamesSymbol, names);
    UNPROTECT(3);
    return result;
}

SEXP df_read_bounded_request(SEXP connection, SEXP maximum)
{
    if (TYPEOF(maximum) != INTSXP || XLENGTH(maximum) != 1 ||
        INTEGER(maximum)[0] < 512 || INTEGER(maximum)[0] > 16777216) {
        Rf_error("Invalid DialogForge bounded input limit.");
    }
    Rconnection input = R_GetConnection(connection);
    if (!input->isopen || !input->canread || input->text || !input->blocking) {
        Rf_error("DialogForge bounded input requires an open blocking binary reader.");
    }
    const size_t limit = (size_t)INTEGER(maximum)[0];
    unsigned char *buffer = (unsigned char *)R_alloc(limit + 1, sizeof(unsigned char));
    size_t used = 0;
    const double deadline = df_frame_clock() + 3.0;
    for (;;) {
        if (df_frame_clock() >= deadline) {
            return df_input_result("deadline", NULL, 0);
        }
        if ((used & 4095U) == 0) {
            R_CheckUserInterrupt();
        }
        unsigned char byte;
        // R's socket connection retains its own bounded read-ahead buffer.
        // Request one byte so this routine never consumes the next frame.
        if (R_ReadConnection(input, &byte, 1) != 1) {
            return df_input_result(used ? "truncated" : "closed_or_failed", NULL, 0);
        }
        if (df_frame_clock() >= deadline) {
            return df_input_result("deadline", NULL, 0);
        }
        if (byte == '\n') {
            if (used && buffer[used - 1] == '\r') {
                used--;
            }
            return df_input_result("line", buffer, used);
        }
        if (byte == 0) {
            return df_input_result("invalid_nul", NULL, 0);
        }
        if (used >= limit) {
            // Permit only the optional CR immediately before the final LF.
            if (used == limit && byte == '\r') {
                buffer[used++] = byte;
                continue;
            }
            return df_input_result("too_large", NULL, 0);
        }
        buffer[used++] = byte;
    }
}

SEXP df_write_runtime_frame(SEXP connection, SEXP bytes)
{
    if (TYPEOF(bytes) != RAWSXP || XLENGTH(bytes) < 1 || XLENGTH(bytes) > 16777217) {
        Rf_error("Invalid DialogForge outbound frame.");
    }
    Rconnection output = R_GetConnection(connection);
    if (!output->isopen || !output->canwrite || output->text || !output->blocking) {
        Rf_error("DialogForge checked output requires an open blocking binary writer.");
    }
    size_t length = (size_t)XLENGTH(bytes);
    size_t written = 0;
    const double deadline = df_frame_clock() + 3.0;
    while (written < length) {
        R_CheckUserInterrupt();
        if (df_frame_clock() >= deadline) {
            return Rf_ScalarLogical(FALSE);
        }
        const size_t remaining = length - written;
        const size_t count = remaining > 65536 ? 65536 : remaining;
        const size_t accepted = R_WriteConnection(output, RAW(bytes) + written, count);
        // A short write may have delivered a prefix. Never resend it here.
        if (accepted != count) {
            return Rf_ScalarLogical(FALSE);
        }
        written += accepted;
    }
    return Rf_ScalarLogical(TRUE);
}
