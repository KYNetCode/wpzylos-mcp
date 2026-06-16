#!/usr/bin/env node
/**
 * WPZylos MCP Server — Entry Point.
 *
 * A production-grade Model Context Protocol server that provides deep
 * framework-aware intelligence for building WordPress plugins with the
 * WPZylos framework.
 *
 * Transport: STDIO (JSON-RPC over stdin/stdout)
 */

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { resolve, join } from 'path';
import { readFile } from 'fs/promises';

import { initConfig, getConfig, setProjectTarget, loadProjectConfig } from './core/config.js';
import { discoverPackages, getPackage, searchClasses, searchMethods } from './engine/package-registry.js';
import { indexDocs, getDocTopic, getDocsByCategory } from './engine/docs-indexer.js';
import { discoverAllStubs, getStub, compileStub, listStubNames } from './engine/stub-registry.js';
import { analyzePhpFile } from './engine/file-analyzer.js';
import { registerGenerationTools } from './tools/generation-tools.js';
import { registerValidationTools } from './tools/validation-tools.js';
import { registerScaffoldingTools } from './tools/scaffolding-tools.js';
import { registerAdvancedTools } from './tools/advanced-tools.js';
import { registerWooCommerceTools } from './tools/woocommerce-tools.js';
import { registerGutenbergTools } from './tools/gutenberg-tools.js';
import { registerMultisiteAndWcBlocksTools } from './tools/multisite-wcblocks-tools.js';
import { registerEnhancementTools } from './tools/enhancement-tools.js';
import { registerNicheTools } from './tools/niche-tools.js';
import type { PackageInfo, ClassInfo, MethodSignature } from './core/types.js';

// ---------------------------------------------------------------------------
// Server Initialization
// ---------------------------------------------------------------------------

const server = new McpServer({
  name: 'wpzylos-mcp',
  version: '1.0.0',
});

// Auto-detect framework root from script location or env
const FRAMEWORK_ROOT = process.env.WPZYLOS_FRAMEWORK_ROOT
  || resolve(join(import.meta.dirname || '.', '..', '..'));

initConfig(FRAMEWORK_ROOT);

// ═══════════════════════════════════════════════════════════════════════════
// TOOLS
// ═══════════════════════════════════════════════════════════════════════════

