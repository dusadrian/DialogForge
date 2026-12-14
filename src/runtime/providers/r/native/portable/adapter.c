/* Use the package's registration table for the source-loaded desktop API. */
#define R_init_dialogforgeruntime register_console_methods
#include "init.c"
#undef R_init_dialogforgeruntime
#include <R_ext/GraphicsEngine.h>
#include <R_ext/Connections.h>

#if R_CONNECTIONS_VERSION != 1 || R_GE_version != 16
#error Build the desktop adapter with the reviewed R 4.5 interfaces
#endif

void attribute_visible R_init_dialogforgeruntime(DllInfo *dll)
{
    /* Only the leading dev pointer is accessed in GEDevDesc. The DevDesc
       callback layout is shared by engines 16 and 17. Check before use. */
    int engine = R_GE_getVersion();
    if (engine != 16 && engine != 17) {
        Rf_error("Unsupported R graphics engine %d for the console adapter.", engine);
    }
    register_console_methods(dll);
}
