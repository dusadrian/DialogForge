/* Test-only measurements. Never expose or preserve the wrapper's backing SEXP
   in R, since doing so would itself create the extra reference under test. */
#define R_NO_REMAP
#include <R.h>
#include <Rinternals.h>
#include <R_ext/Rdynload.h>
#include <R_ext/Visibility.h>
#include <stdio.h>

/* Diagnostic export removed from the public headers in R 4.6. */
extern int (REFCNT)(SEXP);

static SEXP observe_storage(SEXP value)
{
    SEXP data = ALTREP(value) ? R_altrep_data1(value) : value;
    char identity[64];
    snprintf(identity, sizeof(identity), "%p", (void *)data);
    int references = REFCNT(data);
    int allocated = DATAPTR_OR_NULL(value) != NULL;
    SEXP result = PROTECT(Rf_allocVector(VECSXP, 4));
    SET_VECTOR_ELT(result, 0, Rf_mkString(identity));
    SET_VECTOR_ELT(result, 1, Rf_ScalarInteger(references));
    SET_VECTOR_ELT(result, 2, Rf_ScalarLogical(allocated));
    SET_VECTOR_ELT(result, 3, Rf_ScalarLogical(ALTREP(value)));
    UNPROTECT(1);
    return result;
}

static const R_CallMethodDef methods[] = {
    {"observe_storage", (DL_FUNC) &observe_storage, 1},
    {NULL, NULL, 0}
};

void attribute_visible R_init_observation(DllInfo *dll)
{
    R_registerRoutines(dll, NULL, methods, NULL, NULL);
    R_useDynamicSymbols(dll, FALSE);
    R_forceSymbols(dll, TRUE);
}
