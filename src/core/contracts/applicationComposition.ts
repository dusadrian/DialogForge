import type {
    RuntimeCapability,
    RuntimeProviderManifest,
    RuntimeSessionSnapshot
} from "../../runtime/provider-contract/runtimeProvider";
import type { ResolvedProductLocation } from "./productLocation";
import type {
    RuntimeHostKind,
    RuntimeProviderSelection
} from "./runtimeProviderSelection";


export type LocaleStrings = Record<string, string>;


export interface ProductManifest {
    id: string;
    name: string;
    appId?: string;
    version?: string;
    autoUpdate?: ProductAutoUpdatePolicy;
    runtimeProviders?: string[];
    defaultRuntimeProvider?: string;
}


export interface ProductAutoUpdatePolicy {
    provider?: "generic";
    url?: string;
    releaseRepository?: string;
    releaseTag?: string;
}


export interface RuntimeRequirement {
    required: RuntimeCapability[];
}


export interface RPackageRequirement {
    name: string;
    minimumVersion?: string;
    minimumVersionExclusive?: boolean;
}


export interface FeatureEvaluation extends RuntimeRequirement {
    feature: string;
    label: string;
    missing: RuntimeCapability[];
    enabled: boolean;
    reason: string;
}


export interface ProductCapabilityDefinition {
    capability: string;
    labelKey?: string;
    label?: string;
    requiredRuntime?: RuntimeCapability[];
    rPackages?: string[];
    datasetNavigation?: {
        goToDialog?: string;
    };
}


export interface EvaluatedProductCapability extends ProductCapabilityDefinition {
    missing: RuntimeCapability[];
    enabled: boolean;
    reason: string;
}


export interface DialogDefinition {
    id: string;
    owner?: string;
    labelKey?: string;
    label?: string;
    requiredRuntime?: RuntimeCapability[];
    status?: string;
    targetHome?: string;
    replacement?: string;
    sourceFile?: string;
    rPackages?: RPackageRequirement[];
}


export interface FeatureEntrypoint {
    id: string;
    target: string;
    owner: string;
    label?: string;
    domTarget?: string;
    status?: string;
    targetHome?: string;
    replacement?: string;
    sourceReference?: string;
}


export interface StartupTaskDefinition {
    id: string;
    owner?: string;
    labelKey?: string;
    label?: string;
    requiredRuntime?: RuntimeCapability[];
    rPackages?: string[];
    commands?: Array<{
        text: string;
        visibility?: "visible" | "hidden";
    }>;
    replacement?: string;
    status?: string;
}


export interface ProductAboutDefinition {
    feedbackUrl?: string;
    feedbackScreenshotMaxBytes?: number;
    body: string[];
    highlights: string[];
    authorLabel: string;
    authorName: string;
    authorUrl: string;
    copyrightHolder: string;
    copyrightStartYear: number;
}


export interface ProductDialogRuntimeRequirement {
    rPackages?: RPackageRequirement[];
}


export interface ProductPackageSourcePolicy {
    cran?: string[];
    runiverse?: string[];
    both?: string[];
}


export interface ProductRuntimeStartupPolicy {
    providerId: string;
    autoStart: boolean;
    processLifecycle: boolean;
    restoreWorkspaceOnStart?: boolean;
}


export interface ProductTerminalSettingsDefinition {
    startQuiet?: boolean;
}


export interface ProductSettingsDefinition {
    dependencies: string[];
    dialogRuntimeRequirements: Record<string, ProductDialogRuntimeRequirement>;
    rPackageRequirements?: RPackageRequirement[];
    uiActionCommandVisibility?: "hidden" | "visible";
    packageSources?: ProductPackageSourcePolicy;
    runtimeStartup?: ProductRuntimeStartupPolicy;
    terminalSettings?: ProductTerminalSettingsDefinition;
}


export interface EvaluatedStartupTask extends StartupTaskDefinition {
    missing: RuntimeCapability[];
    enabled: boolean;
    reason: string;
}


export interface MenuItemDefinition {
    id: string;
    type?: string;
    labelKey?: string;
    label?: string;
    feature?: string;
    capability?: string;
    dialog?: string;
    command?: string;
    role?: string;
    accelerator?: string;
    runtimeProvider?: string;
    rPackages?: string[];
    items?: MenuItemDefinition[];
}


export interface EvaluatedMenuItem extends MenuItemDefinition {
    label: string;
    enabled: boolean;
    reason: string;
    missing: RuntimeCapability[];
    target?: DialogDefinition | FeatureEntrypoint | null;
    rPackages?: string[];
    items?: EvaluatedMenuItem[];
}

export interface AvailableLocale {
    code: string;
    label: string;
}


export interface ApplicationCompositionOptions {
    rootDir: string;
    location: ResolvedProductLocation;
    runtime?: string;
    persistedRuntimeProvider?: string;
    hostKind?: RuntimeHostKind;
    locale?: string;
}


export interface ApplicationComposition {
    rootDir: string;
    locale: string;
    availableLocales: AvailableLocale[];
    product: ProductManifest;
    location: ResolvedProductLocation;
    runtime: RuntimeProviderManifest;
    runtimeProviderSelection: RuntimeProviderSelection;
    runtimeSession: RuntimeSessionSnapshot;
    i18n: LocaleStrings;
    features: FeatureEvaluation[];
    sharedDialogs: DialogDefinition[];
    featureEntrypoints: FeatureEntrypoint[];
    productDialogs: DialogDefinition[];
    productCapabilities: EvaluatedProductCapability[];
    productAbout: ProductAboutDefinition;
    productSettings: ProductSettingsDefinition;
    startupTasks: EvaluatedStartupTask[];
    menu: EvaluatedMenuItem[];
    windowTitle: string;
    nativeWindowIconPath: string;
}
