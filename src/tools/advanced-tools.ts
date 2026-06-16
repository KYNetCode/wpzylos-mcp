/**
 * WPZylos MCP — Advanced Tools.
 *
 * High-impact tools that complete the MCP's capabilities:
 * - scaffold_plugin: full plugin generation
 * - inspect_hook_map: hook→callback mapping
 * - inspect_dependency_graph: class dependency analysis
 * - search_in_project: text search in plugin files
 * - generate_migration: field-aware migration generation
 * - generate_test: PHPUnit test generation
 * - validate_composer_autoload: PSR-4 verification
 * - inspect_conventions: coding pattern detection
 * - validate_plugin_header: WP header validation
 * - inspect_providers: ServiceProvider inventory
 * - list_all_methods: flat method reference
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFile, readdir, stat } from 'fs/promises';
import { join, resolve, relative, basename, extname } from 'path';
import fg from 'fast-glob';
import { analyzePhpFile } from '../engine/file-analyzer.js';
import { discoverPackages } from '../engine/package-registry.js';
import { getStub, compileStub } from '../engine/stub-registry.js';

/**
 * Register all advanced tools.
 */
export function registerAdvancedTools(server: McpServer, frameworkRoot: string): void {

  // ═══════════════════════════════════════════════════════════════════════════
  // scaffold_plugin — Generate a complete new plugin
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'scaffold_plugin',
    'Generate a complete new WPZylos plugin with all required files: entry file, bootstrap, PluginContext, Activator, Deactivator, Uninstaller, composer.json, config files, and directory structure. Based on the wpzylos-scaffold template.',
    {
      name: z.string().describe('Plugin name (e.g., "WP Testimonials")'),
      slug: z.string().describe('Plugin slug (e.g., "wp-testimonials")'),
      namespace: z.string().describe('Root PHP namespace (e.g., "WPTestimonials")'),
      prefix: z.string().describe('Hook/option prefix (e.g., "wpt")'),
      textDomain: z.string().describe('Text domain (e.g., "wp-testimonials")'),
      description: z.string().optional().describe('Plugin description'),
      author: z.string().optional().describe('Author name'),
      authorUri: z.string().optional().describe('Author website'),
      minPhp: z.string().optional().describe('Minimum PHP version (default: 8.1)'),
      minWp: z.string().optional().describe('Minimum WordPress version (default: 6.0)'),
    },
    async ({ name, slug, namespace, prefix, textDomain, description, author, authorUri, minPhp, minWp }) => {
      const desc = description || `${name} WordPress plugin built with WPZylos framework.`;
      const php = minPhp || '8.1';
      const wp = minWp || '6.0';
      const authorName = author || '';
      const authorUrl = authorUri || '';

      const files: { path: string; description: string; code: string }[] = [];

      // 1. Main plugin entry file
      files.push({
        path: `${slug}.php`,
        description: 'Plugin entry point with WordPress header, PluginContext::create(), static lifecycle hooks, callable bootstrap',
        code: `<?php
/**
 * Plugin Name:       ${name}
 * Plugin URI:        
 * Description:       ${desc}
 * Version:           1.0.0
 * Author:            ${authorName}
 * Author URI:        ${authorUrl}
 * License:           GPL-2.0+
 * License URI:       http://www.gnu.org/licenses/gpl-2.0.txt
 * Text Domain:       ${textDomain}
 * Domain Path:       /resources/lang
 * Requires PHP:      ${php}
 * Requires at least: ${wp}
 */

declare(strict_types=1);

defined('ABSPATH') || exit;

if (file_exists(__DIR__ . '/vendor/autoload.php')) {
    require_once __DIR__ . '/vendor/autoload.php';
}

use ${namespace}\\Core\\PluginContext;
use ${namespace}\\Lifecycle\\Activator;
use ${namespace}\\Lifecycle\\Deactivator;

// Create plugin context — single source of truth for plugin identity.
$context = PluginContext::create([
    'file'       => __FILE__,
    'slug'       => '${slug}',
    'prefix'     => '${prefix}_',
    'textDomain' => '${textDomain}',
    'version'    => '1.0.0',
    'namespace'  => '${namespace}',
]);

// Activation/Deactivation hooks (static methods — lightweight closures only).
register_activation_hook(__FILE__, static function () use ($context) {
    Activator::activate($context);
});

register_deactivation_hook(__FILE__, static function () use ($context) {
    Deactivator::deactivate($context);
});

// Boot the application on plugins_loaded.
add_action('plugins_loaded', static function () use ($context) {
    $bootstrap = require __DIR__ . '/bootstrap/app.php';
    if (is_callable($bootstrap)) {
        $bootstrap($context);
    }
});
`,
      });

      // 2. bootstrap/app.php — Callable factory with 8-phase provider registration
      files.push({
        path: 'bootstrap/app.php',
        description: 'Application factory: returns callable that creates Application, registers 18 providers in 8 phases, and boots',
        code: `<?php
/**
 * ${name} — Application Bootstrap.
 *
 * @package ${namespace}
 */

declare(strict_types=1);

use WPZylos\\Framework\\Core\\Application;
use WPZylos\\Framework\\Container\\Container;

/** @var \\${namespace}\\Core\\PluginContext $${prefix}Context */

// Build the container.
$container = new Container();
$container->instance('context', $${prefix}Context);

// Create the application.
$app = new Application($container, $${prefix}Context);

// Register service providers.
$providers = require __DIR__ . '/../config/services.php';

foreach ($providers as $providerClass) {
    $app->register(new $providerClass($container));
}

// Boot the application.
$app->boot();
`,
      });

      // 3. config/services.php
      files.push({
        path: 'config/services.php',
        description: 'ServiceProvider registration list',
        code: `<?php
/**
 * Service Providers.
 *
 * Register all service providers for the plugin.
 *
 * @package ${namespace}
 */

return [
    // ${namespace}\\Providers\\ExampleServiceProvider::class,
];
`,
      });

      // 4. config/app.php
      files.push({
        path: 'config/app.php',
        description: 'Application configuration',
        code: `<?php
/**
 * Application Configuration.
 *
 * @package ${namespace}
 */

return [
    'name'        => '${name}',
    'slug'        => '${slug}',
    'version'     => '1.0.0',
    'prefix'      => '${prefix}',
    'text_domain' => '${textDomain}',
    'min_php'     => '${php}',
    'min_wp'      => '${wp}',
];
`,
      });

      // 5. app/Core/PluginContext.php
      files.push({
        path: 'app/Core/PluginContext.php',
        description: 'Plugin identity: slug, namespace, prefix, text domain, paths',
        code: `<?php

declare(strict_types=1);

namespace ${namespace}\\Core;

use WPZylos\\Framework\\Core\\ContextInterface;

/**
 * Plugin context — defines the plugin's identity.
 */
class PluginContext implements ContextInterface
{
    private string \$pluginFile;
    private string \$slug;
    private string \$namespace;
    private string \$prefix;
    private string \$textDomain;

    public function __construct(
        string \$pluginFile,
        string \$slug,
        string \$namespace,
        string \$prefix,
        string \$textDomain
    ) {
        \$this->pluginFile = \$pluginFile;
        \$this->slug       = \$slug;
        \$this->namespace  = \$namespace;
        \$this->prefix     = \$prefix;
        \$this->textDomain = \$textDomain;
    }

    public function slug(): string { return \$this->slug; }
    public function namespace(): string { return \$this->namespace; }
    public function prefix(?string \$key = null): string
    {
        return \$key ? \$this->prefix . '_' . \$key : \$this->prefix;
    }
    public function textDomain(): string { return \$this->textDomain; }
    public function pluginFile(): string { return \$this->pluginFile; }
    public function pluginDir(): string { return dirname(\$this->pluginFile); }
    public function pluginUrl(): string { return plugin_dir_url(\$this->pluginFile); }
}
`,
      });

      // 6. Lifecycle classes
      for (const [className, method, desc] of [
        ['Activator', 'activate', 'Plugin activation logic'],
        ['Deactivator', 'deactivate', 'Plugin deactivation logic'],
        ['Uninstaller', 'uninstall', 'Plugin uninstall cleanup'],
      ] as const) {
        files.push({
          path: `app/Lifecycle/${className}.php`,
          description: desc,
          code: `<?php

declare(strict_types=1);

namespace ${namespace}\\Lifecycle;

use ${namespace}\\Core\\PluginContext;

/**
 * ${desc}.
 */
class ${className}
{
    private PluginContext \$context;

    public function __construct(PluginContext \$context)
    {
        \$this->context = \$context;
    }

    /**
     * Run ${method} logic.
     */
    public function ${method}(): void
    {
        // TODO: Implement ${method} logic.
    }
}
`,
        });
      }

      // 7. composer.json
      files.push({
        path: 'composer.json',
        description: 'Composer config with PSR-4 autoload and framework dependencies',
        code: JSON.stringify({
          name: `wpzylos/${slug}`,
          description: desc,
          type: 'wordpress-plugin',
          license: 'GPL-2.0+',
          authors: authorName ? [{ name: authorName, homepage: authorUrl }] : [],
          require: {
            php: `>=${php}`,
            'wpzylos/core': '^1.0',
            'wpzylos/container': '^1.0',
            'wpzylos/hooks': '^1.0',
            'wpzylos/config': '^1.0',
          },
          autoload: {
            'psr-4': {
              [`${namespace}\\`]: 'app/',
            },
          },
          'require-dev': {
            'phpunit/phpunit': '^10.0',
          },
        }, null, 4),
      });

      // 8. Directory stubs (empty dirs with .gitkeep)
      const dirs = [
        'app/Http/Controllers',
        'app/Http/Middleware',
        'app/Models',
        'app/Providers',
        'app/Services',
        'database/migrations',
        'resources/views',
        'routes',
        'tests/Unit',
        'tests/Feature',
        'languages',
      ];

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginName: name,
            slug,
            namespace,
            prefix,
            textDomain,
            filesGenerated: files.length,
            directoriesToCreate: dirs,
            nextSteps: [
              `1. Create directory: ${slug}/`,
              '2. Write all generated files to their paths',
              '3. Run: composer install',
              '4. Add service providers to config/services.php as you build features',
              '5. Use generate_* and scaffold_* tools to add components',
            ],
            files,
          }, null, 2),
        }],
      };
    }
  );
  // ═══════════════════════════════════════════════════════════════════════════
  // build_from_blueprint — Generate entire plugin from a feature spec
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'build_from_blueprint',
    'Generate an ENTIRE WPZylos plugin from a comprehensive blueprint specification. Produces all files: entry, bootstrap, PluginContext, models, controllers, migrations, routes, providers, views, and config. The ultimate one-shot generation tool.',
    {
      name: z.string().describe('Plugin name (e.g., "WP Contact Manager")'),
      slug: z.string().describe('Plugin slug (e.g., "wp-contact-manager")'),
      namespace: z.string().describe('Root PHP namespace (e.g., "WPContactManager")'),
      prefix: z.string().describe('Hook/option prefix (e.g., "wpcm")'),
      textDomain: z.string().describe('Text domain (e.g., "wp-contact-manager")'),
      description: z.string().optional().describe('Plugin description'),
      author: z.string().optional().describe('Author name'),
      models: z.array(z.object({
        name: z.string().describe('Model name (PascalCase, e.g., "Contact")'),
        table: z.string().describe('Database table name without prefix (e.g., "contacts")'),
        fillable: z.array(z.string()).describe('Fillable field names'),
        casts: z.record(z.string()).optional().describe('Field casts (e.g., {"id": "int", "created_at": "datetime"})'),
      })).optional().describe('Database models to generate'),
      migrations: z.array(z.object({
        name: z.string().describe('Migration class name (e.g., "CreateContactsTable")'),
        table: z.string().describe('Table name without prefix'),
        columns: z.array(z.object({
          name: z.string(),
          type: z.string().describe('MySQL column type (e.g., "varchar(255)", "text", "bigint(20) unsigned")'),
          nullable: z.boolean().optional(),
          default: z.string().optional(),
        })).describe('Table columns'),
        indexes: z.array(z.string()).optional().describe('Column names to index'),
      })).optional().describe('Database migrations to generate'),
      controllers: z.array(z.object({
        name: z.string().describe('Controller class name (e.g., "ContactController")'),
        type: z.enum(['rest', 'admin', 'ajax']).describe('Controller type'),
        methods: z.array(z.string()).optional().describe('Methods (e.g., ["index", "store", "show", "update", "destroy"])'),
        model: z.string().optional().describe('Associated model name'),
      })).optional().describe('Controllers to generate'),
      providers: z.array(z.string()).optional().describe('Service provider names (e.g., ["AppServiceProvider", "RouteServiceProvider"])'),
      routes: z.object({
        web: z.array(z.object({
          method: z.enum(['get', 'post', 'put', 'delete']),
          path: z.string(),
          controller: z.string(),
          action: z.string(),
        })).optional(),
        rest: z.array(z.object({
          method: z.enum(['get', 'post', 'put', 'delete']),
          path: z.string(),
          controller: z.string(),
          action: z.string(),
          permission: z.string().optional(),
        })).optional(),
        ajax: z.array(z.object({
          action: z.string(),
          controller: z.string(),
          method: z.string(),
          isPublic: z.boolean().optional(),
        })).optional(),
      }).optional().describe('Route definitions'),
      adminPages: z.array(z.object({
        name: z.string().describe('Page name'),
        slug: z.string().describe('Menu slug'),
        capability: z.string().optional(),
        icon: z.string().optional(),
      })).optional().describe('Admin pages to register'),
    },
    async ({ name, slug, namespace, prefix, textDomain, description, author, models, migrations, controllers, providers, routes, adminPages }) => {
      const desc = description || `${name} WordPress plugin built with WPZylos framework.`;
      const authorName = author || '';

      const files: { path: string; description: string; code: string }[] = [];

      // ─── SCAFFOLD BASE (entry, bootstrap, context, lifecycle, config) ───
      // Entry file
      files.push({
        path: `${slug}.php`,
        description: 'Plugin entry point',
        code: `<?php
/**
 * Plugin Name:       ${name}
 * Description:       ${desc}
 * Version:           1.0.0
 * Author:            ${authorName}
 * Text Domain:       ${textDomain}
 * Domain Path:       /resources/lang
 * Requires PHP:      8.1
 * Requires at least: 6.0
 */

declare(strict_types=1);
defined('ABSPATH') || exit;

if (file_exists(__DIR__ . '/vendor/autoload.php')) {
    require_once __DIR__ . '/vendor/autoload.php';
}

use ${namespace}\\\\Core\\\\PluginContext;
use ${namespace}\\\\Lifecycle\\\\Activator;
use ${namespace}\\\\Lifecycle\\\\Deactivator;

$context = PluginContext::create([
    'file'       => __FILE__,
    'slug'       => '${slug}',
    'prefix'     => '${prefix}_',
    'textDomain' => '${textDomain}',
    'version'    => '1.0.0',
    'namespace'  => '${namespace}',
]);

register_activation_hook(__FILE__, static function () use ($context) {
    Activator::activate($context);
});

register_deactivation_hook(__FILE__, static function () use ($context) {
    Deactivator::deactivate($context);
});

add_action('plugins_loaded', static function () use ($context) {
    $bootstrap = require __DIR__ . '/bootstrap/app.php';
    if (is_callable($bootstrap)) {
        $bootstrap($context);
    }
});
`,
      });

      // Bootstrap (callable with provider imports based on what's needed)
      const needsDb = (models && models.length > 0) || (migrations && migrations.length > 0);
      const needsRouting = routes && (routes.web || routes.rest || routes.ajax);
      const needsViews = adminPages && adminPages.length > 0;

      const userProviderImports = (providers || [])
        .map(p => `use ${namespace}\\\\Providers\\\\${p};`)
        .join('\\n');
      const userProviderRegistrations = (providers || [])
        .map(p => `    $app->register(new ${p}());`)
        .join('\\n');

      files.push({
        path: 'bootstrap/app.php',
        description: 'Application bootstrap callable',
        code: `<?php
declare(strict_types=1);

use ${namespace}\\\\Core\\\\PluginContext;
use WPZylos\\\\Framework\\\\Core\\\\Application;
use WPZylos\\\\Framework\\\\Config\\\\ConfigServiceProvider;
use WPZylos\\\\Framework\\\\Logger\\\\LoggerServiceProvider;
use WPZylos\\\\Framework\\\\I18n\\\\I18nServiceProvider;
use WPZylos\\\\Framework\\\\Hooks\\\\HookServiceProvider;
use WPZylos\\\\Framework\\\\Events\\\\EventServiceProvider;
use WPZylos\\\\Framework\\\\Security\\\\SecurityServiceProvider;
use WPZylos\\\\Framework\\\\Http\\\\HttpServiceProvider;
use WPZylos\\\\Framework\\\\Validation\\\\ValidationServiceProvider;
use WPZylos\\\\Framework\\\\Views\\\\ViewsServiceProvider;
use WPZylos\\\\Framework\\\\Database\\\\DatabaseServiceProvider;
use WPZylos\\\\Framework\\\\Model\\\\ModelServiceProvider;
use WPZylos\\\\Framework\\\\Migrations\\\\MigrationsServiceProvider;
use WPZylos\\\\Framework\\\\Routing\\\\RoutingServiceProvider;
use WPZylos\\\\Framework\\\\Assets\\\\AssetsServiceProvider;
use WPZylos\\\\Framework\\\\WpCli\\\\WpCliServiceProvider;
${userProviderImports}

return static function (PluginContext $context): Application {
    $app = new Application($context);

    // Foundation
    $app->register(new ConfigServiceProvider());
    $app->register(new LoggerServiceProvider());
    $app->register(new I18nServiceProvider());
    $app->register(new HookServiceProvider());
    $app->register(new EventServiceProvider());

    // Security + HTTP
    $app->register(new SecurityServiceProvider());
    $app->register(new HttpServiceProvider());
    $app->register(new ValidationServiceProvider());
    $app->register(new ViewsServiceProvider());

    // Database
    $app->register(new DatabaseServiceProvider());
    $app->register(new ModelServiceProvider());
    $app->register(new MigrationsServiceProvider());

    // Routing + Assets
    $app->register(new RoutingServiceProvider());
    $app->register(new AssetsServiceProvider());

    // CLI
    if (defined('WP_CLI') && WP_CLI) {
        $app->register(new WpCliServiceProvider());
    }

    // Plugin providers
${userProviderRegistrations}

    $app->boot();
    return $app;
};
`,
      });

      // PluginContext
      files.push({
        path: 'app/Core/PluginContext.php',
        description: 'Plugin identity with factory',
        code: `<?php
declare(strict_types=1);
namespace ${namespace}\\\\Core;
use WPZylos\\\\Framework\\\\Core\\\\Contracts\\\\ContextInterface;

class PluginContext implements ContextInterface
{
    private function __construct(
        private readonly string $file,
        private readonly string $slug,
        private readonly string $prefix,
        private readonly string $textDomain,
        private readonly string $version,
        private readonly string $namespace,
    ) {}

    public static function create(array $config): static
    {
        return new static(
            file: $config['file'],
            slug: $config['slug'],
            prefix: $config['prefix'],
            textDomain: $config['textDomain'],
            version: $config['version'],
            namespace: $config['namespace'],
        );
    }

    public function slug(): string { return $this->slug; }
    public function prefix(): string { return $this->prefix; }
    public function textDomain(): string { return $this->textDomain; }
    public function version(): string { return $this->version; }
    public function namespace(): string { return $this->namespace; }
    public function file(): string { return $this->file; }
    public function path(string $rel = ''): string { $b = dirname($this->file); return $rel ? $b . DIRECTORY_SEPARATOR . ltrim($rel, '/\\\\') : $b; }
    public function url(string $rel = ''): string { $b = plugin_dir_url($this->file); return $rel ? $b . ltrim($rel, '/') : $b; }
    public function hook(string $n): string { return $this->prefix . $n; }
    public function optionKey(string $k): string { return $this->prefix . $k; }
    public function tableName(string $n): string { global $wpdb; return $wpdb->prefix . $this->prefix . $n; }
    public function assetHandle(string $h): string { return $this->slug . '-' . $h; }
}
`,
      });

      // Lifecycle (static)
      for (const [cls, method] of [['Activator', 'activate'], ['Deactivator', 'deactivate'], ['Uninstaller', 'uninstall']]) {
        files.push({
          path: `app/Lifecycle/${cls}.php`,
          description: `${cls} with static ${method}`,
          code: `<?php
declare(strict_types=1);
namespace ${namespace}\\\\Lifecycle;
use ${namespace}\\\\Core\\\\PluginContext;

class ${cls}
{
    public static function ${method}(PluginContext $context): void
    {
        // TODO: Implement ${method} logic
    }
}
`,
        });
      }

      // Config
      files.push({
        path: 'config/app.php',
        description: 'Application config',
        code: `<?php
return [
    'name'       => '${name}',
    'debug'      => defined('WP_DEBUG') && WP_DEBUG,
    'providers'  => [],
    'capability' => 'manage_options',
];
`,
      });

      // ─── MODELS ───
      if (models && models.length > 0) {
        for (const model of models) {
          const fillableStr = model.fillable.map(f => `'${f}'`).join(', ');
          const castsStr = model.casts
            ? Object.entries(model.casts).map(([k, v]) => `        '${k}' => '${v}',`).join('\\n')
            : '';
          files.push({
            path: `app/Models/${model.name}.php`,
            description: `${model.name} model`,
            code: `<?php
declare(strict_types=1);
namespace ${namespace}\\\\Models;
use WPZylos\\\\Framework\\\\Model\\\\Model;

class ${model.name} extends Model
{
    protected string $table = '${model.table}';
    protected string $primaryKey = 'id';
    protected array $fillable = [${fillableStr}];
${castsStr ? `    protected array $casts = [\\n${castsStr}\\n    ];` : ''}
}
`,
          });
        }
      }

      // ─── MIGRATIONS ───
      if (migrations && migrations.length > 0) {
        for (let i = 0; i < migrations.length; i++) {
          const mig = migrations[i];
          const colDefs = mig.columns.map(c => {
            let def = `            ${c.name} ${c.type}`;
            if (!c.nullable) def += ' NOT NULL';
            if (c.default !== undefined) def += ` DEFAULT '${c.default}'`;
            return def;
          }).join(',\\n');
          const indexDefs = (mig.indexes || []).map(idx => `            KEY ${idx} (${idx})`).join(',\\n');
          const timestamp = `2024_01_01_00000${i}`;

          files.push({
            path: `database/migrations/${timestamp}_${mig.table}.php`,
            description: `Migration: ${mig.name}`,
            code: `<?php
declare(strict_types=1);
namespace ${namespace}\\\\Database\\\\Migrations;
use WPZylos\\\\Framework\\\\Migrations\\\\Migration;

class ${mig.name} extends Migration
{
    public function up(): void
    {
        $table = $this->context->tableName('${mig.table}');
        $charset = $this->charsetCollate();

        $this->runDbDelta("CREATE TABLE {$table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
${colDefs},
            created_at datetime DEFAULT CURRENT_TIMESTAMP,
            updated_at datetime DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            PRIMARY KEY (id)${indexDefs ? ',\\n' + indexDefs : ''}
        ) {$charset};");
    }

    public function down(): void
    {
        $this->dropTable('${mig.table}');
    }
}
`,
          });
        }
      }

      // ─── CONTROLLERS ───
      if (controllers && controllers.length > 0) {
        for (const ctrl of controllers) {
          const methods = ctrl.methods || ['index', 'store', 'show', 'update', 'destroy'];
          const modelImport = ctrl.model ? `use ${namespace}\\\\Models\\\\${ctrl.model};` : '';

          if (ctrl.type === 'rest') {
            const methodDefs = methods.map(m => {
              if (m === 'index') return `    public function index(Request $request): Response\\n    {\\n        // TODO: List all ${ctrl.model || 'items'}\\n        return Response::json([]);\\n    }`;
              if (m === 'store') return `    public function store(Request $request): Response\\n    {\\n        // TODO: Create new ${ctrl.model || 'item'}\\n        return Response::json(['message' => 'Created'], 201);\\n    }`;
              if (m === 'show') return `    public function show(Request $request): Response\\n    {\\n        $id = (int) $request->input('id');\\n        // TODO: Find ${ctrl.model || 'item'} by $id\\n        return Response::json([]);\\n    }`;
              if (m === 'update') return `    public function update(Request $request): Response\\n    {\\n        $id = (int) $request->input('id');\\n        // TODO: Update ${ctrl.model || 'item'} $id\\n        return Response::json(['message' => 'Updated']);\\n    }`;
              if (m === 'destroy') return `    public function destroy(Request $request): Response\\n    {\\n        $id = (int) $request->input('id');\\n        // TODO: Delete ${ctrl.model || 'item'} $id\\n        return Response::json(['message' => 'Deleted']);\\n    }`;
              return `    public function ${m}(Request $request): Response\\n    {\\n        // TODO: Implement ${m}\\n        return Response::json([]);\\n    }`;
            }).join('\\n\\n');

            files.push({
              path: `app/Http/Controllers/${ctrl.name}.php`,
              description: `REST controller: ${ctrl.name}`,
              code: `<?php
declare(strict_types=1);
namespace ${namespace}\\\\Http\\\\Controllers;
use WPZylos\\\\Framework\\\\Http\\\\Request;
use WPZylos\\\\Framework\\\\Http\\\\Response;
${modelImport}

class ${ctrl.name}
{
${methodDefs}
}
`,
            });
          } else if (ctrl.type === 'admin') {
            files.push({
              path: `app/Http/Controllers/${ctrl.name}.php`,
              description: `Admin controller: ${ctrl.name}`,
              code: `<?php
declare(strict_types=1);
namespace ${namespace}\\\\Http\\\\Controllers;
use WPZylos\\\\Framework\\\\Views\\\\ViewFactory;
${modelImport}

class ${ctrl.name}
{
    public function __construct(private ViewFactory $view) {}

    public function index(): void
    {
        echo $this->view->render('admin/${ctrl.model ? ctrl.model.toLowerCase() + 's' : 'index'}', []);
    }
}
`,
            });
          }
        }
      }

      // ─── ROUTES ───
      if (routes?.rest && routes.rest.length > 0) {
        const routeDefs = routes.rest.map(r => {
          const perm = r.permission ? `->permission('${r.permission}')` : '';
          return `    $router->${r.method}('${r.path}', [${r.controller}::class, '${r.action}'])${perm};`;
        }).join('\\n');

        files.push({
          path: 'routes/api.php',
          description: 'REST API routes',
          code: `<?php
declare(strict_types=1);
use WPZylos\\\\Framework\\\\Routing\\\\RestRouter;
${(controllers || []).filter(c => c.type === 'rest').map(c => `use ${namespace}\\\\Http\\\\Controllers\\\\${c.name};`).join('\\n')}

return static function (RestRouter $router): void {
${routeDefs}
};
`,
        });
      }

      if (routes?.web && routes.web.length > 0) {
        const routeDefs = routes.web.map(r =>
          `    $router->${r.method}('${r.path}', [${r.controller}::class, '${r.action}']);`
        ).join('\\n');

        files.push({
          path: 'routes/web.php',
          description: 'Frontend routes',
          code: `<?php
declare(strict_types=1);
use WPZylos\\\\Framework\\\\Routing\\\\Router;

return static function (Router $router): void {
${routeDefs}
};
`,
        });
      }

      if (routes?.ajax && routes.ajax.length > 0) {
        const routeDefs = routes.ajax.map(r => {
          const method = r.isPublic ? 'public' : 'private';
          return `    $router->${method}('${r.action}', [${r.controller}::class, '${r.method}']);`;
        }).join('\\n');

        files.push({
          path: 'routes/ajax.php',
          description: 'AJAX routes',
          code: `<?php
declare(strict_types=1);
use WPZylos\\\\Framework\\\\Routing\\\\AjaxRouter;
${(controllers || []).filter(c => c.type === 'ajax').map(c => `use ${namespace}\\\\Http\\\\Controllers\\\\${c.name};`).join('\\n')}

return static function (AjaxRouter $router): void {
${routeDefs}
};
`,
        });
      }

      // ─── PROVIDERS ───
      if (providers && providers.length > 0) {
        for (const provName of providers) {
          files.push({
            path: `app/Providers/${provName}.php`,
            description: `ServiceProvider: ${provName}`,
            code: `<?php
declare(strict_types=1);
namespace ${namespace}\\\\Providers;

use WPZylos\\\\Framework\\\\Core\\\\ServiceProvider;
use WPZylos\\\\Framework\\\\Core\\\\Contracts\\\\ApplicationInterface;
use WPZylos\\\\Framework\\\\Hooks\\\\HookManager;

class ${provName} extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        // Bind services here
    }

    public function boot(ApplicationInterface $app): void
    {
        $hooks = $app->make(HookManager::class);
        // Register hooks, routes, admin pages here
    }
}
`,
          });
        }
      }

      // ─── ADMIN PAGE VIEWS ───
      if (adminPages && adminPages.length > 0) {
        for (const page of adminPages) {
          files.push({
            path: `resources/views/admin/${page.slug}.php`,
            description: `Admin view: ${page.name}`,
            code: `<div class="wrap">
    <h1><?php echo esc_html('${page.name}'); ?></h1>
    <div class="card">
        <p><?php esc_html_e('${page.name} content goes here.', '${textDomain}'); ?></p>
    </div>
</div>
`,
          });
        }
      }

      // helpers + uninstall
      files.push({
        path: 'app/Support/helpers.php',
        description: 'Helper functions',
        code: `<?php\\ndeclare(strict_types=1);\\n`,
      });

      // Composer
      files.push({
        path: 'composer.json',
        description: 'Composer config',
        code: JSON.stringify({
          name: `KYNetCode/${slug}`,
          description: desc,
          type: 'wordpress-plugin',
          require: {
            php: '>=8.1',
            'KYNetCode/wpzylos-core': '^1.0',
            'KYNetCode/wpzylos-container': '^1.0',
            'KYNetCode/wpzylos-config': '^1.0',
            'KYNetCode/wpzylos-hooks': '^1.0',
            'KYNetCode/wpzylos-events': '^1.0',
            'KYNetCode/wpzylos-security': '^1.0',
            'KYNetCode/wpzylos-http': '^1.0',
            'KYNetCode/wpzylos-i18n': '^1.0',
            'KYNetCode/wpzylos-validation': '^1.0',
            'KYNetCode/wpzylos-views': '^1.0',
            'KYNetCode/wpzylos-database': '^1.0',
            'KYNetCode/wpzylos-routing': '^1.0',
          },
          autoload: {
            'psr-4': { [`${namespace}\\\\`]: 'app/' },
            files: ['app/Support/helpers.php'],
          },
        }, null, 4),
      });

      // Directory stubs
      const dirs = [
        'app/Http/Middleware', 'app/Services',
        'resources/lang', 'tests/Unit', 'tests/Feature',
      ];

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginName: name,
            slug,
            namespace,
            prefix,
            textDomain,
            filesGenerated: files.length,
            directoriesToCreate: dirs,
            summary: {
              models: models?.length || 0,
              migrations: migrations?.length || 0,
              controllers: controllers?.length || 0,
              providers: providers?.length || 0,
              routes: {
                web: routes?.web?.length || 0,
                rest: routes?.rest?.length || 0,
                ajax: routes?.ajax?.length || 0,
              },
              adminPages: adminPages?.length || 0,
            },
            nextSteps: [
              `1. Create directory: ${slug}/`,
              '2. Write all generated files to their paths',
              '3. Run: composer install',
              '4. Implement TODO methods in controllers',
              '5. Run migrations on activation',
              '6. Test with: ./vendor/bin/phpunit',
            ],
            files,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // inspect_hook_map — Map all hooks in a plugin
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'inspect_hook_map',
    'Map ALL hooks registered by a WPZylos plugin. Returns every add_action, add_filter, wpAction, wpFilter, action, filter call with callback, file, and line. Critical for debugging hook issues.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const hooks: { type: string; hookName: string; callback: string; file: string; line: number; method: string }[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const relPath = relative(pluginPath, file);

        lines.forEach((line, i) => {
          // add_action / add_filter (raw WP)
          const rawMatch = line.match(/\b(add_action|add_filter)\s*\(\s*['"]([\w\/]+)['"]\s*,\s*(.+?)\s*[,)]/);
          if (rawMatch) {
            hooks.push({
              type: rawMatch[1] === 'add_action' ? 'action' : 'filter',
              hookName: rawMatch[2],
              callback: rawMatch[3].trim(),
              file: relPath,
              line: i + 1,
              method: 'raw_wp',
            });
          }

          // HookManager: ->wpAction(), ->wpFilter(), ->action(), ->filter()
          const fwMatch = line.match(/->(wpAction|wpFilter|action|filter)\s*\(\s*['"]([\w\-\/]+)['"]\s*,\s*(.+?)\s*[,)]/);
          if (fwMatch) {
            const isWp = fwMatch[1].startsWith('wp');
            hooks.push({
              type: fwMatch[1].includes('Action') || fwMatch[1] === 'action' ? 'action' : 'filter',
              hookName: fwMatch[2],
              callback: fwMatch[3].trim(),
              file: relPath,
              line: i + 1,
              method: isWp ? 'wpAction/wpFilter (core hook)' : 'action/filter (custom, auto-prefixed)',
            });
          }

          // do_action / apply_filters (dispatching)
          const dispatchMatch = line.match(/\b(do_action|apply_filters)\s*\(\s*['"]([\w\/]+)['"]/);
          if (dispatchMatch) {
            hooks.push({
              type: dispatchMatch[1] === 'do_action' ? 'action_dispatch' : 'filter_dispatch',
              hookName: dispatchMatch[2],
              callback: '(dispatch)',
              file: relPath,
              line: i + 1,
              method: 'dispatch',
            });
          }
        });
      }

      // Group by type
      const actions = hooks.filter((h) => h.type === 'action');
      const filters = hooks.filter((h) => h.type === 'filter');
      const dispatches = hooks.filter((h) => h.type.includes('dispatch'));

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            totalHooks: hooks.length,
            summary: {
              actionsRegistered: actions.length,
              filtersRegistered: filters.length,
              hooksDispatched: dispatches.length,
              rawWpUsage: hooks.filter((h) => h.method === 'raw_wp').length,
              frameworkUsage: hooks.filter((h) => h.method !== 'raw_wp' && h.method !== 'dispatch').length,
            },
            hooks,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // inspect_dependency_graph — Class dependencies within a plugin
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'inspect_dependency_graph',
    'Analyze class-to-class dependencies within a plugin. Shows use/import statements, constructor injection, and method type hints to map which classes depend on which.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);

      const phpFiles = await fg('app/**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**'],
      });

      const graph: { class: string; file: string; dependsOn: string[]; dependedOnBy: string[] }[] = [];
      const allClassNames: Map<string, string> = new Map(); // fqcn → file

      // First pass: discover all classes
      for (const file of phpFiles) {
        try {
          const classes = await analyzePhpFile(file);
          for (const cls of classes) {
            allClassNames.set(cls.fqcn, relative(pluginPath, file));
          }
        } catch { /* skip */ }
      }

      // Second pass: map dependencies
      for (const file of phpFiles) {
        try {
          const classes = await analyzePhpFile(file);
          for (const cls of classes) {
            const deps = new Set<string>();

            // From imports
            for (const imp of cls.imports) {
              deps.add(imp);
            }

            // From extends/implements
            if (cls.extends) deps.add(cls.extends);
            for (const impl of cls.implements) deps.add(impl);

            // From constructor params
            const constructor = cls.methods.find((m) => m.name === '__construct');
            if (constructor) {
              for (const param of constructor.parameters) {
                if (param.type && !isPrimitive(param.type)) {
                  deps.add(param.type);
                }
              }
            }

            graph.push({
              class: cls.fqcn,
              file: relative(pluginPath, file),
              dependsOn: Array.from(deps),
              dependedOnBy: [],
            });
          }
        } catch { /* skip */ }
      }

      // Calculate reverse dependencies
      for (const node of graph) {
        for (const dep of node.dependsOn) {
          const depNode = graph.find((g) => g.class === dep || g.class.endsWith('\\' + dep));
          if (depNode) {
            depNode.dependedOnBy.push(node.class);
          }
        }
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            totalClasses: graph.length,
            graph: graph.sort((a, b) => b.dependedOnBy.length - a.dependedOnBy.length),
            mostDepended: graph
              .filter((g) => g.dependedOnBy.length > 0)
              .sort((a, b) => b.dependedOnBy.length - a.dependedOnBy.length)
              .slice(0, 10)
              .map((g) => ({ class: g.class, dependedOnBy: g.dependedOnBy.length })),
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // search_in_project — Text search within a plugin
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'search_in_project',
    'Search for text patterns, class names, function calls, or any string across all files in the targeted plugin project. Returns matching lines with file, line number, and context.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
      query: z.string().describe('Text to search for (case-insensitive)'),
      extensions: z.string().optional().describe('Comma-separated file extensions to search (default: php)'),
      maxResults: z.number().optional().describe('Maximum results (default: 50)'),
    },
    async ({ path, query, extensions, maxResults }) => {
      const pluginPath = resolve(path);
      const exts = (extensions || 'php').split(',').map((e) => e.trim());
      const max = maxResults || 50;
      const pattern = exts.map((e) => `**/*.${e}`);

      const files = await fg(pattern, {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**', '**/dist/**'],
      });

      const results: { file: string; line: number; content: string }[] = [];
      const lowerQuery = query.toLowerCase();

      for (const file of files) {
        if (results.length >= max) break;

        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const relPath = relative(pluginPath, file);

        lines.forEach((line, i) => {
          if (results.length >= max) return;
          if (line.toLowerCase().includes(lowerQuery)) {
            results.push({
              file: relPath,
              line: i + 1,
              content: line.trim().substring(0, 200),
            });
          }
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            query,
            pluginPath,
            matchCount: results.length,
            capped: results.length >= max,
            results,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // generate_migration — Field-aware migration generator
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'generate_migration',
    'Generate a database migration file with proper column definitions. Specify table name and fields with types, and get a complete migration class.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      tableName: z.string().describe('Table name without prefix (e.g., "testimonials")'),
      fields: z.string().describe('Field definitions: "name:type" pairs, comma-separated. Types: string, text, int, bigint, bool, datetime, decimal, json, enum. Example: "title:string,content:text,rating:int,status:enum,published_at:datetime"'),
      action: z.enum(['create', 'add', 'modify', 'drop']).optional().describe('Migration action (default: create)'),
    },
    async ({ rootNamespace, tableName, fields, action }) => {
      const act = action || 'create';
      const fieldList = fields.split(',').map((f) => {
        const [name, type] = f.trim().split(':');
        return { name: name.trim(), type: (type || 'string').trim() };
      });

      const typeMap: Record<string, string> = {
        string: "VARCHAR(255) NOT NULL DEFAULT ''",
        text: 'TEXT NOT NULL',
        int: 'INT NOT NULL DEFAULT 0',
        bigint: 'BIGINT NOT NULL DEFAULT 0',
        bool: 'TINYINT(1) NOT NULL DEFAULT 0',
        boolean: 'TINYINT(1) NOT NULL DEFAULT 0',
        datetime: 'DATETIME NULL DEFAULT NULL',
        timestamp: 'TIMESTAMP NULL DEFAULT NULL',
        decimal: 'DECIMAL(10,2) NOT NULL DEFAULT 0.00',
        float: 'FLOAT NOT NULL DEFAULT 0',
        json: 'JSON NULL',
        enum: "VARCHAR(50) NOT NULL DEFAULT ''",
      };

      const className = act === 'create'
        ? `Create${pascalCase(tableName)}Table`
        : `${pascalCase(act)}${pascalCase(tableName)}Table`;

      const columnDefs = fieldList
        .map((f) => `                ${f.name} ${typeMap[f.type] || typeMap.string}`)
        .join(',\n');

      const timestamp = getTimestamp();

      const code = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Database\\Migrations;

use WPZylos\\Framework\\Migrations\\Migration;

/**
 * Migration: ${act} ${tableName} table.
 */
class ${className} extends Migration
{
    /**
     * Run the migration.
     */
    public function up(): void
    {
        global $wpdb;
        $table = $wpdb->prefix . '${tableName}';
        $charset = $wpdb->get_charset_collate();

        $sql = "CREATE TABLE IF NOT EXISTS $table (
                id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
${columnDefs},
                created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
                PRIMARY KEY (id)
        ) $charset;";

        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        dbDelta($sql);
    }

    /**
     * Reverse the migration.
     */
    public function down(): void
    {
        global $wpdb;
        $table = $wpdb->prefix . '${tableName}';
        $wpdb->query("DROP TABLE IF EXISTS $table");
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            migrationName: `${timestamp}_${act}_${tableName}_table`,
            className,
            tableName,
            fields: fieldList,
            suggestedPath: `database/migrations/${timestamp}_${act}_${tableName}_table.php`,
            code,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // generate_test — PHPUnit test generation
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'generate_test',
    'Generate a PHPUnit test file for an existing class. Creates test methods for each public method in the target class.',
    {
      filePath: z.string().describe('Path to the PHP class to generate tests for'),
      rootNamespace: z.string().describe('Plugin root namespace'),
      testType: z.enum(['unit', 'feature']).optional().describe('Test type (default: unit)'),
    },
    async ({ filePath, rootNamespace, testType }) => {
      const resolvedPath = resolve(filePath);
      const type = testType || 'unit';

      try {
        const classes = await analyzePhpFile(resolvedPath);
        const files: { path: string; code: string }[] = [];

        for (const cls of classes) {
          const publicMethods = cls.methods.filter((m) =>
            m.visibility === 'public' && m.name !== '__construct'
          );

          const testMethods = publicMethods.map((m) => {
            const testName = `test_${m.name}`;
            return `    /**
     * Test ${cls.name}::${m.name}().
     */
    public function ${testName}(): void
    {
        // TODO: Implement test for ${m.name}()
        $this->markTestIncomplete('Test for ${m.name}() not implemented.');
    }`;
          }).join('\n\n');

          const testClassName = `${cls.name}Test`;
          const testDir = type === 'unit' ? 'Unit' : 'Feature';
          const testNs = `${rootNamespace}\\Tests\\${testDir}`;

          const code = `<?php

declare(strict_types=1);

namespace ${testNs};

use PHPUnit\\Framework\\TestCase;
use ${cls.fqcn};

/**
 * Tests for ${cls.name}.
 */
class ${testClassName} extends TestCase
{
    private ${cls.name} $instance;

    protected function setUp(): void
    {
        parent::setUp();
        // TODO: Initialize $this->instance
    }

${testMethods}
}
`;

          files.push({
            path: `tests/${testDir}/${testClassName}.php`,
            code,
          });
        }

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              sourceFile: resolvedPath,
              testsGenerated: files.length,
              files,
            }, null, 2),
          }],
        };
      } catch (e) {
        return {
          content: [{ type: 'text' as const, text: `Error: ${e}` }],
        };
      }
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // validate_composer_autoload — PSR-4 verification
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'validate_composer_autoload',
    'Verify PSR-4 autoload mappings in composer.json match actual file/directory structure. Detects mismatched namespaces, missing directories, and files in wrong locations.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: { severity: string; message: string; suggestion?: string }[] = [];

      try {
        const composerContent = await readFile(join(pluginPath, 'composer.json'), 'utf-8');
        const composer = JSON.parse(composerContent);
        const psr4 = composer.autoload?.['psr-4'] || {};

        for (const [ns, dir] of Object.entries(psr4)) {
          const dirPath = join(pluginPath, dir as string);

          // Check directory exists
          try {
            await stat(dirPath);
          } catch {
            findings.push({
              severity: 'error',
              message: `PSR-4 directory not found: ${dir} for namespace ${ns}`,
              suggestion: `Create directory: ${dir}`,
            });
            continue;
          }

          // Check PHP files have matching namespaces
          const phpFiles = await fg('**/*.php', {
            cwd: dirPath, onlyFiles: true, absolute: true,
          });

          for (const file of phpFiles) {
            const content = await readFile(file, 'utf-8');
            const nsMatch = content.match(/^namespace\s+([\w\\]+)\s*;/m);

            if (nsMatch) {
              const fileNs = nsMatch[1];
              const expectedNsBase = (ns as string).replace(/\\$/, '');
              if (!fileNs.startsWith(expectedNsBase)) {
                findings.push({
                  severity: 'error',
                  message: `Namespace mismatch in ${relative(pluginPath, file)}: found "${fileNs}", expected to start with "${expectedNsBase}"`,
                  suggestion: `Change namespace to ${expectedNsBase}\\...`,
                });
              }
            } else {
              // No namespace declaration
              findings.push({
                severity: 'warning',
                message: `No namespace declared in ${relative(pluginPath, file)}`,
                suggestion: 'Add namespace declaration matching PSR-4 mapping',
              });
            }
          }
        }

        if (Object.keys(psr4).length === 0) {
          findings.push({
            severity: 'error',
            message: 'No PSR-4 autoload defined in composer.json',
            suggestion: 'Add autoload.psr-4 mapping to composer.json',
          });
        }
      } catch (e) {
        findings.push({
          severity: 'error',
          message: `Cannot read composer.json: ${e}`,
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            passed: !findings.some((f) => f.severity === 'error'),
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // inspect_conventions — Detect coding patterns
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'inspect_conventions',
    'Detect coding conventions used in a plugin: naming style, docblock style, type hint usage, directory structure patterns. Use before generating code to match existing style.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);

      const phpFiles = await fg('app/**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**'],
      });

      let totalMethods = 0;
      let typedReturns = 0;
      let typedParams = 0;
      let totalParams = 0;
      let hasDocblocks = 0;
      let totalClasses = 0;
      let strictTypes = 0;
      let readonlyProps = 0;
      let totalProps = 0;
      const namingPatterns: string[] = [];

      for (const file of phpFiles) {
        try {
          const content = await readFile(file, 'utf-8');
          if (content.includes('declare(strict_types=1)')) strictTypes++;

          const classes = await analyzePhpFile(file);
          for (const cls of classes) {
            totalClasses++;
            if (cls.docblock) hasDocblocks++;

            for (const method of cls.methods) {
              totalMethods++;
              if (method.returnType) typedReturns++;
              if (method.docblock) hasDocblocks++;
              for (const param of method.parameters) {
                totalParams++;
                if (param.type) typedParams++;
              }
            }

            for (const prop of cls.properties) {
              totalProps++;
              if (prop.isReadonly) readonlyProps++;
            }
          }
        } catch { /* skip */ }
      }

      // Detect naming patterns from directories
      const dirs = await fg('app/*', { cwd: pluginPath, onlyDirectories: true });

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            filesAnalyzed: phpFiles.length,
            conventions: {
              strictTypes: {
                usage: `${strictTypes}/${phpFiles.length} files`,
                percentage: phpFiles.length ? Math.round((strictTypes / phpFiles.length) * 100) : 0,
                recommendation: strictTypes > phpFiles.length / 2 ? 'Use declare(strict_types=1) in all new files' : 'strict_types not widely used',
              },
              returnTypeHints: {
                typed: typedReturns,
                total: totalMethods,
                percentage: totalMethods ? Math.round((typedReturns / totalMethods) * 100) : 0,
              },
              parameterTypeHints: {
                typed: typedParams,
                total: totalParams,
                percentage: totalParams ? Math.round((typedParams / totalParams) * 100) : 0,
              },
              docblockCoverage: {
                withDocblock: hasDocblocks,
                total: totalClasses + totalMethods,
                percentage: (totalClasses + totalMethods) ? Math.round((hasDocblocks / (totalClasses + totalMethods)) * 100) : 0,
              },
              readonlyProperties: {
                readonly: readonlyProps,
                total: totalProps,
                percentage: totalProps ? Math.round((readonlyProps / totalProps) * 100) : 0,
              },
              directoryStructure: dirs.map((d) => basename(d)),
            },
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // validate_plugin_header — WordPress plugin header validation
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'validate_plugin_header',
    'Validate the WordPress plugin file header. Checks for required fields (Plugin Name, Version, Description, License) and recommended fields (Text Domain, Requires PHP, Requires at least).',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: { severity: string; field: string; message: string }[] = [];

      // Find the main plugin file (*.php at root)
      const rootPhpFiles = await fg('*.php', { cwd: pluginPath, onlyFiles: true, absolute: true });

      let mainFile: string | null = null;
      for (const file of rootPhpFiles) {
        const content = await readFile(file, 'utf-8');
        if (content.includes('Plugin Name:')) {
          mainFile = file;
          break;
        }
      }

      if (!mainFile) {
        return {
          content: [{ type: 'text' as const, text: 'No plugin entry file with "Plugin Name:" header found.' }],
        };
      }

      const content = await readFile(mainFile, 'utf-8');
      const headerSection = content.substring(0, 2000);

      const requiredFields = ['Plugin Name', 'Version', 'Description'];
      const recommendedFields = ['Author', 'Text Domain', 'Requires PHP', 'Requires at least', 'License'];
      const allFields: Record<string, string> = {};

      // Extract all header fields
      const headerRegex = /\*\s+([\w\s]+):\s*(.+)/g;
      let match: RegExpExecArray | null;
      while ((match = headerRegex.exec(headerSection)) !== null) {
        allFields[match[1].trim()] = match[2].trim();
      }

      for (const field of requiredFields) {
        if (!allFields[field]) {
          findings.push({ severity: 'error', field, message: `Missing required header: ${field}` });
        }
      }

      for (const field of recommendedFields) {
        if (!allFields[field]) {
          findings.push({ severity: 'warning', field, message: `Missing recommended header: ${field}` });
        }
      }

      // Check WPINC guard
      if (!content.includes("defined('WPINC')") && !content.includes("defined( 'WPINC' )") && !content.includes('defined("WPINC")')) {
        findings.push({ severity: 'error', field: 'security', message: 'Missing WPINC direct access guard' });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginFile: relative(pluginPath, mainFile),
            detectedFields: allFields,
            passed: !findings.some((f) => f.severity === 'error'),
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // inspect_providers — ServiceProvider inventory
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'inspect_providers',
    'List all ServiceProviders in a plugin with their register() and boot() methods, bindings, and hook registrations. Shows which providers are registered in config/services.php.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const providers: { className: string; file: string; registerMethods: string[]; bootMethods: string[]; bindings: string[] }[] = [];

      const providerFiles = await fg('**/*Provider.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**'],
      });

      for (const file of providerFiles) {
        try {
          const classes = await analyzePhpFile(file);
          for (const cls of classes) {
            const registerMethod = cls.methods.find((m) => m.name === 'register');
            const bootMethod = cls.methods.find((m) => m.name === 'boot');

            // Extract bindings from file content
            const content = await readFile(file, 'utf-8');
            const bindMatches = content.match(/->bind\(['"](\w+)['"]/g) || [];
            const singletonMatches = content.match(/->singleton\(['"](\w+)['"]/g) || [];
            const bindings = [...bindMatches, ...singletonMatches].map((b) =>
              b.replace(/->(?:bind|singleton)\(['"]/, '').replace(/['"]/, '')
            );

            providers.push({
              className: cls.fqcn,
              file: relative(pluginPath, file),
              registerMethods: registerMethod ? ['register()'] : [],
              bootMethods: bootMethod ? ['boot()'] : [],
              bindings,
            });
          }
        } catch { /* skip */ }
      }

      // Check which are registered in config/services.php
      let registeredProviders: string[] = [];
      try {
        const servicesContent = await readFile(join(pluginPath, 'config', 'services.php'), 'utf-8');
        const matches = servicesContent.match(/[\w\\]+Provider::class/g) || [];
        registeredProviders = matches;
      } catch { /* file doesn't exist */ }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            totalProviders: providers.length,
            registeredInConfig: registeredProviders,
            unregistered: providers
              .filter((p) => !registeredProviders.some((r) => p.className.includes(r.replace('::class', ''))))
              .map((p) => p.className),
            providers,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // list_all_methods — Flat method reference
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'list_all_methods',
    'List every public method across all WPZylos framework packages in a flat, searchable format. Returns class, method, parameters, and return type. Use as a quick API reference.',
    {
      package: z.string().optional().describe('Filter by package short name (e.g., "routing"). Omit for all packages.'),
      filter: z.string().optional().describe('Filter methods by name substring'),
    },
    async ({ package: pkgName, filter }) => {
      const packages = await discoverPackages(frameworkRoot);
      const methods: { package: string; class: string; method: string; signature: string; returnType: string | null }[] = [];

      const targetPackages = pkgName
        ? packages.filter((p) => p.shortName === pkgName)
        : packages;

      for (const pkg of targetPackages) {
        for (const cls of pkg.classes) {
          for (const m of cls.methods) {
            if (m.visibility !== 'public') continue;
            if (filter && !m.name.toLowerCase().includes(filter.toLowerCase())) continue;

            const params = m.parameters
              .map((p) => `${p.type ? p.type + ' ' : ''}$${p.name}${p.defaultValue ? ' = ' + p.defaultValue : ''}`)
              .join(', ');

            methods.push({
              package: pkg.shortName,
              class: cls.name,
              method: m.name,
              signature: `${m.name}(${params})${m.returnType ? ': ' + m.returnType : ''}`,
              returnType: m.returnType,
            });
          }
        }
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            totalMethods: methods.length,
            filter: filter || null,
            package: pkgName || 'all',
            methods,
          }, null, 2),
        }],
      };
    }
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════════════

function isPrimitive(type: string): boolean {
  const primitives = ['string', 'int', 'float', 'bool', 'array', 'mixed', 'void', 'null', 'callable', 'object', 'self', 'static', 'never', 'iterable'];
  return primitives.includes(type.replace('?', ''));
}

function pascalCase(str: string): string {
  return str.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

function getTimestamp(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  const h = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  const s = String(now.getSeconds()).padStart(2, '0');
  return `${y}_${m}_${d}_${h}${mi}${s}`;
}