// ---------------------------------------------------------------------------
// Tool: set_project_target
// ---------------------------------------------------------------------------
server.tool(
  'set_project_target',
  'Set the target WordPress plugin project path. Validates it is a WPZylos plugin and caches the target. Must be called before using project-specific tools.',
  {
    path: z.string().describe('Absolute path to the plugin project root directory'),
  },
  async ({ path }) => {
    const resolvedPath = resolve(path);
    setProjectTarget(resolvedPath);

    // Validate it's a WPZylos plugin
    const errors: string[] = [];
    try {
      const { existsSync } = await import('fs');
      if (!existsSync(join(resolvedPath, 'composer.json'))) {
        errors.push('Missing composer.json');
      }
      if (!existsSync(join(resolvedPath, 'bootstrap'))) {
        errors.push('Missing bootstrap/ directory');
      }

      // Load project config if exists
      await loadProjectConfig(resolvedPath);
    } catch (e) {
      errors.push(`Validation error: ${e}`);
    }

    const isValid = errors.length === 0;
    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          status: isValid ? 'valid' : 'invalid',
          path: resolvedPath,
          errors,
          message: isValid
            ? `✅ Project target set: ${resolvedPath}`
            : `⚠️ Project set but has issues: ${errors.join(', ')}`,
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool: list_packages
// ---------------------------------------------------------------------------
server.tool(
  'list_packages',
  'List all WPZylos framework packages with their descriptions, layers, and class counts. Use to understand what the framework offers.',
  {
    refresh: z.boolean().optional().describe('Force re-scan of packages'),
  },
  async ({ refresh }) => {
    const packages = await discoverPackages(FRAMEWORK_ROOT, { refresh });

    const summary = packages.map((p) => ({
      name: p.shortName,
      layer: p.layer,
      description: p.description,
      srcFiles: p.srcFileCount,
      classes: p.classes.length,
      stubs: p.stubs.length,
      methods: p.classes.reduce((sum, c) => sum + c.methods.length, 0),
      responsibility: p.responsibility,
    }));

    // Group by layer
    const byLayer = {
      foundation: summary.filter((p) => p.layer === 'foundation'),
      feature: summary.filter((p) => p.layer === 'feature'),
      application: summary.filter((p) => p.layer === 'application'),
    };

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          totalPackages: packages.length,
          totalClasses: packages.reduce((s, p) => s + p.classes.length, 0),
          totalMethods: packages.reduce((s, p) => s + p.classes.reduce((ms, c) => ms + c.methods.length, 0), 0),
          layers: byLayer,
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool: inspect_package
// ---------------------------------------------------------------------------
server.tool(
  'inspect_package',
  'Deep-dive into a specific WPZylos framework package. Returns every class, interface, trait with full method signatures, properties, constants, and docblocks. Use before using a package.',
  {
    name: z.string().describe('Package short name (e.g., "routing", "validation", "security")'),
    refresh: z.boolean().optional().describe('Force re-scan'),
  },
  async ({ name, refresh }) => {
    if (refresh) {
      await discoverPackages(FRAMEWORK_ROOT, { refresh: true });
    }
    const pkg = await getPackage(FRAMEWORK_ROOT, name);

    if (!pkg) {
      return {
        content: [{ type: 'text' as const, text: `Package "${name}" not found. Use list_packages to see available packages.` }],
      };
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify(formatPackageDetail(pkg), null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool: recommend_package
// ---------------------------------------------------------------------------
server.tool(
  'recommend_package',
  'Given a task description, recommend the best WPZylos framework package(s) to use. Prevents reinventing logic.',
  {
    task: z.string().describe('Description of what you want to accomplish (e.g., "validate user form input", "register a REST API endpoint")'),
  },
  async ({ task }) => {
    const packages = await discoverPackages(FRAMEWORK_ROOT);
    const taskLower = task.toLowerCase();

    // Keyword → package mapping
    const keywordMap: Record<string, string[]> = {
      'request': ['http'], 'response': ['http'], 'json': ['http'], 'middleware': ['http'],
      'route': ['routing'], 'url': ['routing'], 'endpoint': ['routing'], 'ajax': ['routing'],
      'rest': ['routing'], 'api': ['routing'],
      'view': ['views'], 'template': ['views'], 'render': ['views'], 'blade': ['views'],
      'valid': ['validation'], 'form': ['validation'], 'rule': ['validation'], 'input': ['validation'],
      'database': ['database'], 'query': ['database'], 'table': ['database'], 'select': ['database'],
      'insert': ['database'], 'update': ['database'], 'delete': ['database'], 'wpdb': ['database'],
      'migration': ['migrations'], 'schema': ['migrations'],
      'hook': ['hooks'], 'action': ['hooks'], 'filter': ['hooks'], 'add_action': ['hooks'],
      'translate': ['i18n'], 'language': ['i18n'], 'localization': ['i18n'], 'text domain': ['i18n'],
      'security': ['security'], 'nonce': ['security'], 'capability': ['security'], 'sanitiz': ['security'],
      'permission': ['security'], 'auth': ['security'], 'gate': ['security'], 'rate limit': ['security'],
      'config': ['config'], 'setting': ['config'], 'env': ['config'], 'environment': ['config'],
      'container': ['container'], 'service': ['container', 'core'], 'bind': ['container'], 'inject': ['container'],
      'provider': ['core'], 'bootstrap': ['core'], 'application': ['core'],
      'post type': ['cli-devtool'], 'taxonomy': ['cli-devtool'], 'cpt': ['cli-devtool'],
      'command': ['cli-devtool', 'wp-cli'], 'cli': ['cli-devtool', 'wp-cli'],
      'scaffold': ['scaffold', 'cli-devtool'], 'generate': ['cli-devtool'],
      'log': ['logger'], 'require': ['requirements'], 'check': ['requirements'],
      'daisyui': ['views', 'scaffold', 'assets'], 'css': ['views', 'assets'], 'prefix': ['views'],
      'vue': ['views', 'scaffold'], 'react': ['views', 'scaffold'], 'component': ['views'],
      'mount': ['views'], 'vite': ['scaffold', 'assets'], 'tailwind': ['views', 'scaffold'],
      'frontend': ['views', 'assets'], 'admin ui': ['views', 'scaffold'],
      'asset': ['assets'], 'style': ['assets'], 'script': ['assets'], 'enqueue': ['assets'],
      'mail': ['mail'], 'email': ['mail'], 'mailable': ['mail'], 'smtp': ['mail'],
      'model': ['model'], 'eloquent': ['model'], 'fillable': ['model'], 'cast': ['model'],
      'notify': ['notification'], 'notification': ['notification'], 'channel': ['notification'],
      'queue': ['queue'], 'job': ['queue'], 'dispatch': ['queue', 'events'], 'worker': ['queue'],
      'schedule': ['scheduler'], 'cron': ['scheduler'], 'recurring': ['scheduler'],
      'event': ['events'], 'listener': ['events'],
    };

    const recommended = new Map<string, { pkg: PackageInfo; reasons: string[] }>();

    for (const [keyword, packageNames] of Object.entries(keywordMap)) {
      if (taskLower.includes(keyword)) {
        for (const pkgName of packageNames) {
          const pkg = packages.find((p) => p.shortName === pkgName);
          if (pkg) {
            if (!recommended.has(pkgName)) {
              recommended.set(pkgName, { pkg, reasons: [] });
            }
            recommended.get(pkgName)!.reasons.push(`Matched keyword: "${keyword}"`);
          }
        }
      }
    }

    const results = Array.from(recommended.entries()).map(([name, { pkg, reasons }]) => ({
      package: name,
      description: pkg.description,
      responsibility: pkg.responsibility,
      reasons,
      keyClasses: pkg.classes.map((c) => ({
        name: c.fqcn,
        type: c.type,
        publicMethods: c.methods
          .filter((m) => m.visibility === 'public')
          .map((m) => m.name),
      })),
    }));

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          task,
          recommendations: results.length > 0 ? results : [{ message: 'No specific package match found. Use list_packages to see all available packages and their responsibilities.' }],
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool: inspect_file
// ---------------------------------------------------------------------------
server.tool(
  'inspect_file',
  'Analyze a PHP file and extract its classes, methods with full signatures, properties, constants, imports, and docblocks. Use before modifying any file.',
  {
    filePath: z.string().describe('Absolute or relative path to the PHP file'),
  },
  async ({ filePath }) => {
    const resolvedPath = resolve(filePath);
    try {
      const classes = await analyzePhpFile(resolvedPath);
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            filePath: resolvedPath,
            classCount: classes.length,
            classes: classes.map(formatClassInfo),
          }, null, 2),
        }],
      };
    } catch (e) {
      return {
        content: [{ type: 'text' as const, text: `Error analyzing file: ${e}` }],
      };
    }
  }
);

// ---------------------------------------------------------------------------
// Tool: search_framework
// ---------------------------------------------------------------------------
server.tool(
  'search_framework',
  'Search across all framework packages for classes or methods by name. Returns matching classes with their package, FQCN, and method signatures.',
  {
    query: z.string().describe('Search term (class name, method name, or partial match)'),
    type: z.enum(['class', 'method', 'any']).optional().describe('Search type (default: any)'),
  },
  async ({ query, type }) => {
    const searchType = type || 'any';
    const results: Record<string, unknown>[] = [];

    if (searchType === 'class' || searchType === 'any') {
      const classResults = await searchClasses(FRAMEWORK_ROOT, query);
      for (const r of classResults) {
        results.push({
          type: 'class',
          package: r.package,
          fqcn: r.class.fqcn,
          classType: r.class.type,
          publicMethods: r.class.methods
            .filter((m) => m.visibility === 'public')
            .map(formatMethodSignature),
        });
      }
    }

    if (searchType === 'method' || searchType === 'any') {
      const methodResults = await searchMethods(FRAMEWORK_ROOT, query);
      for (const r of methodResults) {
        results.push({
          type: 'method',
          package: r.package,
          class: r.class,
          method: r.method,
          signature: r.signature,
        });
      }
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          query,
          resultCount: results.length,
          results: results.slice(0, 50), // Cap at 50
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool: list_stubs
// ---------------------------------------------------------------------------
server.tool(
  'list_stubs',
  'List all available code generation stub templates. Shows stub names and their replaceable tokens.',
  {
    refresh: z.boolean().optional().describe('Force re-scan'),
  },
  async ({ refresh }) => {
    const stubs = await discoverAllStubs(FRAMEWORK_ROOT, { refresh });

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          totalStubs: stubs.length,
          stubs: stubs.map((s) => ({
            name: s.name,
            fileName: s.fileName,
            tokens: s.tokens,
          })),
        }, null, 2),
      }],
    };
  }
);

// ---------------------------------------------------------------------------
// Tool: get_stub_content
// ---------------------------------------------------------------------------
server.tool(
  'get_stub_content',
  'Get the raw content of a specific stub template. Use to understand the template structure before generating code.',
  {
    name: z.string().describe('Stub name (e.g., "provider", "model", "settings")'),
  },
  async ({ name }) => {
    const stub = await getStub(FRAMEWORK_ROOT, name);

    if (!stub) {
      return {
        content: [{ type: 'text' as const, text: `Stub "${name}" not found. Use list_stubs to see available stubs.` }],
      };
    }

    return {
      content: [{
        type: 'text' as const,
        text: JSON.stringify({
          name: stub.name,
          tokens: stub.tokens,
          content: stub.content,
        }, null, 2),
      }],
    };
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// RESOURCES
// ═══════════════════════════════════════════════════════════════════════════

// Architecture Overview
server.resource(
  'architecture-overview',
  'wpzylos://architecture/overview',
  { description: 'WPZylos framework architecture overview — package layers, boot flow, isolation model' },
  async () => {
    const doc = await getDocTopic(FRAMEWORK_ROOT, 'architecture');
    return {
      contents: [{
        uri: 'wpzylos://architecture/overview',
        mimeType: 'text/markdown',
        text: doc?.content || 'Architecture documentation not found.',
      }],
    };
  }
);

// Rules
server.resource(
  'architecture-rules',
  'wpzylos://architecture/rules',
  { description: 'WPZylos framework rules — security, naming, activation, hook prefixing, PHP-Scoper safety' },
  async () => {
    try {
      const content = await readFile(join(FRAMEWORK_ROOT, 'docs', 'RULES.md'), 'utf-8');
      return {
        contents: [{
          uri: 'wpzylos://architecture/rules',
          mimeType: 'text/markdown',
          text: content,
        }],
      };
    } catch {
      return {
        contents: [{ uri: 'wpzylos://architecture/rules', mimeType: 'text/plain', text: 'Rules file not found.' }],
      };
    }
  }
);

// Package Registry
server.resource(
  'packages-registry',
  'wpzylos://packages/registry',
  { description: 'Full registry of all WPZylos framework packages with descriptions, layers, and dependency map' },
  async () => {
    const packages = await discoverPackages(FRAMEWORK_ROOT);
    const registry = packages.map((p) => ({
      name: p.shortName,
      composerName: p.composerName,
      layer: p.layer,
      description: p.description,
      responsibility: p.responsibility,
      namespace: p.namespace,
      dependencies: p.dependencies,
      classCount: p.classes.length,
      stubCount: p.stubs.length,
    }));

    return {
      contents: [{
        uri: 'wpzylos://packages/registry',
        mimeType: 'application/json',
        text: JSON.stringify(registry, null, 2),
      }],
    };
  }
);

// Scaffold Structure
server.resource(
  'scaffold-structure',
  'wpzylos://scaffold/structure',
  { description: 'Expected WPZylos plugin folder structure — entry file, bootstrap, config, app, resources, routes, tests' },
  async () => {
    const fullStructure = `# WPZylos Plugin Structure

## Directory Layout
\`\`\`
my-plugin/
+-- my-plugin.php              <- Entry file (WP header, PluginContext::create, hooks)
+-- uninstall.php               <- Uninstall cleanup
+-- composer.json
+-- scoper.inc.php              <- PHP-Scoper config
+-- scaffold.ps1 / scaffold.sh  <- Scaffolding scripts
+-- bootstrap/
|   +-- app.php                 <- Callable factory returning Application
+-- config/
|   +-- app.php                 <- Application configuration
+-- app/
|   +-- Core/
|   |   +-- PluginContext.php   <- Plugin identity (slug, namespace, prefix, paths)
|   +-- Lifecycle/
|   |   +-- Activator.php       <- Activation (static method)
|   |   +-- Deactivator.php     <- Deactivation (static method)
|   |   +-- Uninstaller.php     <- Uninstall cleanup
|   +-- Http/
|   |   +-- Controllers/
|   +-- Providers/
|   +-- Services/
|   +-- Support/
|       +-- helpers.php
+-- database/
|   +-- migrations/
+-- package.json             <- Vite + Tailwind v4 + DaisyUI v5 + Vue/React
+-- vite.config.js           <- Build pipeline (Tailwind + Vue default, React optional)
+-- resources/
|   +-- css/
|   |   +-- app.css           <- Frontend CSS (@import tailwindcss + @plugin daisyui with prefix)
|   |   +-- admin.css         <- Admin CSS (+ root scoping for WP isolation)
|   +-- js/
|   |   +-- app.js            <- Frontend entry
|   |   +-- admin.js          <- Admin entry (Vue createApp mount)
|   |   +-- components/
|   |       +-- AdminApp.vue  <- Vue Options API admin settings component
|   |       +-- AdminApp.jsx  <- React equivalent (commented out by default)
|   +-- views/
|   +-- lang/
+-- dist/                     <- Compiled CSS/JS output (gitignored)
+-- routes/
|   +-- web.php
+-- tests/
\`\`\`

## Key Files:
- **my-plugin.php** — Entry point: \`PluginContext::create([...])\` factory pattern (NOT constructor)
- **bootstrap/app.php** — Returns a **callable** that receives context and creates Application
- **app/Lifecycle/Activator.php** — Lifecycle classes use **static methods**: \`Activator::activate($context)\`
- **config/app.php** — Application configuration
- **app/Core/PluginContext.php** — Plugin identity (slug, namespace, prefix, text domain, paths)
- **app/Lifecycle/Deactivator.php** — Deactivation (static method)
- **app/Lifecycle/Uninstaller.php** — Uninstall cleanup

## Boot Sequence:
1. WordPress loads my-plugin.php
2. \`PluginContext::create([...])\` creates plugin identity
3. Activation hooks registered (static methods)
4. On \`plugins_loaded\`: bootstrap/app.php callable boots the Application
5. Application registers/boots all ServiceProviders in phase order
`;

    return {
      contents: [{
        uri: 'wpzylos://scaffold/structure',
        mimeType: 'text/markdown',
        text: fullStructure,
      }],
    };
  }
);

// Stubs List
server.resource(
  'stubs-list',
  'wpzylos://stubs/list',
  { description: 'All available code generation stub templates with names and tokens' },
  async () => {
    const stubs = await discoverAllStubs(FRAMEWORK_ROOT);
    const list = stubs.map((s) => ({
      name: s.name,
      tokens: s.tokens,
    }));

    return {
      contents: [{
        uri: 'wpzylos://stubs/list',
        mimeType: 'application/json',
        text: JSON.stringify(list, null, 2),
      }],
    };
  }
);

// Dependency Graph
server.resource(
  'dependency-graph',
  'wpzylos://architecture/dependency-graph',
  { description: 'WPZylos package dependency graph — which packages depend on which' },
  async () => {
    const packages = await discoverPackages(FRAMEWORK_ROOT);
    const graph = packages.map((p) => ({
      package: p.shortName,
      layer: p.layer,
      dependsOn: p.dependencies,
    }));

    return {
      contents: [{
        uri: 'wpzylos://architecture/dependency-graph',
        mimeType: 'application/json',
        text: JSON.stringify(graph, null, 2),
      }],
    };
  }
);

// Boot Sequence
server.resource(
  'boot-sequence',
  'wpzylos://architecture/boot-sequence',
  { description: 'WPZylos 8-phase boot sequence: Entry → Activation → Bootstrap → Foundation → Security/HTTP → Database → Routing/Queue → CLI' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://architecture/boot-sequence',
        mimeType: 'text/markdown',
        text: `# WPZylos Boot Sequence (8 Phases)

## Phase 1: WordPress Loads Entry File
WordPress includes \`my-plugin.php\` → \`PluginContext::create([...])\` creates plugin identity

## Phase 2: Activation Hooks Registered
Lightweight closures: \`register_activation_hook\` → \`Activator::activate($context)\` (static)
\`register_deactivation_hook\` → \`Deactivator::deactivate($context)\` (static)

## Phase 3: Bootstrap on \`plugins_loaded\`
\`bootstrap/app.php\` returns a **callable** that receives \`$context\` and creates \`Application\`

## Phase 4: Foundation Providers (no dependencies)
- ConfigServiceProvider → Config + .env
- LoggerServiceProvider → PSR-3 Logger
- I18nServiceProvider → i18n + translator
- HookServiceProvider → Hook manager
- EventServiceProvider → PSR-14 Events

## Phase 5: Security + HTTP + Validation + Views
- SecurityServiceProvider → Nonce, Gate, Sanitizer
- HttpServiceProvider → Request, Response, Pipeline
- ValidationServiceProvider → Validator, FormRequest
- ViewsServiceProvider → ViewFactory

## Phase 6: Database + Model + Migrations
- DatabaseServiceProvider → Connection, QueryBuilder
- ModelServiceProvider → ORM Model layer
- MigrationsServiceProvider → Migrator

## Phase 7: Routing + Queue + Mail + Notification + Scheduler + Assets
- RoutingServiceProvider → Router, Dispatcher
- QueueServiceProvider
- MailServiceProvider
- NotificationServiceProvider
- SchedulerServiceProvider
- AssetsServiceProvider

## Phase 8: CLI (conditional)
- WpCliServiceProvider → Only when \`defined('WP_CLI') && WP_CLI\`

## Critical Rules
- NEVER put heavy logic in activation hooks — static methods only
- All service binding through ServiceProviders: \`register()\` for bindings, \`boot()\` for setup
- Container is private per plugin — no global state
- Context-based prefixing prevents collisions
- Provider order matters — dependencies before dependents
- \`PluginContext::create([...])\` is the factory — NOT \`new PluginContext()\`
- Bootstrap returns a **callable**, NOT inline code
`,
      }],
    };
  }
);

// Security Checklist
server.resource(
  'security-checklist',
  'wpzylos://guides/security-checklist',
  { description: 'WPZylos security checklist: nonces, capabilities, escaping, SQL safety, file validation' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://guides/security-checklist',
        mimeType: 'text/markdown',
        text: `# WPZylos Security Checklist

## Input Validation
- [ ] All form data validated with wpzylos-validation rules
- [ ] All user input sanitized with \$sanitizer->sanitize()
- [ ] File uploads validated (type, size, content)

## Nonce Verification
- [ ] All forms include nonce field
- [ ] POST/PUT/DELETE handlers verify nonce BEFORE processing
- [ ] Use NonceMiddleware or \$security->verifyNonce()

## Capability Checks
- [ ] All admin actions check current_user_can() or Gate::authorize()
- [ ] REST endpoints use AuthMiddleware
- [ ] AJAX handlers verify user capabilities

## Output Escaping
- [ ] All dynamic output uses esc_html(), esc_attr(), esc_url()
- [ ] Or framework helpers: ->e(), ->ea(), ->eu(), ->kses()
- [ ] Never echo \$variable directly

## Database Safety
- [ ] All queries use \$wpdb->prepare() for parameterized queries
- [ ] No raw SQL with user input
- [ ] Use framework Model/QueryBuilder when possible

## PHP-Scoper Safety
- [ ] No use of class_exists() for framework classes
- [ ] No hardcoded framework namespaces
- [ ] All references through container/type-hints
`,
      }],
    };
  }
);

