/**
 * WPZylos MCP — Package Registry Engine.
 *
 * Discovers all WPZylos framework packages and performs deep source analysis
 * to build a complete map of every class, interface, method, property, and constant.
 *
 * This is the heart of the framework awareness layer.
 */

import { readdir, readFile, stat } from 'fs/promises';
import { join, basename } from 'path';
import fg from 'fast-glob';
import { analyzePhpFile } from './file-analyzer.js';
import { Cache } from '../core/cache.js';
import type { PackageInfo, ClassInfo, StubInfo, PackageLayer } from '../core/types.js';

const cache = new Cache();

/**
 * Hardcoded package metadata that can't be inferred from source alone.
 * Maps package short name → { layer, responsibility, description }.
 */
const PACKAGE_METADATA: Record<string, {
  layer: PackageLayer;
  responsibility: string;
  description: string;
  dependencies: string[];
}> = {
  'core': {
    layer: 'foundation',
    responsibility: 'Application lifecycle, PluginContext identity, Paths, ServiceProvider base, Cache, Support utilities (Arr/Str)',
    description: 'Core application framework — boot orchestration, plugin identity, and base abstractions',
    dependencies: [],
  },
  'container': {
    layer: 'foundation',
    responsibility: 'PSR-11 service container, dependency injection, autowiring, tagged bindings, Definition lifecycle',
    description: 'Dependency injection container (PSR-11 compliant)',
    dependencies: [],
  },
  'hooks': {
    layer: 'foundation',
    responsibility: 'HookManager for WordPress action/filter integration with automatic context-based prefixing',
    description: 'WordPress hook system integration with context-aware prefixing',
    dependencies: ['core'],
  },
  'config': {
    layer: 'foundation',
    responsibility: 'ConfigRepository (dot-notation access), EnvLoader (.env file parsing), ConfigServiceProvider',
    description: 'Configuration management and environment variable loading',
    dependencies: ['core'],
  },
  'cli-core': {
    layer: 'foundation',
    responsibility: 'Generator base class, StubCompiler (token replacement), FileWriter (safe file creation)',
    description: 'CLI code generation infrastructure — stubs, compilers, writers',
    dependencies: ['core'],
  },
  'http': {
    layer: 'feature',
    responsibility: 'Request (input handling, sanitization), Response (JSON/HTML/error factories), Pipeline (middleware), MiddlewareInterface',
    description: 'HTTP request/response handling with middleware pipeline',
    dependencies: ['core', 'security'],
  },
  'routing': {
    layer: 'feature',
    responsibility: 'Route definitions, Router (admin/frontend), AjaxRouter, RestRouter, RestDispatcher, RouteDispatcher, WPAdapter, MatchedRoute',
    description: 'Route registration and dispatching for admin, AJAX, REST, and frontend',
    dependencies: ['core', 'http', 'container'],
  },
  'views': {
    layer: 'feature',
    responsibility: 'ViewFactory, View (data binding, rendering, string casting), PhpEngine, EngineInterface, ViewsServiceProvider',
    description: 'Template rendering engine with PHP template support',
    dependencies: ['core', 'i18n'],
  },
  'validation': {
    layer: 'feature',
    responsibility: 'Validator (rule-based validation), MessageBag (error collection), FormRequest, 12 built-in rules (Required, Email, Min, Max, Numeric, Alpha, AlphaNumeric, Between, In, Url, Regex, Confirmed), extensible via RuleInterface',
    description: 'Input validation with 12 built-in rules and extensible rule system',
    dependencies: ['core', 'i18n'],
  },
  'database': {
    layer: 'feature',
    responsibility: 'Connection ($wpdb wrapper with query/select/insert/update/delete/transaction), QueryBuilder, DatabaseServiceProvider',
    description: 'Database abstraction layer wrapping WordPress $wpdb',
    dependencies: ['core'],
  },
  'migrations': {
    layer: 'feature',
    responsibility: 'Migrator (run/rollback/status), MigrationRepository (version tracking), MigrationsServiceProvider',
    description: 'Database migration system with version tracking',
    dependencies: ['core', 'database'],
  },
  'i18n': {
    layer: 'feature',
    responsibility: 'Translator (WP-based l10n), I18n helpers, I18nServiceProvider',
    description: 'Internationalization and localization helpers',
    dependencies: ['core'],
  },
  'security': {
    layer: 'feature',
    responsibility: 'Gate (capability checking), Sanitizer (input sanitization), AuthMiddleware, NonceMiddleware, RateLimiter, UploadSecurity',
    description: 'Security layer — authentication, authorization, sanitization, rate limiting',
    dependencies: ['core'],
  },
  'requirements': {
    layer: 'feature',
    responsibility: 'RequirementsChecker, RequirementsConfig, RequirementsErrorHandler, 5 requirement types (PhpVersion, WordPressVersion, PhpExtension, Plugin, Multisite)',
    description: 'Plugin requirements checking (PHP version, WP version, extensions, plugins)',
    dependencies: ['core'],
  },
  'logger': {
    layer: 'feature',
    responsibility: 'Logger (PSR-3 style logging)',
    description: 'Logging service',
    dependencies: ['core'],
  },
  'scaffold': {
    layer: 'application',
    responsibility: 'Plugin template: entry file, bootstrap/app.php, config/, app/ (PluginContext, Activator, Deactivator, Uninstaller), resources/, routes/, tests/',
    description: 'Plugin scaffold template — the starting point for new plugins',
    dependencies: ['core'],
  },
  'cli-devtool': {
    layer: 'application',
    responsibility: '17+ generator commands (MakeModel, MakeProvider, MakeController, MakeMigration, MakeMiddleware, etc.), 42 stub templates, BaseGeneratorCommand infrastructure',
    description: 'Developer CLI toolset — Artisan-style code generators',
    dependencies: ['cli-core'],
  },
  'wp-cli': {
    layer: 'application',
    responsibility: 'VendorPublishCommand, WP-CLI integration bridge',
    description: 'WP-CLI command integration',
    dependencies: ['core', 'migrations'],
  },
};

