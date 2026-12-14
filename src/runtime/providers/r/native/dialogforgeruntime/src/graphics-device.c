#define R_NO_REMAP
#include <R.h>
#include <Rinternals.h>
#include <R_ext/GraphicsEngine.h>
#include <R_ext/GraphicsDevice.h>

/* Capture only the identity fields. Geometry, clipping and any trailing
 * engine-specific data do not belong to the observation. */
#define DF_DRIVER_FIELDS(FIELD) \
    FIELD(deviceSpecific) FIELD(activate) FIELD(circle) FIELD(clip) \
    FIELD(deactivate) FIELD(locator) FIELD(line) FIELD(metricInfo) \
    FIELD(mode) FIELD(newPage) FIELD(polygon) FIELD(polyline) \
    FIELD(rect) FIELD(path) FIELD(raster) FIELD(cap) \
    FIELD(size) FIELD(strWidth) FIELD(text) FIELD(onExit) \
    FIELD(getEvent) FIELD(newFrameConfirm) FIELD(textUTF8) FIELD(strWidthUTF8) \
    FIELD(eventHelper) FIELD(holdflush) FIELD(setPattern) FIELD(releasePattern) \
    FIELD(setClipPath) FIELD(releaseClipPath) FIELD(setMask) FIELD(releaseMask) \
    FIELD(defineGroup) FIELD(useGroup) FIELD(releaseGroup) FIELD(stroke) \
    FIELD(fill) FIELD(fillStroke) FIELD(capabilities) FIELD(glyph)

typedef struct {
#define DF_DECLARE(field) __typeof__(((pDevDesc)0)->field) field;
    DF_DRIVER_FIELDS(DF_DECLARE)
#undef DF_DECLARE
} df_driver_identity;

typedef struct df_graphics_observation {
    pDevDesc device;
    int number;
    int closed;
    df_driver_identity driver;
    void (*original_close)(pDevDesc);
    SEXP token;
    struct df_graphics_observation *next;
} df_graphics_observation;

static df_graphics_observation *observed_devices = NULL;

/* Geometry and clipping bounds change during ordinary drawing. Ownership
 * instead follows the driver's private state and callback identities. Compare
 * typed pointers without calling a driver or inspecting its private memory. */
static int df_graphics_driver_is_current(pDevDesc device,
    const df_graphics_observation *observation)
{
#define DF_COMPARE(field) if (device->field != observation->driver.field) { return 0; }
    DF_DRIVER_FIELDS(DF_COMPARE)
#undef DF_COMPARE
    return 1;
}

/* Traverse only live slots through R's public device API, never an unchecked
 * external index. Device numbers and allocation addresses may both be reused. */
static pDevDesc df_open_graphics_device(int number)
{
    if (number < 2 || NoDevices()) {
        return NULL;
    }
    int first = curDevice();
    int current = first;
    do {
        if (current + 1 == number) {
            pGEDevDesc engine = GEgetDevice(current);
            return engine ? engine->dev : NULL;
        }
        current = nextDevice(current);
    } while (current != first);
    return NULL;
}

static void df_remove_graphics_observation(df_graphics_observation *observation)
{
    df_graphics_observation **entry = &observed_devices;
    while (*entry) {
        if (*entry == observation) {
            *entry = observation->next;
            observation->next = NULL;
            return;
        }
        entry = &(*entry)->next;
    }
}

static void df_observed_graphics_close(pDevDesc device)
{
    df_graphics_observation *observation = observed_devices;
    while (observation && observation->device != device) {
        observation = observation->next;
    }
    if (!observation) {
        Rf_error("DialogForge graphics close has no owning observation.");
    }
    void (*original_close)(pDevDesc) = observation->original_close;
    observation->closed = 1;
    df_remove_graphics_observation(observation);
    device->close = original_close;
    /* No R callback, allocation or publication is introduced into driver close.
     * Let the original driver perform exactly its original physical cleanup. */
    if (original_close) {
        original_close(device);
    }
}

