/**
 * WPZylos MCP — Shared TypeScript types.
 *
 * Defines the core data structures used across the entire MCP server
 * for representing framework packages, classes, methods, and analysis results.
 */

// ---------------------------------------------------------------------------
// Package Registry Types
// ---------------------------------------------------------------------------

/** Architectural layer in the WPZylos framework. */
export type PackageLayer = 'foundation' | 'feature' | 'application';

/** A single method signature extracted from a PHP class. */
export interface MethodSignature {
  name: string;
  visibility: 'public' | 'protected' | 'private';
  isStatic: boolean;
  isAbstract: boolean;
  parameters: ParameterInfo[];
  returnType: string | null;
  docblock: string | null;
  lineNumber: number;
}

/** A parameter in a method signature. */
export interface ParameterInfo {
  name: string;
  type: string | null;
  defaultValue: string | null;
  isVariadic: boolean;
  isNullable: boolean;
}

/** A PHP class/interface/trait extracted from source. */
export interface ClassInfo {
  name: string;
  namespace: string;
  fqcn: string;
  type: 'class' | 'interface' | 'trait' | 'abstract_class' | 'enum';
  extends: string | null;
  implements: string[];
  uses: string[];          // traits used
  methods: MethodSignature[];
  properties: PropertyInfo[];
  constants: ConstantInfo[];
  imports: string[];       // use statements
  filePath: string;
  docblock: string | null;
  lineCount: number;
}

/** A class property. */
export interface PropertyInfo {
  name: string;
  type: string | null;
  visibility: 'public' | 'protected' | 'private';
  isStatic: boolean;
  isReadonly: boolean;
  defaultValue: string | null;
  docblock: string | null;
}

/** A class or interface constant. */
export interface ConstantInfo {
  name: string;
  value: string;
  visibility: 'public' | 'protected' | 'private';
  docblock: string | null;
}

/** A framework package with full source intelligence. */
export interface PackageInfo {
  /** Package directory name (e.g., "wpzylos-core") */
  name: string;
  /** Short name without prefix (e.g., "core") */
  shortName: string;
  /** Human-readable description */
  description: string;
  /** Architectural layer */
  layer: PackageLayer;
  /** Composer package name */
  composerName: string;
  /** Root namespace */
  namespace: string;
  /** Dependencies (other WPZylos packages) */
  dependencies: string[];
  /** All classes/interfaces/traits in this package */
  classes: ClassInfo[];
  /** Available stubs in this package */
  stubs: StubInfo[];
  /** Absolute path to package root */
  path: string;
  /** Number of source files */
  srcFileCount: number;
  /** Key purpose / responsibility summary */
  responsibility: string;
}

/** A stub template file. */
export interface StubInfo {
  name: string;            // e.g., "provider"
  fileName: string;        // e.g., "provider.stub"
  content: string;         // raw stub content
  tokens: string[];        // replaceable tokens found (e.g., {{NAMESPACE}})
  filePath: string;        // absolute path
}

// ---------------------------------------------------------------------------
// Project Target Types
// ---------------------------------------------------------------------------

/** A validated project target (a plugin built with WPZylos). */
export interface ProjectTarget {
  /** Absolute path to the plugin root */
  path: string;
  /** Plugin slug */
  slug: string;
  /** Root namespace */
  namespace: string;
  /** Plugin name from header */
  pluginName: string;
  /** Text domain */
  textDomain: string;
  /** Detected service providers */
  providers: string[];
  /** Whether this is a valid WPZylos plugin */
  isValid: boolean;
  /** Validation errors if not valid */
  errors: string[];
}

// ---------------------------------------------------------------------------
// Analysis Types
// ---------------------------------------------------------------------------

/** Severity level for validation findings. */
export type Severity = 'error' | 'warning' | 'info';

/** A single validation finding. */
export interface Finding {
  severity: Severity;
  rule: string;
  message: string;
  file?: string;
  line?: number;
  suggestion?: string;
}

/** Result of a validation run. */
export interface ValidationResult {
  passed: boolean;
  findings: Finding[];
  summary: {
    errors: number;
    warnings: number;
    infos: number;
  };
}

// ---------------------------------------------------------------------------
// Resource Types
// ---------------------------------------------------------------------------

/** A documentation topic. */
export interface DocTopic {
  slug: string;
  title: string;
  content: string;
  filePath: string;
  category: 'concepts' | 'packages' | 'getting-started' | 'testing' | 'security' | 'other';
}
