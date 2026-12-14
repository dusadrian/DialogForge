/* R is loaded only after the selected installation is known. The interrupt
   sender runs without loading R. The R provider owns the command protocol. */
#define WIN32_LEAN_AND_MEAN
#define Win32
#define R_NO_REMAP
#include <windows.h>
#include <fcntl.h>
#include <io.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <R.h>
#include <Rinternals.h>
#include <Rembedded.h>
#include <R_ext/RStartup.h>
#include <R_ext/Parse.h>
#include "../dialogforgeruntime/src/console-host.h"

/* Bind the declarations from the frontend headers, including data exports.
   Resolve every required address before calling into R. */
#define R_FUNCTIONS(X) \
    X(getDLLVersion) X(R_setStartTime) X(R_DefParamsEx) X(R_SetParams) \
    X(getRUser) X(freeRUser) X(get_R_HOME) X(free_R_HOME) \
    X(R_common_command_line) X(R_set_command_line_arguments) X(readconsolecfg) \
    X(setup_Rmainloop) X(Rf_endEmbeddedR) X(R_CheckUserInterrupt) X(Rf_error) \
    X(Rf_protect) X(Rf_unprotect) X(Rf_mkString) X(R_ParseVector) \
    X(Rf_lang2) X(Rf_install) X(R_tryEval) X(Rf_xlength) X(VECTOR_ELT)

#define ADDRESS(name) __typeof__(&name) name;
static struct {
    R_FUNCTIONS(ADDRESS)
    ADDRESS(GA_initapp)
    ADDRESS(UserBreak)
    ADDRESS(R_GlobalEnv)
    ADDRESS(R_NilValue)
} api;
#undef ADDRESS

static HMODULE open_library(const wchar_t *directory, const wchar_t *name)
{
    wchar_t file[32768], actual[32768];
    int count = swprintf(file, 32768, L"%ls\\%ls", directory, name);
    if (count < 0 || count >= 32768) {
        return NULL;
    }
    HMODULE module = LoadLibraryExW(file, NULL,
        LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR | LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!module || GetModuleFileNameW(module, actual, 32768) != (DWORD)count ||
        _wcsicmp(actual, file)) {
        return NULL;
    }
    return module;
}