// Testing Guide
server.resource(
  'testing-guide',
  'wpzylos://guides/testing',
  { description: 'WPZylos testing conventions: PHPUnit setup, test organization, mocking, assertions' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://guides/testing',
        mimeType: 'text/markdown',
        text: `# WPZylos Testing Guide

## Structure
\`\`\`
tests/
+-- Unit/         <- Pure PHP tests (no WP dependency)
+-- Feature/      <- Integration tests (may need WP)
+-- bootstrap.php <- Test bootstrap
\`\`\`

## Conventions
- Test class name = \{ClassName\}Test
- Test method name = test_{method_name}
- One assertion per test when possible
- Use data providers for parameterized tests

## Running Tests
\`\`\`bash
./vendor/bin/phpunit
./vendor/bin/phpunit --filter=TestClassName
./vendor/bin/phpunit --group=unit
\`\`\`

## Mocking Framework Dependencies
- Mock Container for service injection tests
- Mock HookManager for hook registration tests
- Mock Request/Response for controller tests
`,
      }],
    };
  }
);

// Documentation Index
server.resource(
  'docs-index',
  'wpzylos://docs/index',
  { description: 'Index of all WPZylos framework documentation files with categories' },
  async () => {
    const docs = await indexDocs(FRAMEWORK_ROOT);
    return {
      contents: [{
        uri: 'wpzylos://docs/index',
        mimeType: 'application/json',
        text: JSON.stringify(docs, null, 2),
      }],
    };
  }
);

// WooCommerce Hook Reference
server.resource(
  'woocommerce-hooks',
  'wpzylos://woocommerce/hooks',
  { description: 'WooCommerce hook reference: 48 essential actions and filters organized by category (cart, checkout, orders, products, payment, shipping, email, admin, rest-api, lifecycle)' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://woocommerce/hooks',
        mimeType: 'text/markdown',
        text: `# WooCommerce Hook Reference

Use the \`woo_search_hooks\` tool to search and filter the full 48-hook knowledge base.

## Categories
- **cart** — Cart operations, fees, item manipulation
- **checkout** — Checkout form, validation, order creation
- **orders** — Order lifecycle, status changes, payment
- **products** — Product page, admin tabs, meta fields
- **payment** — Payment gateway registration and filtering
- **shipping** — Shipping method registration and rate filtering
- **email** — Email class registration and templates
- **admin** — Admin order page, settings tabs
- **rest-api** — WC REST API namespace and response filtering
- **lifecycle** — WooCommerce initialization events

## Key Hooks
- \`woocommerce_payment_gateways\` — Register custom payment gateway
- \`woocommerce_shipping_methods\` — Register custom shipping method
- \`woocommerce_email_classes\` — Register custom email
- \`before_woocommerce_init\` — Declare HPOS compatibility
- \`woocommerce_checkout_fields\` — Customize checkout fields
- \`woocommerce_product_data_tabs\` — Add admin product tabs
`,
      }],
    };
  }
);

// WooCommerce Development Guide
server.resource(
  'woocommerce-guide',
  'wpzylos://woocommerce/dev-guide',
  { description: 'WooCommerce development guide: extension types, HPOS compatibility, best practices for building WC integrations with WPZylos' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://woocommerce/dev-guide',
        mimeType: 'text/markdown',
        text: `# WooCommerce Development Guide (WPZylos)

## Extension Types
1. **Payment Gateway** — Extend WC_Payment_Gateway → use \`woo_scaffold_payment_gateway\`
2. **Shipping Method** — Extend WC_Shipping_Method → use \`woo_scaffold_shipping_method\`
3. **Custom Email** — Extend WC_Email → use \`woo_scaffold_email\`
4. **Product Tab** — Admin or Frontend → use \`woo_scaffold_product_tab\`
5. **Widget** — Extend WP_Widget → use \`woo_scaffold_widget\`
6. **REST API Extension** — Extend WP_REST_Controller → use \`woo_scaffold_rest_extension\`

## HPOS Compatibility (Required)
All WooCommerce extensions MUST declare HPOS compatibility:
\`\`\`php
add_action('before_woocommerce_init', function() {
    if (class_exists(\\Automattic\\WooCommerce\\Utilities\\FeaturesUtil::class)) {
        FeaturesUtil::declare_compatibility('custom_order_tables', __FILE__, true);
    }
});
\`\`\`

## Best Practices
- Always check \`class_exists('WooCommerce')\` before WC-dependent code
- Use WC CRUD API (wc_get_order, wc_get_product) not raw $wpdb
- Use wc_get_page_id() not woocommerce_get_page_id()
- Register extensions via \`woocommerce_payment_gateways\` filter in ServiceProvider boot()
- Use \`woo_validate_integration\` to check compliance
`,
      }],
    };
  }
);

