#ifndef _WIN32
#define _POSIX_C_SOURCE 200809L
#endif
#define R_NO_REMAP
#define R_INTERFACE_PTRS
#include <R.h>
#include <Rinternals.h>
#ifndef _WIN32
#include <Rinterface.h>
#else
__declspec(dllimport) extern Rboolean R_Interactive;
#endif
#include <R_ext/Rdynload.h>
#include <R_ext/Visibility.h>
#include <R_ext/Utils.h>
#include <string.h>
#include "console-host.h"

/* R exports the frontend entry point, but older Unix headers declare only
   ptr_R_ReadConsole. Keep its signature explicit for strict C compilers. */
extern int R_ReadConsole(const char *, unsigned char *, int, int);

#ifdef _WIN32
#include <windows.h>
#endif

/* Thin platform access to the callback slot. Scope ownership and unwind
   recovery below are the same implementation on every host. */
#ifdef _WIN32
static const df_console_host_bridge *df_windows_console_bridge(void)
{
    typedef const df_console_host_bridge *(*df_bridge_accessor)(void);
    df_bridge_accessor accessor = (df_bridge_accessor)GetProcAddress(
        GetModuleHandleW(NULL), "dialogforge_console_bridge"
    );
    const df_console_host_bridge *bridge = accessor ? accessor() : NULL;
    if (!bridge || bridge->version != 1 || !bridge->get_reader || !bridge->set_reader) {
        Rf_error("DialogForge console input requires its version-pinned Windows R host.");
    }
    return bridge;
}
#endif

static df_console_reader df_current_console_reader(void)
{
#ifdef _WIN32
    return df_windows_console_bridge()->get_reader();
#else
    return ptr_R_ReadConsole;
#endif
}

static void df_set_console_reader(df_console_reader reader)
{
#ifdef _WIN32
    df_windows_console_bridge()->set_reader(reader);
#else
    ptr_R_ReadConsole = reader;
#endif
}

typedef struct {
    SEXP evaluate;
    SEXP read_reply;
    df_console_reader previous;
    Rboolean reading;
} df_console_scope;

static df_console_scope *active_console_scope = NULL;

typedef struct {
    df_console_scope *scope;
    const char *prompt;
} df_console_reply;

static SEXP df_get_console_reply(void *data)
{
    df_console_reply *request = data;
    request->scope->reading = TRUE;
    SEXP prompt = PROTECT(Rf_mkString(request->prompt));
    SEXP call = PROTECT(Rf_lang2(request->scope->read_reply, prompt));
    SEXP result = Rf_eval(call, R_GlobalEnv);
    UNPROTECT(2);
    return result;
}

static void df_finish_console_reply(void *data, Rboolean jump)
{
    df_console_reply *request = data;
    request->scope->reading = FALSE;
}

static int df_read_scoped_console(const char *prompt, unsigned char *buffer, int capacity, int history)
{
    df_console_scope *scope = active_console_scope;
    if (!scope || scope->reading || capacity < 2) {
        Rf_error("DialogForge console input has no available request owner.");
    }
    df_console_reply request = { scope, prompt };
    SEXP reply = PROTECT(R_UnwindProtect(
        df_get_console_reply, &request, df_finish_console_reply, &request, NULL
    ));
    if (TYPEOF(reply) != STRSXP || XLENGTH(reply) != 1 || STRING_ELT(reply, 0) == NA_STRING) {
        Rf_error("DialogForge console input did not return one reply.");
    }
    const char *text = Rf_translateCharUTF8(STRING_ELT(reply, 0));
    size_t length = strlen(text);
    if (length > (size_t)capacity - 2) {
        Rf_error("DialogForge console reply exceeds this R reader's byte limit.");
    }
    memcpy(buffer, text, length);
    buffer[length] = '\n';
    buffer[length + 1] = 0;
    UNPROTECT(1);
    return 1;
}

