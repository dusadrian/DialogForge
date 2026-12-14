#ifndef DF_OUTPUT_CONNECTION_H
#define DF_OUTPUT_CONNECTION_H
#include <R_ext/Connections.h>

typedef struct df_output_connection {
    SEXP owner;
    unsigned char channel;
    int selecting;
    Rconnection connection;
    struct df_output_connection *next;
} df_output_connection;

df_output_connection *df_output_state(Rconnection connection);
SEXP df_open_output_connection(const char *description, const char *type,
    SEXP owner, unsigned char channel,
    size_t (*write_bytes)(const void *, size_t, size_t, Rconnection),
    int (*flush)(Rconnection));
int df_output_is_writable(SEXP target);
size_t df_message_output_forward(SEXP target, const void *bytes, size_t length);
int df_message_output_flush(Rconnection connection);
#endif