// Gutenberg Development Guide
server.resource(
  'gutenberg-guide',
  'wpzylos://gutenberg/dev-guide',
  { description: 'Gutenberg block development guide: static blocks, dynamic blocks, block patterns, styles, sidebar plugins, and build setup' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://gutenberg/dev-guide',
        mimeType: 'text/markdown',
        text: `# Gutenberg Block Development Guide (WPZylos)

## Block Types
1. **Static Block** — JS render (edit.js + save.js) → use \`gutenberg_scaffold_block\`
2. **Dynamic Block** — PHP render callback (render.php) → use \`gutenberg_scaffold_dynamic_block\`
3. **Block Pattern** — Pre-designed block layouts → use \`gutenberg_scaffold_block_pattern\`
4. **Block Style** — Style variation for existing blocks → use \`gutenberg_scaffold_block_style\`
5. **Sidebar Plugin** — Editor sidebar panel → use \`gutenberg_scaffold_sidebar_plugin\`

## File Structure
\`\`\`
resources/blocks/{block-name}/
├── block.json      ← Block metadata (required)
├── index.js        ← Entry point
├── edit.js         ← Editor component
├── save.js         ← Frontend render (static) or null (dynamic)
├── render.php      ← PHP render (dynamic blocks only)
├── editor.scss     ← Editor-only styles
└── style.scss      ← Frontend + editor styles
\`\`\`

## Build Setup
\`\`\`bash
npm install @wordpress/scripts --save-dev
# In package.json scripts:
"build": "wp-scripts build"
"start": "wp-scripts start"
\`\`\`

## Registration (PHP)
\`\`\`php
register_block_type(__DIR__ . '/resources/blocks/my-block');
\`\`\`
WordPress auto-reads block.json and handles script/style enqueuing.

## Key APIs
- \`useBlockProps()\` — Block wrapper attributes (required)
- \`InspectorControls\` — Sidebar settings panel
- \`RichText\` — Editable text content
- \`MediaUpload\` — Media selection
- \`useSelect/useDispatch\` — Data store access
`,
      }],
    };
  }
);

// i18n Guide
server.resource(
  'i18n-guide',
  'wpzylos://guides/i18n',
  { description: 'WordPress internationalization guide: translation functions, text domains, .pot/.po/.mo files, JS translations' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://guides/i18n',
        mimeType: 'text/markdown',
        text: `# WordPress i18n Guide (WPZylos)

## PHP Translation Functions
| Function | Purpose |
|:--|:--|
| \`__($text, $domain)\` | Return translated string |
| \`_e($text, $domain)\` | Echo translated string |
| \`_n($single, $plural, $count, $domain)\` | Pluralization |
| \`_x($text, $context, $domain)\` | Translation with context |
| \`esc_html__()\` | Translate + escape for HTML |
| \`esc_attr__()\` | Translate + escape for attributes |

## JS Translation Functions
\`\`\`js
import { __, _n, _x } from '@wordpress/i18n';
__('Hello', 'my-plugin');
\`\`\`

## File Structure
\`\`\`
languages/
├── my-plugin.pot          ← Template (source of truth)
├── my-plugin-fr_FR.po     ← French translation
├── my-plugin-fr_FR.mo     ← Compiled French
└── my-plugin-fr_FR-{hash}.json  ← JS translations
\`\`\`

## Generating Translations
\`\`\`bash
wp i18n make-pot . languages/my-plugin.pot --domain=my-plugin
wp i18n make-json languages/ --no-purge
\`\`\`

## Loading in Plugin
\`\`\`php
load_plugin_textdomain('my-plugin', false, dirname(plugin_basename(__FILE__)) . '/languages');
wp_set_script_translations('handle', 'my-plugin', plugin_dir_path(__FILE__) . 'languages');
\`\`\`

## Rules
- ALWAYS use text domain parameter
- NEVER concatenate translatable strings
- Use placeholders: \`sprintf(__('Hello %s', 'domain'), $name)\`
- Use \`_n()\` for plurals, never ternary
`,
      }],
    };
  }
);

// Multisite Development Guide
server.resource(
  'multisite-guide',
  'wpzylos://guides/multisite',
  { description: 'WordPress Multisite development guide: network activation, site options, network admin pages, super admin capabilities, switch_to_blog safety' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://guides/multisite',
        mimeType: 'text/markdown',
        text: `# WordPress Multisite Guide (WPZylos)

## Key Differences from Single-Site
- \`get_option()\` → \`get_site_option()\` for network-wide settings
- \`admin_menu\` → \`network_admin_menu\` for network admin pages
- \`manage_options\` → \`manage_network_options\` capability
- \`is_admin()\` → also check \`is_network_admin()\`

## Network Activation
Add \`Network: true\` to plugin header for network activation support.

## Safe Blog Switching
\`\`\`php
switch_to_blog($blog_id);
// ... do work ...
restore_current_blog(); // ALWAYS call this!
\`\`\`

## APIs
| Function | Purpose |
|:--|:--|
| \`is_multisite()\` | Check if multisite is active |
| \`is_super_admin()\` | Check if current user is super admin |
| \`get_sites()\` | List all sites in network |
| \`get_site_option()\` | Network-wide option |
| \`switch_to_blog()\` | Switch context to another site |
| \`restore_current_blog()\` | Restore previous context |
| \`get_blog_option()\` | Get option from specific site |

## Tools
- \`multisite_scaffold_network_admin\` — Network admin page
- \`multisite_scaffold_site_option\` — Network options with per-site overrides
- \`multisite_validate\` — Multisite compatibility validation
`,
      }],
    };
  }
);

// WooCommerce Blocks Guide
server.resource(
  'wc-blocks-guide',
  'wpzylos://woocommerce/blocks-guide',
  { description: 'WooCommerce Blocks development guide: Checkout Block extensions, Cart Block extensions, IntegrationInterface, and build setup' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://woocommerce/blocks-guide',
        mimeType: 'text/markdown',
        text: `# WooCommerce Blocks Development Guide

## What Are WC Blocks?
The new block-based Cart and Checkout, replacing the shortcode-based versions.
Extensions use React components + PHP IntegrationInterface.

## Architecture
\`\`\`
PHP: IntegrationInterface
  → registers scripts/styles
  → passes data to frontend via get_script_data()

JS/React: registerCheckoutBlock()
  → renders UI inside checkout/cart blocks
  → uses @woocommerce/blocks-checkout APIs
\`\`\`

## File Structure
\`\`\`
resources/wc-blocks/{extension}/
├── block.json        ← Block metadata
├── index.js          ← Editor entry
├── block.js          ← React component
├── frontend.js       ← Frontend entry
└── style.css         ← Styles
\`\`\`

## Key Dependencies
\`\`\`bash
npm install @woocommerce/blocks-checkout
npm install @woocommerce/dependency-extraction-webpack-plugin --save-dev
\`\`\`

## Registration (PHP)
\`\`\`php
add_action('woocommerce_blocks_loaded', function() {
    add_action('woocommerce_blocks_checkout_block_registration',
        function($registry) {
            $registry->register(new MyIntegration());
        }
    );
});
\`\`\`

## Tools
- \`woo_scaffold_checkout_block\` — Full checkout extension
- \`woo_scaffold_cart_block_extension\` — Cart block extension
- \`woo_scaffold_block_integration\` — Standalone IntegrationInterface
`,
      }],
    };
  }
);