static SEXP df_evaluate_with_console_owner(void *data)
{
    df_console_scope *scope = data;
    active_console_scope = scope;
    df_set_console_reader(df_read_scoped_console);
    SEXP call = PROTECT(Rf_lang1(scope->evaluate));
    SEXP result = Rf_eval(call, R_GlobalEnv);
    UNPROTECT(1);
    return result;
}

static void df_release_console_owner(void *data, Rboolean jump)
{
    df_console_scope *scope = data;
    df_set_console_reader(scope->previous);
    active_console_scope = NULL;
}

SEXP df_with_runtime_console_input(SEXP evaluate, SEXP read_reply)
{
    if (TYPEOF(evaluate) != CLOSXP || TYPEOF(read_reply) != CLOSXP || active_console_scope) {
        Rf_error("DialogForge console input requires one exclusive evaluation owner.");
    }
    df_console_scope scope = { evaluate, read_reply, df_current_console_reader(), FALSE };
    return R_UnwindProtect(
        df_evaluate_with_console_owner, &scope, df_release_console_owner, &scope, NULL
    );
}

/* Host console mechanics only. Calling through R's console interface keeps
   physical interrupts on the R stack, outside an eval_js error translator. */
typedef struct {
    const char *prompt;
    unsigned char *buffer;
    int capacity;
    Rboolean interactive;
    df_console_reader console_reader;
    Rboolean host_transport;
} df_console_read;

static SEXP df_read_host_console(void *data)
{
    df_console_read *request = data;
    /* Evaluators temporarily disable R interactivity. The physical host console
       still exists; select its interactive branch only for this bounded read. */
    R_Interactive = TRUE;
    if (active_console_scope && (active_console_scope->reading || request->host_transport)) {
        df_set_console_reader(active_console_scope->previous);
    }
    return Rf_ScalarInteger(R_ReadConsole(request->prompt, request->buffer, request->capacity, 0));
}

static void df_restore_console_interactivity(void *data, Rboolean jump)
{
    df_console_read *request = data;
    R_Interactive = request->interactive;
    df_set_console_reader(request->console_reader);
}

SEXP df_read_runtime_console_line(SEXP prompt, SEXP maximum, SEXP host_transport)
{
    if (TYPEOF(prompt) != STRSXP || ALTREP(prompt) || XLENGTH(prompt) != 1 ||
        STRING_ELT(prompt, 0) == NA_STRING || TYPEOF(maximum) != INTSXP ||
        XLENGTH(maximum) != 1 || INTEGER(maximum)[0] < 512 ||
        INTEGER(maximum)[0] > 16777216 || TYPEOF(host_transport) != LGLSXP ||
        XLENGTH(host_transport) != 1 || LOGICAL(host_transport)[0] == NA_LOGICAL) {
        Rf_error("Invalid DialogForge host console request.");
    }
    const size_t limit = (size_t)INTEGER(maximum)[0];
    const size_t capacity = limit + 2;
    unsigned char *buffer = (unsigned char *)R_alloc(capacity, sizeof(unsigned char));
    memset(buffer, 0, capacity);
    df_console_read request = {
        Rf_translateCharUTF8(STRING_ELT(prompt, 0)), buffer, (int)capacity,
        R_Interactive, df_current_console_reader(), LOGICAL(host_transport)[0]
    };
    SEXP read_result = R_UnwindProtect(
        df_read_host_console, &request, df_restore_console_interactivity, &request, NULL
    );
    if (!INTEGER(read_result)[0]) {
        Rf_error("DialogForge host console closed without a reply.");
    }
    size_t used = 0;
    while (used < capacity && buffer[used]) {
        used++;
    }
    if (!used || used == capacity || buffer[used - 1] != '\n') {
        Rf_error("DialogForge host console returned an incomplete reply.");
    }
    used--;
    if (used && buffer[used - 1] == '\r') {
        used--;
    }
    if (used > limit) {
        Rf_error("DialogForge host console reply exceeded its limit.");
    }
    return Rf_ScalarString(Rf_mkCharLenCE((const char *)buffer, (int)used, CE_UTF8));
}
