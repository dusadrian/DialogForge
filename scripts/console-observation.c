/* Test-only measurements. Never expose or preserve the wrapper's backing SEXP
   in R, since doing so would itself create the extra reference under test. */
#define R_NO_REMAP
#include <R.h>
#include <Rinternals.h>
#include <R_ext/Rdynload.h>
#include <R_ext/Visibility.h>
#include <stdio.h>

/* Qualification only. Compare the selected SDK with the exact 64-bit
   fields used by the packaged bridges, without inspecting private buffers
   or requiring headers on a user's machine. */
#include <stddef.h>
#include <R_ext/Connections.h>
#include <R_ext/GraphicsEngine.h>

#if R_CONNECTIONS_VERSION != 1 || (R_GE_version != 16 && R_GE_version != 17)
#error Review the new R interface before qualifying the console bridges
#endif

#define CHECK_FIELD(type, field, offset, width) \
    _Static_assert(offsetof(type, field) == offset && sizeof(((type *)0)->field) == width, \
        "Changed R interface: " #type "." #field)

CHECK_FIELD(struct Rconn, blocking, 52, 4);
CHECK_FIELD(struct Rconn, canread, 40, 4);
CHECK_FIELD(struct Rconn, canwrite, 44, 4);
CHECK_FIELD(struct Rconn, destroy, 80, 8);
CHECK_FIELD(struct Rconn, fflush, 128, 8);
CHECK_FIELD(struct Rconn, isopen, 32, 4);
CHECK_FIELD(struct Rconn, text, 28, 4);
CHECK_FIELD(struct Rconn, vfprintf, 88, 8);
CHECK_FIELD(struct Rconn, write, 144, 8);
CHECK_FIELD(GEDevDesc, dev, 0, 8);
CHECK_FIELD(DevDesc, deviceSpecific, 176, 8);
CHECK_FIELD(DevDesc, activate, 216, 8);
CHECK_FIELD(DevDesc, circle, 224, 8);
CHECK_FIELD(DevDesc, clip, 232, 8);
CHECK_FIELD(DevDesc, deactivate, 248, 8);
CHECK_FIELD(DevDesc, locator, 256, 8);
CHECK_FIELD(DevDesc, line, 264, 8);
CHECK_FIELD(DevDesc, metricInfo, 272, 8);
CHECK_FIELD(DevDesc, mode, 280, 8);
CHECK_FIELD(DevDesc, newPage, 288, 8);
CHECK_FIELD(DevDesc, polygon, 296, 8);
CHECK_FIELD(DevDesc, polyline, 304, 8);
CHECK_FIELD(DevDesc, rect, 312, 8);
CHECK_FIELD(DevDesc, path, 320, 8);
CHECK_FIELD(DevDesc, raster, 328, 8);
CHECK_FIELD(DevDesc, cap, 336, 8);
CHECK_FIELD(DevDesc, size, 344, 8);
CHECK_FIELD(DevDesc, strWidth, 352, 8);
CHECK_FIELD(DevDesc, text, 360, 8);
CHECK_FIELD(DevDesc, onExit, 368, 8);
CHECK_FIELD(DevDesc, getEvent, 376, 8);
CHECK_FIELD(DevDesc, newFrameConfirm, 384, 8);
CHECK_FIELD(DevDesc, textUTF8, 400, 8);
CHECK_FIELD(DevDesc, strWidthUTF8, 408, 8);
CHECK_FIELD(DevDesc, eventHelper, 432, 8);
CHECK_FIELD(DevDesc, holdflush, 440, 8);
CHECK_FIELD(DevDesc, setPattern, 472, 8);
CHECK_FIELD(DevDesc, releasePattern, 480, 8);
CHECK_FIELD(DevDesc, setClipPath, 488, 8);
CHECK_FIELD(DevDesc, releaseClipPath, 496, 8);
CHECK_FIELD(DevDesc, setMask, 504, 8);
CHECK_FIELD(DevDesc, releaseMask, 512, 8);
CHECK_FIELD(DevDesc, defineGroup, 528, 8);
CHECK_FIELD(DevDesc, useGroup, 536, 8);
CHECK_FIELD(DevDesc, releaseGroup, 544, 8);
CHECK_FIELD(DevDesc, stroke, 552, 8);
CHECK_FIELD(DevDesc, fill, 560, 8);
CHECK_FIELD(DevDesc, fillStroke, 568, 8);
CHECK_FIELD(DevDesc, capabilities, 576, 8);
CHECK_FIELD(DevDesc, glyph, 584, 8);
CHECK_FIELD(DevDesc, close, 240, 8);
#undef CHECK_FIELD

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
