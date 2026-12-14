#define R_NO_REMAP
#include <R.h>
#include <Rinternals.h>
#include "output-connection.h"
#include <stdarg.h>
#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#if R_CONNECTIONS_VERSION != 1
#error Unsupported R connection ABI for DialogForge output
#endif

/* The R thread owns this list. Never address Rconn.private, which follows
 * the interpreter's encoding buffers. Unlink before releasing the owner so
 * reuse of an R connection slot or address cannot inherit a journal. */
static df_output_connection *open_outputs = NULL;

df_output_connection *df_output_state(Rconnection connection)
{
    for (df_output_connection *item = open_outputs; item; item = item->next) {
        if (item->connection == connection) {
            return item;
        }
    }
    Rf_error("DialogForge output connection has no owner.");
}

static void df_destroy_output_connection(Rconnection connection)
{
    df_output_connection **entry = &open_outputs;
    while (*entry) {
        df_output_connection *item = *entry;
        if (item->connection == connection) {
            *entry = item->next;
            R_ReleaseObject(item->owner);
            free(item);
            return;
        }
        entry = &item->next;
    }
}

SEXP df_open_output_connection(const char *description, const char *type,
    SEXP owner, unsigned char channel,
    size_t (*write_bytes)(const void *, size_t, size_t, Rconnection),
    int (*flush)(Rconnection))
{
    Rconnection connection;
    SEXP result = PROTECT(R_new_custom_connection(description, "w", type, &connection));
    R_PreserveObject(owner);
    df_output_connection *item = calloc(1, sizeof(*item));
    if (!item) {
        R_ReleaseObject(owner);
        Rf_error("Cannot allocate DialogForge output connection.");
    }
    item->owner = owner;
    item->channel = channel;
    item->connection = connection;
    item->next = open_outputs;
    open_outputs = item;

    /* Retain R's formatted-write callback and native byte encoding. */
    connection->destroy = df_destroy_output_connection;
    connection->isopen = TRUE;
    connection->canread = FALSE;
    connection->canwrite = TRUE;
    connection->write = write_bytes;
    connection->fflush = flush;
    UNPROTECT(1);
    return result;
}

int df_output_is_writable(SEXP target)
{
    Rconnection destination = R_GetConnection(target);
    return destination->isopen && destination->canwrite;
}

static int df_message_output_printf(Rconnection connection, const char *format, ...)
{
    va_list arguments;
    va_start(arguments, format);
    int written = connection->vfprintf(connection, format, arguments);
    va_end(arguments);
    return written;
}

size_t df_message_output_forward(SEXP target,
                                         const void *bytes, size_t length)
{
    Rconnection destination = R_GetConnection(target);
    if (!destination->text) {
        return R_WriteConnection(destination, (void *)bytes, length);
    }
    if (!destination->vfprintf) {
        Rf_error("Message output destination does not support text writes.");
    }
    if (length && memchr(bytes, '\0', length)) {
        Rf_error("Message output cannot forward embedded NUL bytes to a text connection.");
    }
    const unsigned char *next = bytes;
    size_t remaining = length;
    while (remaining) {
        int part = remaining > INT_MAX ? INT_MAX : (int)remaining;
        int written = df_message_output_printf(destination, "%.*s", part, (const char *)next);
        if (written < 0) {
            Rf_error("DialogForge message output forwarding failed.");
        }
        next += part;
        remaining -= part;
    }
    return length;
}

int df_message_output_flush(Rconnection connection)
{
    df_output_connection *output = df_output_state(connection);
    for (int index = 0; index < 2; index++) {
        Rconnection destination = R_GetConnection(VECTOR_ELT(output->owner, index));
        if (destination->fflush && destination->fflush(destination) != 0) {
            return EOF;
        }
    }
    return 0;
}
