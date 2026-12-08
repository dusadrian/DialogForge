export interface RuntimeControlRequestInput {
    id: string;
    method: string;
    transportNonce?: string;
    params?: Record<string, unknown>;
}


const dedicatedRuntimeRequestPrefix = "DMRUNTIME1";
const arrayParamSeparator = "\u001f";


export const createRuntimeControlRequestSizeLimit = function(maxRequestBytes = 262144) {
    if (!Number.isSafeInteger(maxRequestBytes) || maxRequestBytes < 512 || maxRequestBytes > 16777216) {
        throw new Error("Unsupported runtime request payload limit.");
    }
    const encoder = new TextEncoder();
    return {
        check: function(encodedRequest: string): void {
            if (encoder.encode(encodedRequest).byteLength > maxRequestBytes) {
                throw new Error("runtime-session-request-too-large");
            }
        }
    };
};


const safeEncode = function(value: unknown): string {
    try {
        return encodeURIComponent(String(value ?? ""));
    }
    catch {
        return "";
    }
};


export const encodeRuntimeControlOutputCapture = function(
    encodedRequest: string,
    capture: { outputCaptureName: string; outputCaptureSession: string }
): string {
    const payload = JSON.parse(encodedRequest);
    return JSON.stringify({
        ...payload,
        outputCaptureName: safeEncode(capture.outputCaptureName),
        outputCaptureSession: safeEncode(capture.outputCaptureSession)
    });
};


const encodeArray = function(value: unknown): string {
    return Array.isArray(value) ? value.join(arrayParamSeparator) : "";
};


const encodeRecord = function(value: unknown): {
    names: string;
    values: string;
} {
    const entries = value && typeof value === "object" && !Array.isArray(value)
        ? Object.entries(value as Record<string, unknown>)
        : [];

    return {
        names: entries.map(([name]) => name).join(arrayParamSeparator),
        values: entries.map(([, entry]) => String(entry ?? "")).join(arrayParamSeparator)
    };
};


const encodeCategories = function(value: unknown): {
    values: string;
    labels: string;
    missing: string;
} {
    const categories = Array.isArray(value) ? value : [];

    return {
        values: categories.map((entry) => {
            const category = entry && typeof entry === "object"
                ? entry as Record<string, unknown>
                : {};

            return String(category.value ?? "");
        }).join(arrayParamSeparator),
        labels: categories.map((entry) => {
            const category = entry && typeof entry === "object"
                ? entry as Record<string, unknown>
                : {};

            return String(category.label ?? "");
        }).join(arrayParamSeparator),
        missing: categories.map((entry) => {
            const category = entry && typeof entry === "object"
                ? entry as Record<string, unknown>
                : {};

            return category.isMissing === true ? "1" : "0";
        }).join(arrayParamSeparator)
    };
};


const encodeMissingRange = function(value: unknown): {
    minimum: string;
    maximum: string;
} {
    if (value === null) {
        return {
            minimum: "__NULL__",
            maximum: "__NULL__"
        };
    }

    if (value && typeof value === "object") {
        const range = value as Record<string, unknown>;

        return {
            minimum: String(range.min ?? ""),
            maximum: String(range.max ?? "")
        };
    }

    return {
        minimum: "",
        maximum: ""
    };
};


const encodeAttributeChanges = function(value: unknown): string {
    if (!Array.isArray(value)) {
        throw new Error("Invalid attribute changes");
    }

    return value.map((change) => {
        return [
            change.source, change.name, change.type, change.value,
            change.remove === true ? "1" : "0",
            change.previousType ?? "", change.previousValue ?? ""
        ].map((field) => "v" + encodeURIComponent(String(field))).join("\u001f");
    }).join("\u001e");
};