// Framework API Cookbook — Complete usage patterns for ALL packages
server.resource(
  'framework-cookbook',
  'wpzylos://guides/framework-cookbook',
  { description: 'Complete API cookbook for ALL 25 WPZylos packages with real code examples: Container, Routing (web/REST/AJAX), Database, QueryBuilder, Model, Migrations, Security, Hooks, Events, Views, Validation, Config, I18n, Mail, Notification, Queue, Scheduler, Assets, Logger, and more' },
  async () => {
    return {
      contents: [{
        uri: 'wpzylos://guides/framework-cookbook',
        mimeType: 'text/markdown',
        text: `# WPZylos Framework API Cookbook

Complete usage reference for building plugins. Every code example is production-ready.

---

## Container (wpzylos-container)

PSR-11 DI container with auto-wiring, singletons, aliases, and tagging.

\`\`\`php
// Bind a service
$app->bind(PaymentGateway::class, StripeGateway::class);

// Bind as singleton (shared instance)
$app->singleton(CacheService::class, function () {
    return new CacheService(wp_upload_dir()['basedir'] . '/cache');
});

// Resolve from container (auto-wires constructor dependencies)
$gateway = $app->make(PaymentGateway::class);

// Alias
$app->alias('cache', CacheService::class);
$cache = $app->make('cache');

// Tagging
$app->tag([StripeGateway::class, PayPalGateway::class], 'gateways');
$gateways = $app->tagged('gateways'); // array of resolved instances
\`\`\`

---

## Service Providers (wpzylos-core)

All services registered through providers. \`register()\` for bindings, \`boot()\` for setup.

\`\`\`php
namespace MyPlugin\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use WPZylos\\Framework\\Hooks\\HookManager;

class AppServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(ContactService::class);
        $app->singleton(OrderService::class, function () use ($app) {
            return new OrderService($app->make('db'), $app->context());
        });
    }

    public function boot(ApplicationInterface $app): void
    {
        $hooks = $app->make(HookManager::class);

        $hooks->wpAction('admin_menu', function () use ($app) {
            $this->registerAdminMenu($app);
        });

        $hooks->wpAction('init', function () use ($app) {
            $this->registerPostTypes($app);
        });
    }
}
\`\`\`

Register in bootstrap/app.php AFTER framework providers:
\`\`\`php
$app->register(new \\MyPlugin\\Providers\\AppServiceProvider());
\`\`\`

---

## Routing — Frontend (wpzylos-routing)

FastRoute-based routing with WordPress rewrite integration. Dispatches on \`template_redirect\`.

\`\`\`php
// routes/web.php
use WPZylos\\Framework\\Routing\\Router;

return static function (Router $router): void {
    $router->get('/products', [ProductController::class, 'index'])->name('products.index');
    $router->get('/products/{id}', [ProductController::class, 'show'])->name('products.show');
    $router->post('/cart/add', [CartController::class, 'add']);

    $router->group(['prefix' => '/account', 'middleware' => AuthMiddleware::class], function (Router $router) {
        $router->get('/dashboard', [AccountController::class, 'dashboard']);
        $router->get('/orders', [AccountController::class, 'orders']);
    });
};
\`\`\`

---

## Routing — REST API (wpzylos-routing)

WordPress REST API with permission callbacks and schema validation.

\`\`\`php
// routes/api.php
use WPZylos\\Framework\\Routing\\RestRouter;

return static function (RestRouter $router): void {
    // Single endpoints
    $router->get('/contacts', [ContactController::class, 'index']);
    $router->post('/contacts', [ContactController::class, 'store'])->permission('manage_options');
    $router->get('/contacts/{id}', [ContactController::class, 'show']);
    $router->put('/contacts/{id}', [ContactController::class, 'update'])->permission('manage_options');
    $router->delete('/contacts/{id}', [ContactController::class, 'destroy'])->permission('manage_options');

    // Or use resource() shortcut (creates index, store, show, update, destroy):
    $router->resource('products', ProductController::class);

    // With middleware
    $router->group(['middleware' => AuthMiddleware::class], function (RestRouter $router) {
        $router->get('/me', [UserController::class, 'me']);
    });
};
\`\`\`

---

## Routing — AJAX (wpzylos-routing)

WordPress AJAX with automatic nonce verification and JSON responses.

\`\`\`php
// routes/ajax.php
use WPZylos\\Framework\\Routing\\AjaxRouter;

return static function (AjaxRouter $router): void {
    // Public (logged-in + logged-out users)
    $router->public('search_items', [ItemController::class, 'search']);

    // Private (logged-in users only)
    $router->private('save_item', [ItemController::class, 'save'])->nonce('save_item');
    $router->private('delete_item', [ItemController::class, 'delete'])->nonce('delete_item');
};
\`\`\`

In JavaScript:
\`\`\`javascript
jQuery.post(ajaxurl, {
    action: 'myplugin_save_item',  // prefix + action name
    _nonce: myPluginData.nonce,
    item_id: 123,
    title: 'New Title'
}, function(response) {
    if (response.success) console.log(response.data);
});
\`\`\`

---

## Database (wpzylos-database)

Safe \\$wpdb wrapper with fluent QueryBuilder and transaction support.

\`\`\`php
// Get connection from container
$db = $app->make('db');  // or Connection::class

// Raw queries (always prepared)
$user = $db->getRow("SELECT * FROM {$table} WHERE id = %d", $id);
$results = $db->getResults("SELECT * FROM {$table} WHERE status = %s", 'active');
$count = $db->getVar("SELECT COUNT(*) FROM {$table}");

// CRUD shortcuts
$id = $db->insert($table, ['name' => 'John', 'email' => 'john@example.com']);
$db->update($table, ['name' => 'Jane'], ['id' => $id]);
$db->delete($table, ['id' => $id]);
$user = $db->find($table, $id);

// Transactions
$db->transaction(function () use ($db, $table) {
    $db->insert($table, ['name' => 'A']);
    $db->insert($table, ['name' => 'B']);
    // Auto-commits on success, auto-rollback on exception
});
\`\`\`

---

## QueryBuilder (wpzylos-database)

Fluent query builder with method chaining. Table names auto-prefixed via PluginContext.

\`\`\`php
$db = $app->make('db');

// SELECT with conditions
$users = $db->table('users')
    ->select(['id', 'name', 'email'])
    ->where('status', 'active')
    ->where('role', '!=', 'admin')
    ->orderBy('name', 'ASC')
    ->limit(10)
    ->offset(20)
    ->get();

// Single record
$user = $db->table('users')->where('id', 5)->first();

// Count
$total = $db->table('users')->where('status', 'active')->count();

// WHERE IN
$admins = $db->table('users')->whereIn('role', ['admin', 'editor'])->get();

// INSERT
$id = $db->table('orders')->insert([
    'user_id' => 1,
    'total' => 99.99,
    'status' => 'pending',
]);

// UPDATE with conditions
$db->table('users')->where('id', 5)->update(['status' => 'inactive']);

// DELETE with conditions
$db->table('users')->where('id', 5)->delete();

// Debug: see generated SQL
$sql = $db->table('users')->where('status', 'active')->toSql();
\`\`\`

---

## Model (wpzylos-model)

Lightweight ORM layer on top of QueryBuilder.

\`\`\`php
namespace MyPlugin\\Models;

use WPZylos\\Framework\\Model\\Model;

class Contact extends Model
{
    protected string $table = 'contacts';
    protected string $primaryKey = 'id';
    protected array $fillable = ['name', 'email', 'phone', 'notes'];
    protected array $casts = [
        'id' => 'int',
        'created_at' => 'datetime',
    ];

    // Custom query scopes
    public function scopeActive($query) { return $query->where('status', 'active'); }
}
\`\`\`

Usage:
\`\`\`php
$contacts = Contact::all();
$contact = Contact::find(1);
$active = Contact::query()->where('status', 'active')->get();
$id = Contact::create(['name' => 'John', 'email' => 'john@x.com']);
Contact::find(1)->update(['name' => 'Jane']);
Contact::find(1)->delete();
\`\`\`

---

## Migrations (wpzylos-migrations)

dbDelta-based migration runner with batch tracking.

\`\`\`php
// database/migrations/2024_01_01_000000_create_contacts_table.php
namespace MyPlugin\\Database\\Migrations;

use WPZylos\\Framework\\Migrations\\Migration;

class CreateContactsTable extends Migration
{
    public function up(): void
    {
        $table = $this->db->table('contacts');
        $charset = $this->charsetCollate();

        $this->runDbDelta("CREATE TABLE {$table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
            name varchar(255) NOT NULL,
            email varchar(255) NOT NULL,
            phone varchar(50) DEFAULT '',
            notes text,
            status varchar(20) DEFAULT 'active',
            created_at datetime DEFAULT CURRENT_TIMESTAMP,
            updated_at datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id),
            KEY email (email),
            KEY status (status)
        ) {$charset};");
    }

    public function down(): void
    {
        $this->dropTable('contacts');
    }
}
\`\`\`

Run in Activator:
\`\`\`php
$migrator = $app->make(Migrator::class);
$migrator->run();  // runs all pending migrations
\`\`\`

---

## Security (wpzylos-security)

Nonce verification, capability checks, input sanitization, output escaping.

\`\`\`php
$security = $app->make(SecurityServiceProvider::class);
$nonce = $app->make(Nonce::class);
$sanitizer = $app->make(Sanitizer::class);
$gate = $app->make(Gate::class);

// Nonce
$token = $nonce->create('save_contact');           // generate
$valid = $nonce->verify($_POST['_nonce'], 'save_contact'); // verify
echo $nonce->field('save_contact');                 // HTML hidden field

// Capability checks
$gate->authorize('manage_options');                 // throws on failure
if ($gate->allows('edit_posts')) { /* ... */ }

// Sanitization
$name = $sanitizer->text($_POST['name']);           // sanitize_text_field
$email = $sanitizer->email($_POST['email']);        // sanitize_email
$content = $sanitizer->textarea($_POST['notes']);   // sanitize_textarea_field
$url = $sanitizer->url($_POST['website']);          // esc_url_raw
$key = $sanitizer->key($_POST['slug']);             // sanitize_key
$int = $sanitizer->absint($_POST['id']);            // absint()
\`\`\`

---

## Hooks (wpzylos-hooks)

Plugin-scoped hook management. All hooks auto-prefixed with plugin context.

\`\`\`php
$hooks = $app->make(HookManager::class);

// WordPress hooks
$hooks->wpAction('init', [$this, 'onInit']);
$hooks->wpAction('admin_menu', [$this, 'registerMenu'], 10);
$hooks->wpFilter('the_content', [$this, 'filterContent']);
$hooks->wpFilter('plugin_action_links', [$this, 'addSettingsLink'], 10, 2);

// Custom plugin-scoped hooks (auto-prefixed)
$hooks->action('contact_created', $contact);                // fires: myplugin_contact_created
$hooks->filter('contact_data', $data, $context);            // fires: myplugin_contact_data
$hooks->listen('contact_created', [$listener, 'handle']);    // hooks into: myplugin_contact_created

// Remove hooks
$hooks->removeWpAction('init', [$this, 'onInit']);
\`\`\`

---

## Events (wpzylos-events)

PSR-14 compliant event dispatcher with typed events.

\`\`\`php
// Define event
class ContactCreated
{
    public function __construct(public readonly Contact $contact) {}
}

// Define listener
class SendWelcomeEmail
{
    public function __invoke(ContactCreated $event): void
    {
        // send email to $event->contact->email
    }
}

// Register in ServiceProvider boot()
$dispatcher = $app->make(EventDispatcher::class);
$dispatcher->listen(ContactCreated::class, SendWelcomeEmail::class);

// Fire event
$dispatcher->dispatch(new ContactCreated($contact));
\`\`\`

---

## Views (wpzylos-views)

PHP template engine with data passing, optional Twig adapter, DaisyUI CSS prefix helpers, and Vue/React mount point rendering.

\`\`\`php
$view = $app->make(ViewFactory::class);

// Render a view (resources/views/admin/contacts.php)
echo $view->render('admin/contacts', [
    'title' => 'Contacts',
    'contacts' => $contacts,
    'nonce' => $nonce->create('delete_contact'),
]);

// Check if view exists
if ($view->exists('admin/settings')) { /* ... */ }
\`\`\`

### CssHelper (DaisyUI prefix)

Every plugin gets a unique CSS prefix derived from its name (e.g., "First Class Dress Clothing" -> "fcds-").
This prevents style conflicts between plugins and with WordPress.

\`\`\`php
$css = $app->make(CssHelper::class);

// Generate prefixed class names
echo $css->cls('btn', 'btn-primary');  // 'fcds-btn fcds-btn-primary'
echo $css->prefix();                   // 'fcds-'
echo $css->adminRootId();              // 'fcds-admin'
echo $css->adminOpen();                // '<div id="fcds-admin" class="wrap">'
echo $css->adminClose();               // '</div>'
\`\`\`

CSS files use Tailwind v4 + DaisyUI v5 with prefix:
\`\`\`css
// resources/css/app.css (frontend)
@import "tailwindcss" prefix(fcds-);
@plugin "daisyui" { prefix: "fcds-"; }

// resources/css/admin.css (admin - scoped)
@import "tailwindcss" prefix(fcds-);
@plugin "daisyui" { prefix: "fcds-"; root: "#fcds-admin"; }
\`\`\`

### JsMount (Vue/React mount points)

\`\`\`php
$mount = $app->make(JsMount::class);

// Admin page mount point (with root scoping)
echo $mount->adminMount('my-plugin-app', [
    'nonce' => wp_create_nonce('save_settings'),
    'settings' => get_option('myplugin_settings', []),
]);
// Output: <div id="fcds-admin" class="wrap"><div id="my-plugin-app"></div><script>window.mypluginData = {...};</script></div>

// Frontend mount point
echo $mount->frontendMount('my-widget', ['items' => $items]);

// Shortcode mount
echo $mount->shortcodeMount('my-shortcode-app', ['id' => $post_id]);
\`\`\`

### Vue.js Admin App (Options API - default)

\`\`\`js
// resources/js/admin.js
import '../css/admin.css';
import { createApp } from 'vue';
import AdminApp from './components/AdminApp.vue';

document.addEventListener('DOMContentLoaded', () => {
  const el = document.getElementById('my-plugin-admin-app');
  if (el) createApp(AdminApp).mount(el);
});
\`\`\`

Vue component uses Options API with DaisyUI prefixed classes:
\`\`\`vue
<template>
  <div class="fcds-card fcds-bg-base-100 fcds-shadow-xl">
    <div class="fcds-card-body">
      <input v-model="apiKey" class="fcds-input fcds-input-bordered" />
      <button @click="save" class="fcds-btn fcds-btn-primary">Save</button>
    </div>
  </div>
</template>
<script>
export default {
  data() { return { apiKey: '' }; },
  mounted() { if (window.myPluginData?.settings) this.apiKey = window.myPluginData.settings.apiKey; },
  methods: {
    save() {
      const fd = new FormData();
      fd.append('action', 'myplugin_save');
      fd.append('nonce', window.myPluginData?.nonce || '');
      fd.append('settings', JSON.stringify({ apiKey: this.apiKey }));
      fetch(window.ajaxurl, { method: 'POST', body: fd });
    }
  }
};
</script>
\`\`\`

### React Admin App (opt-in, swap in vite.config.js)

\`\`\`jsx
import { useState, useEffect } from 'react';
export default function AdminApp() {
  const [apiKey, setApiKey] = useState('');
  useEffect(() => { if (window.myPluginData?.settings) setApiKey(window.myPluginData.settings.apiKey); }, []);
  const save = () => {
    const fd = new FormData();
    fd.append('action', 'myplugin_save');
    fd.append('settings', JSON.stringify({ apiKey }));
    fetch(window.ajaxurl, { method: 'POST', body: fd });
  };
  return (
    <div className="fcds-card fcds-bg-base-100 fcds-shadow-xl">
      <div className="fcds-card-body">
        <input value={apiKey} onChange={e => setApiKey(e.target.value)} className="fcds-input fcds-input-bordered" />
        <button onClick={save} className="fcds-btn fcds-btn-primary">Save</button>
      </div>
    </div>
  );
}
\`\`\`

### Build Pipeline

Vite + Tailwind v4 + DaisyUI v5:
\`\`\`bash
npm install    # Install dependencies
npm run dev    # Development server with HMR
npm run build  # Production build to dist/
\`\`\`

---

## Validation (wpzylos-validation)

Minimal validation with localized error messages.

\`\`\`php
$validator = $app->make(Validator::class);

$result = $validator->validate($_POST, [
    'name'  => 'required|string|max:255',
    'email' => 'required|email',
    'phone' => 'nullable|string|max:50',
    'age'   => 'nullable|integer|min:1|max:150',
    'url'   => 'nullable|url',
]);

if ($result->fails()) {
    $errors = $result->errors();       // ['name' => ['Name is required'], ...]
    $firstError = $result->first('name');
}

// Available rules: required, string, integer, numeric, email, url, boolean,
// min:N, max:N, between:M,N, in:a,b,c, nullable, confirmed, array, date, ip
\`\`\`

---

## Config (wpzylos-config)

Dot-notation config with .env support.

\`\`\`php
$config = $app->make(ConfigRepository::class);

// Read config/app.php values
$name = $config->get('app.name');
$debug = $config->get('app.debug', false);
$cap = $config->get('app.capability', 'manage_options');

// Set at runtime
$config->set('app.debug', true);

// Check existence
if ($config->has('app.providers')) { /* ... */ }

// Get all values
$all = $config->all();
\`\`\`

---

## I18n (wpzylos-i18n)

WordPress internationalization wrapper.

\`\`\`php
$i18n = $app->make(Translator::class);
$td = $app->context()->textDomain();

// Translation
$text = __('Hello World', $td);
$text = _e('Display this', $td);
$text = sprintf(_n('%d item', '%d items', $count, $td), $count);

// The framework auto-loads text domain from resources/lang/ directory
\`\`\`

---

## Mail (wpzylos-mail)

Fluent email abstraction over wp_mail().

\`\`\`php
$mailer = $app->make(Mailer::class);

$mailer->to('user@example.com')
    ->subject('Welcome!')
    ->html('<h1>Welcome to our plugin</h1>')
    ->send();

// With attachments
$mailer->to('admin@site.com')
    ->cc('manager@site.com')
    ->subject('Monthly Report')
    ->html($view->render('emails/report', $data))
    ->attach('/path/to/report.pdf')
    ->send();
\`\`\`

---

## Notification (wpzylos-notification)

Multi-channel notification system (email, database, custom).

\`\`\`php
class OrderShipped extends Notification
{
    public function __construct(private Order $order) {}

    public function via(): array { return ['mail', 'database']; }

    public function toMail(): MailMessage
    {
        return (new MailMessage)
            ->subject('Order Shipped')
            ->line("Your order #{$this->order->id} has been shipped.");
    }

    public function toDatabase(): array
    {
        return ['order_id' => $this->order->id, 'message' => 'Order shipped'];
    }
}

// Send
$notifier = $app->make(NotificationManager::class);
$notifier->send($user, new OrderShipped($order));
\`\`\`

---

## Queue (wpzylos-queue)

Lightweight background job queue using WordPress cron.

\`\`\`php
class ProcessImageJob implements ShouldQueue
{
    public function __construct(private int $attachmentId) {}

    public function handle(): void
    {
        // Heavy processing happens in background
        $image = wp_get_attachment_image_src($this->attachmentId, 'full');
        // ... process image ...
    }
}

// Dispatch
$queue = $app->make(QueueManager::class);
$queue->push(new ProcessImageJob($attachmentId));
$queue->later(300, new ProcessImageJob($attachmentId)); // delay 5 minutes
\`\`\`

---

## Scheduler (wpzylos-scheduler)

Fluent task scheduler using WordPress cron.

\`\`\`php
// In ServiceProvider boot():
$scheduler = $app->make(Scheduler::class);

$scheduler->call(function () use ($app) {
    $app->make(CleanupService::class)->run();
})->daily();

$scheduler->call([ReportService::class, 'generate'])
    ->weekly()
    ->at('03:00');

$scheduler->call([CacheService::class, 'clear'])
    ->everyFiveMinutes();

// Available: everyMinute, everyFiveMinutes, everyTenMinutes, everyFifteenMinutes,
// everyThirtyMinutes, hourly, daily, weekly, monthly, at('HH:MM')
\`\`\`

---

## Assets (wpzylos-assets)

Asset management with Vite support and versioning.

\`\`\`php
$assets = $app->make(AssetManager::class);
$ctx = $app->context();

// Enqueue styles
$assets->style($ctx->assetHandle('admin'), $ctx->url('resources/assets/admin.css'))
    ->version($ctx->version())
    ->enqueue();

// Enqueue scripts with dependencies
$assets->script($ctx->assetHandle('app'), $ctx->url('resources/assets/app.js'))
    ->dependencies(['jquery'])
    ->version($ctx->version())
    ->inFooter()
    ->localize('myPluginData', [
        'ajaxUrl' => admin_url('admin-ajax.php'),
        'nonce' => wp_create_nonce('my_action'),
        'restUrl' => rest_url($ctx->slug() . '/v1'),
    ])
    ->enqueue();

// Conditional loading in ServiceProvider boot():
$hooks->wpAction('admin_enqueue_scripts', function (string $hook) use ($app) {
    if (!str_contains($hook, $app->context()->slug())) return;
    // enqueue only on plugin pages
});
\`\`\`

---

## Logger (wpzylos-logger)

PSR-3 compliant logging to files.

\`\`\`php
$logger = $app->make(LoggerInterface::class);

$logger->info('Contact created', ['id' => $contact->id]);
$logger->warning('Rate limit approaching', ['count' => $count]);
$logger->error('Payment failed', ['order_id' => $orderId, 'error' => $e->getMessage()]);
$logger->debug('Query executed', ['sql' => $sql, 'time' => $time]);

// Logs stored in wp-content/uploads/{plugin-slug}/logs/
\`\`\`

---

## HTTP (wpzylos-http)

Request/Response objects and middleware pipeline.

\`\`\`php
// In controller
use WPZylos\\Framework\\Http\\Request;
use WPZylos\\Framework\\Http\\Response;

class ContactController
{
    public function store(Request $request): Response
    {
        $name = $request->input('name');
        $email = $request->input('email', 'default@example.com');
        $all = $request->all();
        $file = $request->file('avatar');

        return Response::json(['id' => $id, 'message' => 'Created'], 201);
    }
}

// Middleware
class AuthMiddleware implements MiddlewareInterface
{
    public function handle(Request $request, callable $next): Response
    {
        if (!current_user_can('manage_options')) {
            return Response::json(['error' => 'Unauthorized'], 403);
        }
        return $next($request);
    }
}
\`\`\`

---

## Requirements (wpzylos-requirements)

Environment and dependency validation.

\`\`\`php
$checker = new RequirementsChecker($context);
$checker->php('8.1');
$checker->wp('6.0');
$checker->extension('mbstring');
$checker->extension('intl');
$checker->plugin('woocommerce/woocommerce.php', '8.0');

if (!$checker->passes()) {
    $checker->showAdminNotice();
    return; // Don't boot the plugin
}
\`\`\`

---

## PluginContext Helper Methods

Every plugin has a PluginContext that provides identity and utility methods:

\`\`\`php
$ctx = $app->context();

// Identity
$ctx->slug();          // 'my-plugin'
$ctx->prefix();        // 'mp_'
$ctx->textDomain();    // 'my-plugin'
$ctx->version();       // '1.0.0'
$ctx->namespace();     // 'MyPlugin'

// Paths & URLs
$ctx->file();          // /path/to/my-plugin.php
$ctx->path('app/Models');    // /path/to/app/Models
$ctx->url('resources/assets/style.css');  // https://site.com/wp-content/plugins/my-plugin/resources/assets/style.css

// Prefixed identifiers (prevent collisions)
$ctx->hook('contact_saved');     // 'mp_contact_saved'
$ctx->optionKey('settings');     // 'mp_settings'
$ctx->transientKey('cache');     // 'mp_cache'
$ctx->cronHook('cleanup');       // 'mp_cleanup'
$ctx->tableName('contacts');     // 'wp_mp_contacts'
$ctx->metaKey('rating');         // '_mp_rating'
$ctx->assetHandle('admin-css');  // 'my-plugin-admin-css'
\`\`\`
`,
      }],
    };
  }
);

