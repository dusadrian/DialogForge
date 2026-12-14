/* Use the package's registration table for the source-loaded desktop API. */
#define R_init_dialogforgeruntime register_console_methods
#include "init.c"
#undef R_init_dialogforgeruntime

#if defined(DF_GRAPHICS)
#include <R_ext/GraphicsEngine.h>
#if R_GE_version != 16
#error Build the graphics bridge with the reviewed engine 16 headers
#endif
void attribute_visible R_init_dialogforgegraphics(DllInfo *dll)
{
    /* Only the leading engine device pointer and the callback fields shared
       by these two graphics interfaces are used by graphics-device.c. */
    int engine = R_GE_getVersion();
    if (engine != 16 && engine != 17) {
        Rf_error("Unsupported R graphics engine %d for the console adapter.", engine);
    }
    register_console_methods(dll);
}
#elif defined(DF_CONNECTIONS)
void attribute_visible R_init_dialogforgeconnections(DllInfo *dll)
{
    register_console_methods(dll);
}
#elif defined(DF_CORE)
#include "inspection.h"
#ifdef _WIN32
#include <windows.h>
#define DF_SYMBOL(name) GetProcAddress(module, name)
#else
#include <dlfcn.h>
#define DF_SYMBOL(name) dlsym(module, name)
#endif

df_inspection_api df_inspection;

/* Bind only against the interpreter already executing the module. Never
 * load a second libR, or mix incomplete sets of promise operations. */
static void resolve_inspection(void)
{
#ifdef _WIN32
    HMODULE module = GetModuleHandleW(L"R.dll");
#else
    Dl_info location;
    void *module = NULL;
    if (dladdr((void *) Rf_install, &location)) {
        module = dlopen(location.dli_fname, RTLD_NOLOAD | RTLD_LAZY);
    }
#endif
    if (!module) {
        Rf_error("Cannot locate the running R library for workspace inspection.");
    }
#define RESOLVE(field, name) df_inspection.field = (__typeof__(df_inspection.field)) DF_SYMBOL(name)
    RESOLVE(binding_type, "R_GetBindingType");
    RESOLVE(expression, "R_DelayedBindingExpression");
    RESOLVE(environment, "R_DelayedBindingEnvironment");
    if (!df_inspection.binding_type || !df_inspection.expression || !df_inspection.environment) {
        df_inspection.binding_type = NULL;
        RESOLVE(find, "Rf_findVarInFrame");
        RESOLVE(promise_expr, "R_PromiseExpr");
        RESOLVE(promise_value, "PRVALUE");
        RESOLVE(promise_env, "PRENV");
    }
    RESOLVE(map, "R_mapAttrib");
    if (!df_inspection.map) {
        RESOLVE(attributes, "ATTRIB");
    }
#undef RESOLVE
#ifndef _WIN32
    dlclose(module);
#endif
    if (!df_inspection.binding_type && (!df_inspection.find ||
        !df_inspection.promise_expr || !df_inspection.promise_value || !df_inspection.promise_env)) {
        Rf_error("R lacks a complete binding inspection interface.");
    }
    if (!df_inspection.map && !df_inspection.attributes) {
        Rf_error("R lacks an attribute inspection interface.");
    }
}

void attribute_visible R_init_dialogforgeruntime(DllInfo *dll)
{
    resolve_inspection();
    register_console_methods(dll);
}
#else
#error Choose a desktop module
#endif
