#ifndef DF_INSPECTION_H
#define DF_INSPECTION_H

#include <Rversion.h>

#ifdef DF_DESKTOP
/* The desktop build uses the 4.5 headers. These declarations match the
 * additional public Rinternals.h API introduced in R 4.6. */
typedef enum {
    R_BindingTypeUnbound = 0,
    R_BindingTypeValue = 1,
    R_BindingTypeMissing = 2,
    R_BindingTypeDelayed = 3,
    R_BindingTypeForced = 4,
    R_BindingTypeActive = 5
} R_BindingType_t;

typedef struct {
    R_BindingType_t (*binding_type)(SEXP, SEXP);
    SEXP (*expression)(SEXP, SEXP);
    SEXP (*environment)(SEXP, SEXP);
    SEXP (*find)(SEXP, SEXP);
    SEXP (*promise_value)(SEXP);
    SEXP (*promise_expr)(SEXP);
    SEXP (*promise_env)(SEXP);
    SEXP (*map)(SEXP, SEXP (*)(SEXP, SEXP, void *), void *);
    SEXP (*attributes)(SEXP);
} df_inspection_api;

extern df_inspection_api df_inspection;
#define DF_BINDING_API 1
#define DF_PROMISE_API 1
#define R_GetBindingType df_inspection.binding_type
#define R_DelayedBindingExpression df_inspection.expression
#define R_DelayedBindingEnvironment df_inspection.environment
#define Rf_findVarInFrame df_inspection.find
#define PRVALUE df_inspection.promise_value
#define R_PromiseExpr df_inspection.promise_expr
#define PRENV df_inspection.promise_env
#define R_mapAttrib df_inspection.map
#define ATTRIB df_inspection.attributes
#elif R_VERSION >= R_Version(4, 6, 0)
#define DF_BINDING_API 1
#define DF_PROMISE_API 0
#else
#define DF_BINDING_API 0
#define DF_PROMISE_API 1
#endif

/* Keep callback traversal and early termination identical on both hosts. */
static inline void df_visit_attributes(SEXP value,
    SEXP (*visit)(SEXP, SEXP, void *), void *data)
{
#if DF_BINDING_API
#ifdef DF_DESKTOP
    if (df_inspection.map)
#endif
    {
        R_mapAttrib(value, visit, data);
        return;
    }
#endif
#if DF_PROMISE_API
    for (SEXP item = ATTRIB(value); item != R_NilValue; item = CDR(item)) {
        if (visit(TAG(item), CAR(item), data) != NULL) {
            break;
        }
    }
#endif
}
#endif