// ═══════════════════════════════════════════════════════════════════════════
// PROMPTS
// ═══════════════════════════════════════════════════════════════════════════

server.prompt(
  'create_plugin',
  'Guided workflow for creating a new WordPress plugin using the WPZylos framework',
  {
    name: z.string().describe('Plugin name (e.g., "WP Testimonials")'),
    slug: z.string().describe('Plugin slug (e.g., "wp-testimonials")'),
    description: z.string().describe('Short plugin description'),
    features: z.string().optional().describe('Comma-separated features (e.g., "cpt,settings,rest-api,shortcode")'),
  },
  async ({ name, slug, description, features }) => {
    const featureList = features?.split(',').map((f) => f.trim()) || [];

    return {
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Create a new WordPress plugin called "${name}" (slug: ${slug}) using the WPZylos framework.

Description: ${description}
Features needed: ${featureList.length > 0 ? featureList.join(', ') : 'basic plugin structure'}

## Instructions for the AI agent:

1. First, read the resource wpzylos://scaffold/structure to understand the plugin structure
2. Read wpzylos://architecture/rules for coding rules
3. Call set_project_target to target the new plugin directory
4. Use recommend_package for each feature to identify needed packages
5. Generate all required files using the generate_* tools or by reading stubs with get_stub_content
6. Ensure all ServiceProviders are registered in bootstrap/app.php (inline with phases)
7. Follow security rules: nonce verification, capability checks, output escaping
8. Use PluginContext::create([...]) factory, NOT new PluginContext()
9. Use framework abstractions — NEVER raw add_action/add_filter without HookManager

Generate production-quality code following ALL framework conventions.`,
        },
      }],
    };
  }
);

server.prompt(
  'audit_plugin',
  'Audit an existing WPZylos plugin for framework compliance, security, and code quality',
  {
    path: z.string().describe('Path to the plugin to audit'),
    area: z.enum(['all', 'security', 'conventions', 'structure']).optional().describe('Audit area (default: all)'),
  },
  async ({ path, area }) => {
    return {
      messages: [{
        role: 'user',
        content: {
          type: 'text',
          text: `Audit the WPZylos plugin at "${path}" for ${area || 'all areas'}.

## Instructions:

1. Call set_project_target with the plugin path
2. Read wpzylos://architecture/rules for the framework rules
3. Check folder structure against wpzylos://scaffold/structure
4. Use inspect_file on key files (entry point, bootstrap, providers)
5. Look for:
   - Direct add_action/add_filter usage (should use HookManager)
   - Missing nonce verification on form handlers
   - Missing capability checks on admin actions
   - Unescaped output (must use e()/ea()/eu()/kses())
   - Raw SQL without $wpdb->prepare()
   - Hardcoded WPZylos namespaces in entry file
   - Missing ServiceProvider registration
   - Wrong namespace patterns
6. Report findings with severity (ERROR/WARNING/INFO) and suggestions`,
        },
      }],
    };
  }
);

server.prompt(
  'add_feature',
  'Plan and implement a new feature in an existing WPZylos plugin',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    feature: z.string().describe('Feature description (e.g., "email notification system")'),
  },
  async ({ pluginPath, feature }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Add a new feature to the WPZylos plugin at "${pluginPath}": ${feature}

## Instructions:
1. Call set_project_target to target the plugin
2. Call inspect_project_summary to understand current plugin structure
3. Call recommend_package to identify which framework packages are needed
4. Use the appropriate scaffold_* tool if this is a CRUD, CPT, REST, or Settings feature
5. Otherwise, use generate_* tools for individual components
6. Register new ServiceProvider in config/services.php
7. Follow ALL rules from wpzylos://architecture/rules
8. Use context-based prefixing for custom hooks
9. Ensure new code uses framework abstractions (HookManager, Router, Gate, etc.)`,
      },
    }],
  })
);