/**
 * Discover all WPZylos packages in the framework root.
 */
export async function discoverPackages(
  frameworkRoot: string,
  options?: { refresh?: boolean }
): Promise<PackageInfo[]> {
  return cache.get(
    'packages:all',
    async () => {
      const entries = await readdir(frameworkRoot, { withFileTypes: true });
      const packageDirs = entries
        .filter((e) => e.isDirectory() && e.name.startsWith('wpzylos-'))
        .map((e) => e.name)
        .sort();

      const packages: PackageInfo[] = [];

      for (const dirName of packageDirs) {
        const packagePath = join(frameworkRoot, dirName);
        const pkg = await analyzePackage(dirName, packagePath);
        if (pkg) packages.push(pkg);
      }

      return packages;
    },
    { refresh: options?.refresh }
  );
}

/**
 * Deeply analyze a single package: scan all PHP source files,
 * extract every class, method, property, and constant.
 */
async function analyzePackage(
  dirName: string,
  packagePath: string
): Promise<PackageInfo | null> {
  const shortName = dirName.replace('wpzylos-', '');
  const metadata = PACKAGE_METADATA[shortName];

  if (!metadata) {
    // Unknown package — still include with basic info
    return createBasicPackageInfo(dirName, shortName, packagePath);
  }

  // Read composer.json for namespace and composer name
  const composerInfo = await readComposerJson(packagePath);

  // Scan all PHP source files
  const srcPath = join(packagePath, 'src');
  const srcFiles = await fg('**/*.php', {
    cwd: srcPath,
    absolute: true,
    onlyFiles: true,
  }).catch(() => [] as string[]);

  // Analyze every PHP file — this is where we get DEEP awareness
  const allClasses: ClassInfo[] = [];
  for (const file of srcFiles) {
    try {
      const classes = await analyzePhpFile(file);
      allClasses.push(...classes);
    } catch {
      // Skip files that can't be parsed
    }
  }

  // Discover stubs
  const stubs = await discoverStubs(packagePath);

  return {
    name: dirName,
    shortName,
    description: metadata.description,
    layer: metadata.layer,
    composerName: composerInfo.name || `wpzylos/${shortName}`,
    namespace: composerInfo.namespace || `WPZylos\\Framework\\${pascalCase(shortName)}`,
    dependencies: metadata.dependencies,
    classes: allClasses,
    stubs,
    path: packagePath,
    srcFileCount: srcFiles.length,
    responsibility: metadata.responsibility,
  };
}

/**
 * Create basic info for an unknown package.
 */
async function createBasicPackageInfo(
  dirName: string,
  shortName: string,
  packagePath: string
): Promise<PackageInfo> {
  const composerInfo = await readComposerJson(packagePath);
  const srcPath = join(packagePath, 'src');
  const srcFiles = await fg('**/*.php', { cwd: srcPath, absolute: true }).catch(() => [] as string[]);

  const allClasses: ClassInfo[] = [];
  for (const file of srcFiles) {
    try {
      const classes = await analyzePhpFile(file);
      allClasses.push(...classes);
    } catch { /* skip */ }
  }

  return {
    name: dirName,
    shortName,
    description: composerInfo.description || `WPZylos ${shortName} package`,
    layer: 'feature',
    composerName: composerInfo.name || `wpzylos/${shortName}`,
    namespace: composerInfo.namespace || `WPZylos\\Framework\\${pascalCase(shortName)}`,
    dependencies: [],
    classes: allClasses,
    stubs: await discoverStubs(packagePath),
    path: packagePath,
    srcFileCount: srcFiles.length,
    responsibility: `WPZylos ${shortName} package`,
  };
}