static void df_release_graphics_observation(SEXP token)
{
    df_graphics_observation *observation = R_ExternalPtrAddr(token);
    if (!observation) {
        return;
    }
    if (!observation->closed) {
        pDevDesc current = df_open_graphics_device(observation->number);
        if (current == observation->device && current->close == df_observed_graphics_close) {
            current->close = observation->original_close;
        }
        df_remove_graphics_observation(observation);
    }
    R_ClearExternalPtr(token);
    R_Free(observation);
}

static int df_graphics_device_number(SEXP which)
{
    if (TYPEOF(which) != INTSXP || ALTREP(which) || XLENGTH(which) != 1 ||
        INTEGER(which)[0] == NA_INTEGER) {
        Rf_error("Graphics observation requires one ordinary device number.");
    }
    return INTEGER(which)[0];
}

SEXP df_observe_graphics_device(SEXP which)
{
    int number = df_graphics_device_number(which);
    pDevDesc device = df_open_graphics_device(number);
    if (!device) {
        Rf_error("Cannot observe a closed or null graphics device.");
    }
    df_graphics_observation *existing = observed_devices;
    while (existing && existing->device != device) {
        existing = existing->next;
    }
    if (existing) {
        if (device->close != df_observed_graphics_close ||
            !df_graphics_driver_is_current(device, existing)) {
            Rf_error("Observed graphics device driver callbacks were replaced.");
        }
        return existing->token;
    }
    SEXP tag = Rf_install("dialogforge.graphics.observation");
    SEXP token = PROTECT(R_MakeExternalPtr(NULL, tag, R_NilValue));
    df_graphics_observation *observation = R_Calloc(1, df_graphics_observation);
    observation->device = device;
#define DF_CAPTURE(field) observation->driver.field = device->field;
    DF_DRIVER_FIELDS(DF_CAPTURE)
#undef DF_CAPTURE
    observation->number = number;
    observation->original_close = device->close;
    observation->token = token;
    observation->next = observed_devices;
    R_SetExternalPtrAddr(token, observation);
    R_RegisterCFinalizerEx(token, df_release_graphics_observation, TRUE);
    observed_devices = observation;
    device->close = df_observed_graphics_close;
    UNPROTECT(1);
    return token;
}

SEXP df_graphics_device_is_current(SEXP token, SEXP which)
{
    int number = df_graphics_device_number(which);
    if (token == R_NilValue) {
        return Rf_ScalarLogical(FALSE);
    }
    if (TYPEOF(token) != EXTPTRSXP ||
        R_ExternalPtrTag(token) != Rf_install("dialogforge.graphics.observation")) {
        Rf_error("Graphics observation requires a DialogForge device token.");
    }
    df_graphics_observation *observation = R_ExternalPtrAddr(token);
    if (!observation || observation->closed || number != observation->number) {
        return Rf_ScalarLogical(FALSE);
    }
    pDevDesc current = df_open_graphics_device(number);
    return Rf_ScalarLogical(current == observation->device &&
        current && current->close == df_observed_graphics_close &&
        df_graphics_driver_is_current(current, observation));
}

/* Publication can retire while a foreign callback still uses this physical
 * device. Keep its backing resources alive until the observed device closes. */
SEXP df_graphics_device_is_open(SEXP token, SEXP which)
{
    int number = df_graphics_device_number(which);
    if (TYPEOF(token) != EXTPTRSXP ||
        R_ExternalPtrTag(token) != Rf_install("dialogforge.graphics.observation")) {
        Rf_error("Graphics lifetime requires a DialogForge device token.");
    }
    df_graphics_observation *observation = R_ExternalPtrAddr(token);
    return Rf_ScalarLogical(observation && !observation->closed &&
        number == observation->number &&
        df_open_graphics_device(number) == observation->device);
}