server.prompt(
  'add_cpt',
  'Add a Custom Post Type with taxonomy, metabox, and admin columns',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    postType: z.string().describe('Post type name (e.g., "Testimonial")'),
    slug: z.string().describe('Post type slug (e.g., "testimonial")'),
  },
  async ({ pluginPath, postType, slug }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Add Custom Post Type "${postType}" (slug: ${slug}) to plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Call scaffold_cpt_module with the parameters
3. Customize labels, supports, icon, etc.
4. Register the new ServiceProvider
5. Follow hook prefixing rules — use $hooks->action() for custom hooks`,
      },
    }],
  })
);

server.prompt(
  'add_rest_api',
  'Add REST API endpoints to an existing WPZylos plugin',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    resource: z.string().describe('API resource name (e.g., "Product")'),
  },
  async ({ pluginPath, resource }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Add REST API for "${resource}" to plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Call scaffold_rest_module with resource="${resource}"
3. Add validation using wpzylos-validation
4. Add authorization using wpzylos-security (Gate or AuthMiddleware)
5. Use Response::json() for all responses — never wp_send_json()
6. Register the API ServiceProvider`,
      },
    }],
  })
);

server.prompt(
  'add_settings_page',
  'Add an admin settings page to a WPZylos plugin',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    pageTitle: z.string().describe('Settings page title'),
    sections: z.string().optional().describe('Comma-separated sections'),
  },
  async ({ pluginPath, pageTitle, sections }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Add admin settings page "${pageTitle}" to plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Call scaffold_settings_page with sections="${sections || 'general'}"
3. Use ViewFactory for rendering — never raw include
4. Option keys must use context prefix: $context->prefix('option_name')
5. Add nonce verification and capability checks
6. Register the Settings ServiceProvider`,
      },
    }],
  })
);

server.prompt(
  'debug_hook',
  'Debug why a WordPress hook is not working in a WPZylos plugin',
  {
    hookName: z.string().describe('The hook name (e.g., "init", "admin_menu")'),
    pluginPath: z.string().describe('Path to the plugin'),
    issue: z.string().describe('Description of the issue'),
  },
  async ({ hookName, pluginPath, issue }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Debug hook issue in plugin at "${pluginPath}".
Hook: ${hookName} | Issue: ${issue}

## Check:
1. Call validate_hook_usage on the plugin
2. Is hook registered via $hooks->wpAction('${hookName}') for WP core hooks?
3. Is hook registered via $hooks->action('name') for custom hooks (auto-prefixed)?
4. Is the ServiceProvider properly booted?
5. Are hooks in boot(), not register()?
6. Common mistakes: raw add_action(), hooks in register(), wrong timing`,
      },
    }],
  })
);