/**
 * Read composer.json to extract package name and namespace.
 */
async function readComposerJson(
  packagePath: string
): Promise<{ name: string; namespace: string; description: string }> {
  try {
    const content = await readFile(join(packagePath, 'composer.json'), 'utf-8');
    const json = JSON.parse(content);
    const name = json.name || '';
    const description = json.description || '';

    // Extract root namespace from autoload PSR-4
    let namespace = '';
    const psr4 = json.autoload?.['psr-4'] || {};
    const nsKeys = Object.keys(psr4);
    if (nsKeys.length > 0) {
      namespace = nsKeys[0].replace(/\\$/, '');
    }

    return { name, namespace, description };
  } catch {
    return { name: '', namespace: '', description: '' };
  }
}

/**
 * Discover stub files in a package.
 */
async function discoverStubs(packagePath: string): Promise<StubInfo[]> {
  const stubsDir = join(packagePath, 'stubs');
  const stubFiles = await fg('*.stub', {
    cwd: stubsDir,
    absolute: true,
    onlyFiles: true,
  }).catch(() => [] as string[]);

  const stubs: StubInfo[] = [];

  for (const filePath of stubFiles) {
    try {
      const content = await readFile(filePath, 'utf-8');
      const fileName = basename(filePath);
      const name = fileName.replace('.stub', '');

      // Extract replaceable tokens like {{ NAMESPACE }}, {{ CLASS_NAME }}, DummyClass
      const tokenRegex = /\{\{\s*(\w+)\s*\}\}|Dummy\w+/g;
      const tokens: string[] = [];
      let tokenMatch: RegExpExecArray | null;
      while ((tokenMatch = tokenRegex.exec(content)) !== null) {
        const token = tokenMatch[1] || tokenMatch[0];
        if (!tokens.includes(token)) tokens.push(token);
      }

      stubs.push({ name, fileName, content, tokens, filePath });
    } catch { /* skip */ }
  }

  return stubs;
}

/**
 * Get a specific package by short name.
 */
export async function getPackage(
  frameworkRoot: string,
  shortName: string
): Promise<PackageInfo | null> {
  const packages = await discoverPackages(frameworkRoot);
  return packages.find((p) => p.shortName === shortName || p.name === shortName) || null;
}

/**
 * Get all classes across all packages matching a search term.
 */
export async function searchClasses(
  frameworkRoot: string,
  query: string
): Promise<{ package: string; class: ClassInfo }[]> {
  const packages = await discoverPackages(frameworkRoot);
  const results: { package: string; class: ClassInfo }[] = [];
  const lowerQuery = query.toLowerCase();

  for (const pkg of packages) {
    for (const cls of pkg.classes) {
      if (
        cls.name.toLowerCase().includes(lowerQuery) ||
        cls.fqcn.toLowerCase().includes(lowerQuery)
      ) {
        results.push({ package: pkg.name, class: cls });
      }
    }
  }

  return results;
}

/**
 * Get all methods across all packages matching a search term.
 */
export async function searchMethods(
  frameworkRoot: string,
  query: string
): Promise<{ package: string; class: string; method: string; signature: string }[]> {
  const packages = await discoverPackages(frameworkRoot);
  const results: { package: string; class: string; method: string; signature: string }[] = [];
  const lowerQuery = query.toLowerCase();

  for (const pkg of packages) {
    for (const cls of pkg.classes) {
      for (const method of cls.methods) {
        if (method.name.toLowerCase().includes(lowerQuery)) {
          const params = method.parameters
            .map((p) => `${p.type ? p.type + ' ' : ''}$${p.name}${p.defaultValue ? ' = ' + p.defaultValue : ''}`)
            .join(', ');
          const signature = `${method.visibility}${method.isStatic ? ' static' : ''} function ${method.name}(${params})${method.returnType ? ': ' + method.returnType : ''}`;

          results.push({
            package: pkg.shortName,
            class: cls.fqcn,
            method: method.name,
            signature,
          });
        }
      }
    }
  }

  return results;
}

/**
 * Convert a hyphenated name to PascalCase.
 */
function pascalCase(str: string): string {
  return str
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}