static int load_runtime(void)
{
    wchar_t directory[32768];
    DWORD length = GetEnvironmentVariableW(L"DM_R_BIN", directory, 32768);
    if (!length || length >= 32768) {
        return 0;
    }
    for (DWORD i = 0; i < length; ++i) {
        if (directory[i] == L'/') {
            directory[i] = L'\\';
        }
    }
    /* Preload companions so packages linking against them get this same R.
       R.dll imports Rblas on stock x64 installations. */
    if (GetModuleHandleW(L"R.dll") || GetModuleHandleW(L"Rblas.dll") ||
        GetModuleHandleW(L"Riconv.dll") || GetModuleHandleW(L"Rlapack.dll") ||
        GetModuleHandleW(L"Rgraphapp.dll")) {
        return 0;
    }
    HMODULE r = open_library(directory, L"R.dll");
    if (!r) {
        return 0;
    }
    HMODULE graph = open_library(directory, L"Rgraphapp.dll");
    if (!graph || !open_library(directory, L"Rlapack.dll") ||
        !open_library(directory, L"Riconv.dll") || !open_library(directory, L"Rblas.dll")) {
        return 0;
    }
#define REQUIRE(name) \
    api.name = (__typeof__(api.name))(void *)GetProcAddress(r, #name); \
    if (!api.name) { fprintf(stderr, "Missing R export %s\n", #name); return 0; }
    R_FUNCTIONS(REQUIRE)
    REQUIRE(UserBreak)
    REQUIRE(R_GlobalEnv)
    REQUIRE(R_NilValue)
#undef REQUIRE
    api.GA_initapp = (__typeof__(api.GA_initapp))(void *)GetProcAddress(graph, "GA_initapp");
    const char *expected = getenv("DM_R_VERSION");
    return api.GA_initapp && expected && !strcmp(api.getDLLVersion(), expected);
}

static HANDLE interrupt;
static df_console_reader reader;

static void process_events(void)
{
    if (WaitForSingleObject(interrupt, 0) == WAIT_OBJECT_0) {
        *api.UserBreak = 1;
    }
}

static BOOL WINAPI control(DWORD signal)
{
    return (signal == CTRL_C_EVENT || signal == CTRL_BREAK_EVENT) && SetEvent(interrupt);
}

static void write_console(const char *bytes, int count, int channel)
{
    FILE *stream = channel ? stderr : stdout;
    fwrite(bytes, 1, count, stream);
    fflush(stream);
}

static int read_input(const char *prompt, unsigned char *buffer, int size, int history)
{
    HANDLE input = GetStdHandle(STD_INPUT_HANDLE);
    DWORD kind = GetFileType(input);
    int used = 0;
    write_console(prompt, (int)strlen(prompt), 0);
    while (used + 1 < size) {
        process_events();
        api.R_CheckUserInterrupt();
        DWORD available;
        if (kind == FILE_TYPE_PIPE) {
            if (!PeekNamedPipe(input, NULL, 0, NULL, &available, NULL)) {
                if (GetLastError() == ERROR_BROKEN_PIPE) {
                    break;
                }
                api.Rf_error("Windows console input failed.");
            }
            if (!available) {
                Sleep(10);
                continue;
            }
        } else if (kind == FILE_TYPE_CHAR && WaitForSingleObject(input, 10) == WAIT_TIMEOUT) {
            continue;
        }
        DWORD count;
        if (!ReadFile(input, buffer + used, 1, &count, NULL) || !count || buffer[used++] == '\n') {
            break;
        }
    }
    buffer[used] = 0;
    return used > 0;
}

static df_console_reader get_reader(void) { return reader; }
static void set_reader(df_console_reader value) { reader = value; }

__declspec(dllexport) const df_console_host_bridge *dialogforge_console_bridge(void)
{
    static const df_console_host_bridge bridge = { 1, get_reader, set_reader };
    return &bridge;
}

static int read_console(const char *prompt, unsigned char *buffer, int size, int history)
{
    return reader(prompt, buffer, size, history);
}

static int confirm(const char *message)
{
    unsigned char reply[16];
    if (!read_console(message, reply, sizeof(reply), 0)) {
        return 0;
    }
    return reply[0] == 'y' || reply[0] == 'Y' ? 1 :
        reply[0] == 'n' || reply[0] == 'N' ? -1 : 0;
}

static void show_message(const char *message) { fprintf(stderr, "%s\n", message); }
static void busy(int state) {}

static int launch(int argc, char **argv)
{
    structRstart startup;
    api.R_setStartTime();
    if (api.R_DefParamsEx(&startup, RSTART_VERSION)) {
        fprintf(stderr, "Selected R rejected the console startup structure.\n");
        return 2;
    }
    startup.rhome = api.get_R_HOME();
    startup.home = api.getRUser();
    if (!startup.rhome || !startup.home) {
        return 2;
    }
    reader = read_input;
    startup.CharacterMode = LinkDLL;
    startup.EmitEmbeddedUTF8 = FALSE;
    startup.ReadConsole = read_console;
    startup.WriteConsole = NULL;
    startup.WriteConsoleEx = write_console;
    startup.CallBack = process_events;
    startup.ShowMessage = show_message;
    startup.YesNoCancel = confirm;
    startup.Busy = busy;
    startup.R_Quiet = TRUE;
    startup.R_Interactive = FALSE;
    startup.SaveAction = SA_NOSAVE;

    int count = argc;
    char **args = malloc(sizeof(char *) * (argc + 1));
    if (!args) {
        return 2;
    }
    memcpy(args, argv, sizeof(char *) * (argc + 1));
    api.R_common_command_line(&count, args, &startup);
    const char *expression = NULL, *file = NULL;
    for (int i = 1; i < count; ++i) {
        if (!strcmp(args[i], "--args")) {
            break;
        }
        if (!strcmp(args[i], "--no-readline")) {
            continue;
        }
        if (expression || file) {
            free(args);
            return 2;
        }
        if (!strcmp(args[i], "-e") && i + 1 < count) {
            expression = args[++i];
        } else if (!strncmp(args[i], "--file=", 7)) {
            file = args[i] + 7;
        } else if ((!strcmp(args[i], "-f") || !strcmp(args[i], "--file")) && i + 1 < count) {
            file = args[++i];
        } else {
            free(args);
            return 2;
        }
    }
    free(args);
    if (!expression && !file) {
        return 2;
    }
    SetConsoleCP(CP_UTF8);
    SetConsoleOutputCP(CP_UTF8);
    api.R_SetParams(&startup);
    api.freeRUser(startup.home);
    api.free_R_HOME(startup.rhome);
    api.R_set_command_line_arguments(argc, argv);
    api.GA_initapp(0, NULL);
    api.readconsolecfg();
    api.setup_Rmainloop();

    int error = 0;
    if (file) {
        SEXP name = api.Rf_protect(api.Rf_mkString(file));
        SEXP call = api.Rf_protect(api.Rf_lang2(api.Rf_install("source"), name));
        api.R_tryEval(call, *api.R_GlobalEnv, &error);
    } else {
        ParseStatus status;
        SEXP text = api.Rf_protect(api.Rf_mkString(expression));
        SEXP parsed = api.Rf_protect(api.R_ParseVector(text, -1, &status, *api.R_NilValue));
        error = status != PARSE_OK;
        for (R_xlen_t i = 0; !error && i < api.Rf_xlength(parsed); ++i) {
            api.R_tryEval(api.VECTOR_ELT(parsed, i), *api.R_GlobalEnv, &error);
        }
    }
    api.Rf_unprotect(2);
    api.Rf_endEmbeddedR(error);
    return error ? 1 : 0;
}

int main(int argc, char **argv)
{
    char name[80];
    if (argc == 3 && !strcmp(argv[1], "--interrupt-pid")) {
        char *end;
        unsigned long pid = strtoul(argv[2], &end, 10);
        if (!pid || *end) {
            return 2;
        }
        snprintf(name, sizeof(name), "Local\\DialogForgeRInterrupt-%lu", pid);
        HANDLE event = OpenEventA(EVENT_MODIFY_STATE, FALSE, name);
        if (!event) {
            return 1;
        }
        int result = SetEvent(event) ? 0 : 1;
        CloseHandle(event);
        return result;
    }
    if (!load_runtime()) {
        fprintf(stderr, "Cannot bind the selected Windows R installation.\n");
        return 2;
    }
    if (argc == 2 && !strcmp(argv[1], "--version")) {
        printf("R version %s (DialogForge Windows console host)\n", api.getDLLVersion());
        return 0;
    }
    _setmode(_fileno(stdout), _O_BINARY);
    _setmode(_fileno(stderr), _O_BINARY);
    snprintf(name, sizeof(name), "Local\\DialogForgeRInterrupt-%lu", GetCurrentProcessId());
    interrupt = CreateEventA(NULL, FALSE, FALSE, name);
    if (!interrupt || GetLastError() == ERROR_ALREADY_EXISTS) {
        return 2;
    }
    SetConsoleCtrlHandler(control, TRUE);
    int result = launch(argc, argv);
    CloseHandle(interrupt);
    return result;
}