server.prompt(
  'convert_to_framework',
  'Convert a traditional WordPress plugin to use WPZylos framework',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    pluginName: z.string().describe('Plugin name'),
    slug: z.string().describe('Plugin slug'),
  },
  async ({ pluginPath, pluginName, slug }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Convert "${pluginName}" at "${pluginPath}" to WPZylos framework.

## Steps:
1. Analyze with inspect_file and detect_framework_violations
2. Create framework structure (composer.json, bootstrap/app.php, PluginContext)
3. Replace raw WP patterns with framework abstractions:
   - add_action → HookManager->wpAction()
   - register_post_type → PostType class
   - wp_send_json → Response::json()
   - current_user_can → Gate->authorize()
4. Group code into ServiceProviders
5. Move views to resources/views/, routes to routes/
6. Validate with validate_plugin_structure and validate_security_compliance`,
      },
    }],
  })
);

server.prompt(
  'woo_create_extension',
  'Guided workflow for building a WooCommerce extension using WPZylos framework',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    extensionType: z.string().describe('Extension type: payment-gateway, shipping-method, email, product-tab, widget, rest-api'),
    name: z.string().describe('Extension name'),
  },
  async ({ pluginPath, extensionType, name }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Build a WooCommerce ${extensionType} named "${name}" in plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Read wpzylos://woocommerce/dev-guide for best practices
3. Use the appropriate woo_scaffold_* tool for "${extensionType}"
4. Ensure HPOS compatibility is declared (before_woocommerce_init)
5. Add WooCommerce dependency check (class_exists('WooCommerce'))
6. Register via ServiceProvider in config/services.php
7. Run woo_validate_integration to verify compliance
8. Use woo_search_hooks to find relevant WooCommerce hooks`,
      },
    }],
  })
);

server.prompt(
  'gutenberg_create_block',
  'Guided workflow for creating a Gutenberg block using WPZylos framework',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    blockType: z.string().describe('Block type: static, dynamic, pattern, style, sidebar'),
    blockName: z.string().describe('Block name in kebab-case'),
  },
  async ({ pluginPath, blockType, blockName }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Create a Gutenberg ${blockType} block named "${blockName}" in plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Read wpzylos://gutenberg/dev-guide
3. Use the appropriate gutenberg_scaffold_* tool for "${blockType}"
4. Ensure block.json has apiVersion 3, all required fields
5. Add PHP registration in a ServiceProvider
6. Validate with gutenberg_validate_block
7. Check i18n with i18n_validate`,
      },
    }],
  })
);

server.prompt(
  'multisite_setup',
  'Guided workflow for adding WordPress Multisite support to a WPZylos plugin',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    features: z.string().describe('Features needed: network-admin, site-options, or both'),
  },
  async ({ pluginPath, features }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Add WordPress Multisite support (${features}) to plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Read wpzylos://guides/multisite
3. Add is_multisite() guard in ServiceProvider boot()
4. Use multisite_scaffold_network_admin for network settings page
5. Use multisite_scaffold_site_option for network-wide options with per-site overrides
6. Validate with multisite_validate
7. Add "Network: true" to plugin header if network-activatable`,
      },
    }],
  })
);

server.prompt(
  'add_cli_command',
  'Guided workflow for adding a WP-CLI command to a WPZylos plugin',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    commandName: z.string().describe('Command name (e.g., "sync-data")'),
    description: z.string().describe('What the command does'),
  },
  async ({ pluginPath, commandName, description }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Add a WP-CLI command "${commandName}" (${description}) to plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Use scaffold_wp_cli_command to generate command class + ServiceProvider
3. Add command arguments/flags as needed
4. Register provider in config/services.php
5. Use scaffold_test_suite to add tests`,
      },
    }],
  })
);

server.prompt(
  'add_custom_table',
  'Guided workflow for adding a custom database table to a WPZylos plugin',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    tableName: z.string().describe('Table name without prefix'),
    columns: z.string().describe('Columns (name:type pairs)'),
  },
  async ({ pluginPath, tableName, columns }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Add custom database table "${tableName}" with columns "${columns}" to plugin at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Use scaffold_custom_table to generate migration + CRUD model
3. Call migration in plugin activation hook
4. Call cleanup in uninstall hook
5. Use generate_test to create table tests`,
      },
    }],
  })
);

server.prompt(
  'setup_tests',
  'Guided workflow for setting up PHPUnit tests in a WPZylos plugin',
  {
    pluginPath: z.string().describe('Path to the plugin'),
    pluginSlug: z.string().describe('Plugin slug'),
  },
  async ({ pluginPath, pluginSlug }) => ({
    messages: [{
      role: 'user',
      content: {
        type: 'text',
        text: `Set up PHPUnit testing for plugin "${pluginSlug}" at "${pluginPath}".

## Instructions:
1. Call set_project_target
2. Use scaffold_test_suite with testType="both"
3. Add phpunit/phpunit to composer require-dev
4. Generate tests for each service class
5. Run validation tools to find untested areas`,
      },
    }],
  })
);

// ═══════════════════════════════════════════════════════════════════════════
// FORMATTING HELPERS
// ═══════════════════════════════════════════════════════════════════════════

function formatPackageDetail(pkg: PackageInfo) {
  return {
    name: pkg.shortName,
    fullName: pkg.name,
    layer: pkg.layer,
    description: pkg.description,
    responsibility: pkg.responsibility,
    namespace: pkg.namespace,
    composerName: pkg.composerName,
    dependencies: pkg.dependencies,
    path: pkg.path,
    srcFiles: pkg.srcFileCount,
    stubs: pkg.stubs.map((s) => ({ name: s.name, tokens: s.tokens })),
    classes: pkg.classes.map(formatClassInfo),
  };
}

function formatClassInfo(cls: ClassInfo) {
  return {
    name: cls.name,
    fqcn: cls.fqcn,
    type: cls.type,
    extends: cls.extends,
    implements: cls.implements,
    traits: cls.uses,
    docblock: cls.docblock,
    methods: cls.methods.map(formatMethodSignature),
    properties: cls.properties.map((p) => ({
      name: p.name,
      type: p.type,
      visibility: p.visibility,
      static: p.isStatic,
      readonly: p.isReadonly,
      default: p.defaultValue,
    })),
    constants: cls.constants.map((c) => ({
      name: c.name,
      value: c.value,
      visibility: c.visibility,
    })),
    imports: cls.imports,
  };
}

function formatMethodSignature(m: MethodSignature) {
  const params = m.parameters.map((p) =>
    `${p.isNullable ? '?' : ''}${p.type ? p.type + ' ' : ''}${p.isVariadic ? '...' : ''}$${p.name}${p.defaultValue ? ' = ' + p.defaultValue : ''}`
  ).join(', ');

  return {
    name: m.name,
    visibility: m.visibility,
    static: m.isStatic,
    abstract: m.isAbstract,
    signature: `${m.visibility}${m.isStatic ? ' static' : ''} function ${m.name}(${params})${m.returnType ? ': ' + m.returnType : ''}`,
    parameters: m.parameters,
    returnType: m.returnType,
    docblock: m.docblock,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// REGISTER TOOL MODULES
// ═══════════════════════════════════════════════════════════════════════════

registerGenerationTools(server, FRAMEWORK_ROOT);
registerValidationTools(server, FRAMEWORK_ROOT);
registerScaffoldingTools(server, FRAMEWORK_ROOT);
registerAdvancedTools(server, FRAMEWORK_ROOT);
registerWooCommerceTools(server, FRAMEWORK_ROOT);
registerGutenbergTools(server, FRAMEWORK_ROOT);
registerMultisiteAndWcBlocksTools(server, FRAMEWORK_ROOT);
registerEnhancementTools(server, FRAMEWORK_ROOT);
registerNicheTools(server, FRAMEWORK_ROOT);

// ═══════════════════════════════════════════════════════════════════════════
// START SERVER
// ═══════════════════════════════════════════════════════════════════════════

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  console.error('WPZylos MCP server error:', error);
  process.exit(1);
});