export const encodeRuntimeControlRequest = function(
    request: RuntimeControlRequestInput,
    token = ""
): string {
    const params = request.params || {};
    const hasType = Object.prototype.hasOwnProperty.call(params, "type");
    const hasMeasure = Object.prototype.hasOwnProperty.call(params, "measure");
    const hasLabel = Object.prototype.hasOwnProperty.call(params, "label");
    const hasWidth = Object.prototype.hasOwnProperty.call(params, "width");
    const hasDecimals = Object.prototype.hasOwnProperty.call(
        params,
        "decimals"
    );
    const hasAlign = Object.prototype.hasOwnProperty.call(params, "align");
    const hasCategories = Object.prototype.hasOwnProperty.call(
        params,
        "categories"
    );
    const hasMissingRange = Object.prototype.hasOwnProperty.call(
        params,
        "missingRange"
    );
    const categories = encodeCategories(params.categories);
    const missingRange = encodeMissingRange(params.missingRange);
    const coreSelections = encodeRecord(params.coreSelections);

    return JSON.stringify({
        prefix: safeEncode(dedicatedRuntimeRequestPrefix),
        id: safeEncode(request.id),
        method: safeEncode(request.method),
        ...(request.transportNonce ? { transportNonce: safeEncode(request.transportNonce) } : {}),
        ...(request.method === "workspace.column_clipboard_page" ? {
            clipboardKey: safeEncode(params.key),
            retainClipboardKey: safeEncode(params.retainKey),
            includeLabels: safeEncode(params.includeLabels ? "1" : "0")
        } : {}),
        auth: safeEncode(token),
        code: safeEncode(params.code),
        outputCaptureName: safeEncode(params.outputCaptureName),
        outputCaptureSession: safeEncode(params.outputCaptureSession),
        mode: safeEncode(params.mode),
        outputWidth: safeEncode(params.outputWidth),
        ...(params.planInput ? { planInput: safeEncode(params.planInput) } : {}),
        timeoutMs: safeEncode(params.timeoutMs),
        sessionId: safeEncode(params.sessionId),
        diagnosticSession: safeEncode(params.diagnosticSession),
        topic: safeEncode(params.topic),
        package: safeEncode(params.package),
        requestPrefix: safeEncode(params.prefix),
        cursorColumn: safeEncode(params.cursorColumn),
        includeInternals: safeEncode(params.includeInternals ? "1" : ""),
        forceRefresh: safeEncode(params.forceRefresh ? "1" : ""),
        path: safeEncode(params.path),
        reader: safeEncode(params.reader),
        nrows: safeEncode(params.nrows),
        binary: safeEncode(params.binary ? "1" : ""),
        header: safeEncode(
            params.header === false
                ? "0"
                : params.header === true
                    ? "1"
                    : ""
        ),
        rowNames: safeEncode(params.rowNames),
        sep: safeEncode(params.sep),
        quote: safeEncode(params.quote),
        dec: safeEncode(params.dec),
        naStrings: safeEncode(params.naStrings),
        skip: safeEncode(params.skip),
        stripWhite: safeEncode(params.stripWhite ? "1" : ""),
        commentChar: safeEncode(params.commentChar),
        fileEncoding: safeEncode(params.fileEncoding),
        parentId: safeEncode(params.parentId),
        promptId: safeEncode(params.promptId),
        reply: safeEncode(params.reply),
        names: safeEncode(encodeArray(params.names)),
        name: safeEncode(params.name),
        oldName: safeEncode(params.oldName),
        newName: safeEncode(params.newName),
        nextName: safeEncode(params.nextName),
        targetName: safeEncode(params.targetName),
        variableName: safeEncode(params.variableName),
        variableNames: safeEncode(encodeArray(params.variableNames)),
        xVariableName: safeEncode(params.xVariableName),
        yVariableName: safeEncode(params.yVariableName),
        solutionName: safeEncode(params.solutionName),
        branch: safeEncode(params.branch),
        model: safeEncode(params.model),
        ambiguity: safeEncode(params.ambiguity),
        title: safeEncode(params.title),
        legend: safeEncode(
            params.legend === false
                ? "0"
                : params.legend === true
                    ? "1"
                    : ""
        ),
        useLabels: safeEncode(
            params.useLabels === false ? "0" : params.useLabels === true ? "1" : ""
        ),
        coreSelectionNames: safeEncode(coreSelections.names),
        coreSelectionValues: safeEncode(coreSelections.values),
        ...(params.necessity ? { necessity: safeEncode(params.necessity) } : {}),
        thresholds: safeEncode(encodeArray(params.thresholds)),
        thresholdNames: safeEncode(encodeArray(params.thresholdNames)),
        variant: safeEncode(params.variant),
        logistic: safeEncode(params.logistic ? "1" : ""),
        ecdf: safeEncode(params.ecdf ? "1" : ""),
        idm: safeEncode(params.idm),
        below: safeEncode(params.below),
        above: safeEncode(params.above),
        increasing: safeEncode(params.increasing === false ? "0" : "1"),
        bell: safeEncode(params.bell ? "1" : ""),
        decreasing: safeEncode(params.decreasing ? "1" : "0"),
        naLast: safeEncode(params.naLast === false ? "0" : "1"),
        emptyLast: safeEncode(params.emptyLast === false ? "0" : "1"),
        hasType: safeEncode(hasType ? "1" : ""),
        type: safeEncode(params.type),
        hasMeasure: safeEncode(hasMeasure ? "1" : ""),
        measure: safeEncode(params.measure),
        hasLabel: safeEncode(hasLabel ? "1" : ""),
        label: safeEncode(params.label),
        hasCategories: safeEncode(hasCategories ? "1" : ""),
        categoryValues: safeEncode(categories.values),
        categoryLabels: safeEncode(categories.labels),
        categoryMissing: safeEncode(categories.missing),
        hasAttributeChanges: safeEncode(params.attributeChanges !== undefined ? "1" : ""),
        attributeChanges: params.attributeChanges !== undefined
            ? safeEncode(encodeAttributeChanges(params.attributeChanges))
            : "",
        hasMissingRange: safeEncode(hasMissingRange ? "1" : ""),
        missingRangeMin: safeEncode(missingRange.minimum),
        missingRangeMax: safeEncode(missingRange.maximum),
        hasWidth: safeEncode(hasWidth ? "1" : ""),
        width: safeEncode(params.width),
        hasDecimals: safeEncode(hasDecimals ? "1" : ""),
        decimals: safeEncode(params.decimals),
        hasAlign: safeEncode(hasAlign ? "1" : ""),
        align: safeEncode(params.align),
        row: safeEncode(params.row),
        column: safeEncode(params.column),
        position: safeEncode(params.position),
        value: safeEncode(params.value),
        rowStart: safeEncode(params.rowStart),
        rowCount: safeEncode(params.rowCount),
        columnCount: safeEncode(params.columnCount),
        start: safeEncode(params.start),
        nth: safeEncode(params.nth),
        count: safeEncode(params.count),
        columns: safeEncode(encodeArray(params.columns))
    });
};
