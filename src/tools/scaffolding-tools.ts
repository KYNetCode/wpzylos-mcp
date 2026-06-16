/**
 * WPZylos MCP — Scaffolding Tools.
 *
 * High-level scaffolding tools that generate multi-file modules:
 * - CRUD module (model + migration + controller + provider + routes)
 * - Custom Post Type module (CPT + taxonomy + metabox + columns)
 * - REST API module (controller + middleware + routes)
 * - Full plugin scaffold plan
 * - Refactoring suggestions
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFile } from 'fs/promises';
import { join, resolve } from 'path';
import fg from 'fast-glob';
import { discoverPackages } from '../engine/package-registry.js';
import { discoverAllStubs, getStub, compileStub } from '../engine/stub-registry.js';
import { analyzePhpFile } from '../engine/file-analyzer.js';

/**
 * Register all scaffolding tools.
 */
export function registerScaffoldingTools(server: McpServer, frameworkRoot: string): void {

  // ---------------------------------------------------------------------------
  // Tool: scaffold_crud_module
  // ---------------------------------------------------------------------------
  server.tool(
    'scaffold_crud_module',
    'Generate a complete CRUD module: Model, Migration, Controller, ServiceProvider, and route registration. Returns all files needed for a database-backed resource.',
    {
      rootNamespace: z.string().describe('Plugin root namespace (e.g., "MyPlugin")'),
      resourceName: z.string().describe('Resource name in singular PascalCase (e.g., "Testimonial", "BookReview")'),
      tableName: z.string().describe('Database table name without prefix (e.g., "testimonials")'),
      fields: z.string().describe('Comma-separated field names (e.g., "title,content,author,rating,status")'),
    },
    async ({ rootNamespace, resourceName, tableName, fields }) => {
      const fieldList = fields.split(',').map((f) => f.trim());
      const lowerResource = resourceName.charAt(0).toLowerCase() + resourceName.slice(1);
      const pluralResource = resourceName + 's';

      const files: { path: string; description: string; code: string }[] = [];

      // 1. Model
      const modelStub = await getStub(frameworkRoot, 'model');
      if (modelStub) {
        const modelCode = compileStub(modelStub.content, {
          NAMESPACE: `${rootNamespace}\\Models`,
          CLASS_NAME: resourceName,
          namespace: `${rootNamespace}\\Models`,
          class: resourceName,
        });
        // Enhance with fillable fields
        const enhanced = modelCode.replace(
          /protected\s+\$fillable\s*=\s*\[\s*\]/,
          `protected $fillable = [\n        '${fieldList.join("',\n        '")}',\n    ]`
        ).replace(
          /protected\s+\$table\s*=\s*''/,
          `protected $table = '${tableName}'`
        );
        files.push({
          path: `app/Models/${resourceName}.php`,
          description: `${resourceName} model with fillable fields and table binding`,
          code: enhanced.includes('$fillable') ? enhanced : modelCode,
        });
      }

      // 2. Migration
      const migrationStub = await getStub(frameworkRoot, 'migration');
      const migrationName = `create_${tableName}_table`;
      if (migrationStub) {
        const migrationCode = compileStub(migrationStub.content, {
          NAMESPACE: `${rootNamespace}\\Database\\Migrations`,
          CLASS_NAME: `Create${pluralResource}Table`,
          namespace: `${rootNamespace}\\Database\\Migrations`,
          class: `Create${pluralResource}Table`,
        });
        files.push({
          path: `database/migrations/${getTimestamp()}_${migrationName}.php`,
          description: `Database migration creating ${tableName} table`,
          code: migrationCode,
        });
      }

      // 3. Controller
      const controllerStub = await getStub(frameworkRoot, 'rest');
      if (controllerStub) {
        const controllerCode = compileStub(controllerStub.content, {
          NAMESPACE: `${rootNamespace}\\Http\\Controllers`,
          CLASS_NAME: `${resourceName}Controller`,
          namespace: `${rootNamespace}\\Http\\Controllers`,
          class: `${resourceName}Controller`,
        });
        files.push({
          path: `app/Http/Controllers/${resourceName}Controller.php`,
          description: `REST controller for ${resourceName} CRUD operations`,
          code: controllerCode,
        });
      }

      // 4. Service Provider
      const providerStub = await getStub(frameworkRoot, 'provider');
      if (providerStub) {
        const providerCode = compileStub(providerStub.content, {
          NAMESPACE: `${rootNamespace}\\Providers`,
          CLASS_NAME: `${resourceName}ServiceProvider`,
          namespace: `${rootNamespace}\\Providers`,
          class: `${resourceName}ServiceProvider`,
        });
        files.push({
          path: `app/Providers/${resourceName}ServiceProvider.php`,
          description: `Service provider for ${resourceName} module registration`,
          code: providerCode,
        });
      }

      // 5. Route registration guidance
      const routeGuide = `<?php
// Add to routes/api.php or routes/admin.php
// Register ${resourceName} API routes

use ${rootNamespace}\\Http\\Controllers\\${resourceName}Controller;

/** @var \\WPZylos\\Framework\\Routing\\RestRouter $router */
$router->group('${tableName}', function ($router) {
    $router->get('/', [${resourceName}Controller::class, 'index']);
    $router->get('/{id}', [${resourceName}Controller::class, 'show']);
    $router->post('/', [${resourceName}Controller::class, 'store']);
    $router->put('/{id}', [${resourceName}Controller::class, 'update']);
    $router->delete('/{id}', [${resourceName}Controller::class, 'destroy']);
});
`;
      files.push({
        path: `routes/${tableName}.php`,
        description: `Route definitions for ${resourceName} API`,
        code: routeGuide,
      });

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            module: resourceName,
            tableName,
            fields: fieldList,
            filesGenerated: files.length,
            registrationReminder: `Add ${rootNamespace}\\Providers\\${resourceName}ServiceProvider::class to config/services.php or bootstrap/app.php`,
            files: files.map((f) => ({
              path: f.path,
              description: f.description,
              code: f.code,
            })),
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: scaffold_cpt_module
  // ---------------------------------------------------------------------------
  server.tool(
    'scaffold_cpt_module',
    'Generate a complete Custom Post Type module: CPT registration class, Taxonomy (optional), MetaBox (optional), Admin Columns (optional), and ServiceProvider.',
    {
      rootNamespace: z.string().describe('Plugin root namespace (e.g., "MyPlugin")'),
      postTypeName: z.string().describe('Post type name in PascalCase (e.g., "Portfolio", "Testimonial")'),
      slug: z.string().describe('Post type slug (e.g., "portfolio", "testimonial")'),
      withTaxonomy: z.boolean().optional().describe('Include a taxonomy (default: false)'),
      taxonomyName: z.string().optional().describe('Taxonomy PascalCase name (e.g., "PortfolioCategory")'),
      taxonomySlug: z.string().optional().describe('Taxonomy slug (e.g., "portfolio-category")'),
      withMetaBox: z.boolean().optional().describe('Include a meta box (default: false)'),
      withColumns: z.boolean().optional().describe('Include admin columns (default: false)'),
    },
    async ({ rootNamespace, postTypeName, slug, withTaxonomy, taxonomyName, taxonomySlug, withMetaBox, withColumns }) => {
      const files: { path: string; description: string; code: string }[] = [];

      // 1. CPT class
      const cptStub = await getStub(frameworkRoot, 'posttype');
      if (cptStub) {
        const cptCode = compileStub(cptStub.content, {
          NAMESPACE: `${rootNamespace}\\PostTypes`,
          CLASS_NAME: postTypeName,
          namespace: `${rootNamespace}\\PostTypes`,
          class: postTypeName,
        });
        files.push({
          path: `app/PostTypes/${postTypeName}.php`,
          description: `Custom Post Type: ${postTypeName} (slug: ${slug})`,
          code: cptCode,
        });
      }

      // 2. Taxonomy (optional)
      if (withTaxonomy && taxonomyName) {
        const taxStub = await getStub(frameworkRoot, 'taxonomy');
        if (taxStub) {
          const taxCode = compileStub(taxStub.content, {
            NAMESPACE: `${rootNamespace}\\Taxonomies`,
            CLASS_NAME: taxonomyName,
            namespace: `${rootNamespace}\\Taxonomies`,
            class: taxonomyName,
          });
          files.push({
            path: `app/Taxonomies/${taxonomyName}.php`,
            description: `Taxonomy: ${taxonomyName} (slug: ${taxonomySlug || taxonomyName.toLowerCase()})`,
            code: taxCode,
          });
        }
      }

      // 3. MetaBox (optional)
      if (withMetaBox) {
        const mbStub = await getStub(frameworkRoot, 'metabox');
        if (mbStub) {
          const mbCode = compileStub(mbStub.content, {
            NAMESPACE: `${rootNamespace}\\Admin\\MetaBoxes`,
            CLASS_NAME: `${postTypeName}MetaBox`,
            namespace: `${rootNamespace}\\Admin\\MetaBoxes`,
            class: `${postTypeName}MetaBox`,
          });
          files.push({
            path: `app/Admin/MetaBoxes/${postTypeName}MetaBox.php`,
            description: `Meta box for ${postTypeName} custom fields`,
            code: mbCode,
          });
        }
      }

      // 4. Admin Columns (optional)
      if (withColumns) {
        const colStub = await getStub(frameworkRoot, 'columns');
        if (colStub) {
          const colCode = compileStub(colStub.content, {
            NAMESPACE: `${rootNamespace}\\Admin\\Columns`,
            CLASS_NAME: `${postTypeName}Columns`,
            namespace: `${rootNamespace}\\Admin\\Columns`,
            class: `${postTypeName}Columns`,
          });
          files.push({
            path: `app/Admin/Columns/${postTypeName}Columns.php`,
            description: `Admin list columns for ${postTypeName}`,
            code: colCode,
          });
        }
      }

      // 5. ServiceProvider
      const providerStub = await getStub(frameworkRoot, 'provider');
      if (providerStub) {
        const providerCode = compileStub(providerStub.content, {
          NAMESPACE: `${rootNamespace}\\Providers`,
          CLASS_NAME: `${postTypeName}ServiceProvider`,
          namespace: `${rootNamespace}\\Providers`,
          class: `${postTypeName}ServiceProvider`,
        });
        files.push({
          path: `app/Providers/${postTypeName}ServiceProvider.php`,
          description: `Service provider registering ${postTypeName} CPT, taxonomy, metabox`,
          code: providerCode,
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            module: postTypeName,
            slug,
            components: {
              cpt: true,
              taxonomy: withTaxonomy || false,
              metaBox: withMetaBox || false,
              columns: withColumns || false,
            },
            filesGenerated: files.length,
            registrationReminder: `Add ${rootNamespace}\\Providers\\${postTypeName}ServiceProvider::class to config/services.php`,
            files,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: scaffold_rest_module
  // ---------------------------------------------------------------------------
  server.tool(
    'scaffold_rest_module',
    'Generate a REST API module: Controller, Middleware, FormRequest, route file, and provider. Includes authentication and validation scaffolding.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      resourceName: z.string().describe('Resource name in PascalCase (e.g., "Product")'),
      endpoints: z.string().describe('Comma-separated endpoints (e.g., "index,show,store,update,delete")'),
      withAuth: z.boolean().optional().describe('Include auth middleware (default: true)'),
    },
    async ({ rootNamespace, resourceName, endpoints, withAuth }) => {
      const files: { path: string; description: string; code: string }[] = [];
      const endpointList = endpoints.split(',').map((e) => e.trim());

      // 1. Controller
      const controllerStub = await getStub(frameworkRoot, 'rest');
      if (controllerStub) {
        let controllerCode = compileStub(controllerStub.content, {
          NAMESPACE: `${rootNamespace}\\Http\\Controllers\\Api`,
          CLASS_NAME: `${resourceName}Controller`,
          namespace: `${rootNamespace}\\Http\\Controllers\\Api`,
          class: `${resourceName}Controller`,
        });

        // Add method stubs for each endpoint
        const methodStubs = endpointList.map((ep) => {
          const methodMap: Record<string, string> = {
            index: `    /**\n     * List all ${resourceName.toLowerCase()}s.\n     */\n    public function index(Request $request): Response\n    {\n        // TODO: Implement listing with pagination\n        return Response::json([]);\n    }`,
            show: `    /**\n     * Show a single ${resourceName.toLowerCase()}.\n     */\n    public function show(Request $request, int $id): Response\n    {\n        // TODO: Implement show by ID\n        return Response::json([]);\n    }`,
            store: `    /**\n     * Create a new ${resourceName.toLowerCase()}.\n     */\n    public function store(Request $request): Response\n    {\n        // TODO: Validate and create\n        return Response::json([], 201);\n    }`,
            update: `    /**\n     * Update an existing ${resourceName.toLowerCase()}.\n     */\n    public function update(Request $request, int $id): Response\n    {\n        // TODO: Validate and update\n        return Response::json([]);\n    }`,
            delete: `    /**\n     * Delete a ${resourceName.toLowerCase()}.\n     */\n    public function destroy(Request $request, int $id): Response\n    {\n        // TODO: Delete by ID\n        return Response::json(null, 204);\n    }`,
          };
          return methodMap[ep] || '';
        }).filter(Boolean).join('\n\n');

        files.push({
          path: `app/Http/Controllers/Api/${resourceName}Controller.php`,
          description: `REST API controller with ${endpointList.join(', ')} endpoints`,
          code: controllerCode,
        });
      }

      // 2. Auth Middleware (if requested)
      if (withAuth !== false) {
        const mwStub = await getStub(frameworkRoot, 'middleware');
        if (mwStub) {
          const mwCode = compileStub(mwStub.content, {
            NAMESPACE: `${rootNamespace}\\Http\\Middleware`,
            CLASS_NAME: `Api${resourceName}Auth`,
            namespace: `${rootNamespace}\\Http\\Middleware`,
            class: `Api${resourceName}Auth`,
          });
          files.push({
            path: `app/Http/Middleware/Api${resourceName}Auth.php`,
            description: `Authentication middleware for ${resourceName} API`,
            code: mwCode,
          });
        }
      }

      // 3. Route file
      const routeCode = `<?php
/**
 * ${resourceName} API Routes
 *
 * @package ${rootNamespace}
 */

use ${rootNamespace}\\Http\\Controllers\\Api\\${resourceName}Controller;
${withAuth !== false ? `use ${rootNamespace}\\Http\\Middleware\\Api${resourceName}Auth;` : ''}

/** @var \\WPZylos\\Framework\\Routing\\RestRouter $router */
$router->group('${resourceName.toLowerCase()}s', function ($router) {
${endpointList.map((ep) => {
  const routes: Record<string, string> = {
    index: `    $router->get('/', [${resourceName}Controller::class, 'index']);`,
    show: `    $router->get('/{id}', [${resourceName}Controller::class, 'show']);`,
    store: `    $router->post('/', [${resourceName}Controller::class, 'store']);`,
    update: `    $router->put('/{id}', [${resourceName}Controller::class, 'update']);`,
    delete: `    $router->delete('/{id}', [${resourceName}Controller::class, 'destroy']);`,
  };
  return routes[ep] || '';
}).filter(Boolean).join('\n')}
}${withAuth !== false ? `)->middleware(Api${resourceName}Auth::class` : ''});
`;
      files.push({
        path: `routes/api-${resourceName.toLowerCase()}.php`,
        description: `Route definitions for ${resourceName} REST API`,
        code: routeCode,
      });

      // 4. Provider
      const provStub = await getStub(frameworkRoot, 'provider');
      if (provStub) {
        const provCode = compileStub(provStub.content, {
          NAMESPACE: `${rootNamespace}\\Providers`,
          CLASS_NAME: `${resourceName}ApiServiceProvider`,
          namespace: `${rootNamespace}\\Providers`,
          class: `${resourceName}ApiServiceProvider`,
        });
        files.push({
          path: `app/Providers/${resourceName}ApiServiceProvider.php`,
          description: `Service provider for ${resourceName} API module`,
          code: provCode,
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            module: `${resourceName} REST API`,
            endpoints: endpointList,
            withAuth: withAuth !== false,
            filesGenerated: files.length,
            registrationReminder: `Add ${rootNamespace}\\Providers\\${resourceName}ApiServiceProvider::class to config/services.php`,
            files,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: scaffold_settings_page
  // ---------------------------------------------------------------------------
  server.tool(
    'scaffold_settings_page',
    'Generate a complete admin settings page module: Settings class, Menu registration, ServiceProvider, and view template.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      pageName: z.string().describe('Settings page name in PascalCase (e.g., "GeneralSettings")'),
      menuTitle: z.string().describe('Menu title (e.g., "My Plugin Settings")'),
      sections: z.string().describe('Comma-separated section names (e.g., "general,appearance,advanced")'),
    },
    async ({ rootNamespace, pageName, menuTitle, sections }) => {
      const files: { path: string; description: string; code: string }[] = [];
      const sectionList = sections.split(',').map((s) => s.trim());

      // 1. Settings class
      const settingsStub = await getStub(frameworkRoot, 'settings');
      if (settingsStub) {
        const settingsCode = compileStub(settingsStub.content, {
          NAMESPACE: `${rootNamespace}\\Admin`,
          CLASS_NAME: pageName,
          namespace: `${rootNamespace}\\Admin`,
          class: pageName,
        });
        files.push({
          path: `app/Admin/${pageName}.php`,
          description: `Settings page with sections: ${sectionList.join(', ')}`,
          code: settingsCode,
        });
      }

      // 2. Menu class
      const menuStub = await getStub(frameworkRoot, 'menu');
      if (menuStub) {
        const menuCode = compileStub(menuStub.content, {
          NAMESPACE: `${rootNamespace}\\Admin`,
          CLASS_NAME: `${pageName}Menu`,
          namespace: `${rootNamespace}\\Admin`,
          class: `${pageName}Menu`,
        });
        files.push({
          path: `app/Admin/${pageName}Menu.php`,
          description: `Admin menu registration for ${menuTitle}`,
          code: menuCode,
        });
      }

      // 3. View template
      const viewCode = `<?php
/**
 * Settings page view for ${pageName}.
 *
 * @var array $sections Section data
 * @var string $pageTitle Page title
 * @package ${rootNamespace}
 */
?>
<div class="wrap">
    <h1><?php echo esc_html($pageTitle ?? '${menuTitle}'); ?></h1>

    <form method="post" action="options.php">
        <?php settings_fields('${pageName.toLowerCase()}_options'); ?>

        <?php foreach ($sections ?? [] as $section): ?>
            <div class="settings-section">
                <?php do_settings_sections($section); ?>
            </div>
        <?php endforeach; ?>

        <?php submit_button(); ?>
    </form>
</div>
`;
      files.push({
        path: `resources/views/admin/settings.php`,
        description: `View template for ${pageName}`,
        code: viewCode,
      });

      // 4. Provider
      const provStub = await getStub(frameworkRoot, 'provider');
      if (provStub) {
        const provCode = compileStub(provStub.content, {
          NAMESPACE: `${rootNamespace}\\Providers`,
          CLASS_NAME: `${pageName}ServiceProvider`,
          namespace: `${rootNamespace}\\Providers`,
          class: `${pageName}ServiceProvider`,
        });
        files.push({
          path: `app/Providers/${pageName}ServiceProvider.php`,
          description: `Service provider registering the settings page and menu`,
          code: provCode,
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            module: pageName,
            menuTitle,
            sections: sectionList,
            filesGenerated: files.length,
            registrationReminder: `Add ${rootNamespace}\\Providers\\${pageName}ServiceProvider::class to config/services.php`,
            files,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: suggest_refactoring
  // ---------------------------------------------------------------------------
  server.tool(
    'suggest_refactoring',
    'Analyze a PHP file and suggest refactoring opportunities: extract methods, reduce complexity, improve framework usage, split large classes.',
    {
      filePath: z.string().describe('Absolute path to the PHP file to analyze'),
    },
    async ({ filePath }) => {
      const resolvedPath = resolve(filePath);
      const suggestions: { type: string; message: string; suggestion: string }[] = [];

      try {
        const content = await readFile(resolvedPath, 'utf-8');
        const lines = content.split('\n');
        const classes = await analyzePhpFile(resolvedPath);

        for (const cls of classes) {
          // Large class (>15 methods)
          if (cls.methods.length > 15) {
            suggestions.push({
              type: 'god-class',
              message: `Class ${cls.name} has ${cls.methods.length} methods — consider splitting`,
              suggestion: 'Extract related methods into service classes or traits',
            });
          }

          // Large file (>300 lines)
          if (cls.lineCount > 300) {
            suggestions.push({
              type: 'large-file',
              message: `File has ${cls.lineCount} lines — consider extracting components`,
              suggestion: 'Split into smaller, focused classes with single responsibility',
            });
          }

          // Methods with too many parameters
          for (const method of cls.methods) {
            if (method.parameters.length > 5) {
              suggestions.push({
                type: 'too-many-params',
                message: `${cls.name}::${method.name}() has ${method.parameters.length} parameters`,
                suggestion: 'Introduce a DTO/value object to group related parameters',
              });
            }
          }

          // Missing type hints
          const untypedMethods = cls.methods.filter((m) => !m.returnType);
          if (untypedMethods.length > cls.methods.length * 0.5) {
            suggestions.push({
              type: 'missing-types',
              message: `${untypedMethods.length}/${cls.methods.length} methods lack return types in ${cls.name}`,
              suggestion: 'Add return type declarations for better IDE support and safety',
            });
          }
        }

        // Check for raw WordPress patterns in non-entry files
        const rawPatterns = [
          { pattern: /\badd_action\b/, replace: '$hooks->wpAction()' },
          { pattern: /\badd_filter\b/, replace: '$hooks->wpFilter()' },
          { pattern: /\bregister_post_type\b/, replace: 'PostType class' },
          { pattern: /\bwp_send_json\b/, replace: 'Response::json()' },
        ];

        for (const rp of rawPatterns) {
          if (rp.pattern.test(content)) {
            suggestions.push({
              type: 'framework-abstraction',
              message: `Uses raw ${rp.pattern.source} — framework provides ${rp.replace}`,
              suggestion: `Replace with ${rp.replace} for consistency and isolation`,
            });
          }
        }
      } catch (e) {
        return {
          content: [{ type: 'text' as const, text: `Error analyzing file: ${e}` }],
        };
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            filePath: resolvedPath,
            totalSuggestions: suggestions.length,
            suggestions,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: explain_boot_sequence
  // ---------------------------------------------------------------------------
  server.tool(
    'explain_boot_sequence',
    'Explain the WPZylos framework boot sequence and how a plugin initializes. Returns the 8-phase boot flow with code examples.',
    {},
    async () => {
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            bootSequence: [
              {
                phase: 1,
                name: 'WordPress loads entry file',
                description: 'WordPress includes my-plugin.php which creates PluginContext via static factory',
                code: "$context = PluginContext::create(['file' => __FILE__, 'slug' => 'my-plugin', 'prefix' => 'mp_', 'textDomain' => 'my-plugin', 'version' => '1.0.0', 'namespace' => 'MyPlugin']);",
              },
              {
                phase: 2,
                name: 'Activation hooks (static methods)',
                description: 'Lightweight closures calling static Activator/Deactivator methods',
                code: "register_activation_hook(__FILE__, static function () use ($context) { Activator::activate($context); });",
              },
              {
                phase: 3,
                name: 'Bootstrap on plugins_loaded (callable)',
                description: 'bootstrap/app.php returns a callable that receives $context and creates Application',
                code: "add_action('plugins_loaded', static function () use ($context) { $bootstrap = require __DIR__ . '/bootstrap/app.php'; if (is_callable($bootstrap)) { $bootstrap($context); } });",
              },
              {
                phase: 4,
                name: 'Foundation providers (no dependencies)',
                description: 'ConfigServiceProvider, LoggerServiceProvider, I18nServiceProvider, HookServiceProvider, EventServiceProvider',
                code: '$app->register(new ConfigServiceProvider()); // + Logger, I18n, Hook, Event',
              },
              {
                phase: 5,
                name: 'Security + HTTP + Validation + Views',
                description: 'SecurityServiceProvider, HttpServiceProvider, ValidationServiceProvider, ViewsServiceProvider',
                code: '$app->register(new SecurityServiceProvider()); // + Http, Validation, Views',
              },
              {
                phase: 6,
                name: 'Database + Model + Migrations',
                description: 'DatabaseServiceProvider, ModelServiceProvider, MigrationsServiceProvider',
                code: '$app->register(new DatabaseServiceProvider()); // + Model, Migrations',
              },
              {
                phase: 7,
                name: 'Routing + Queue + Mail + Notification + Scheduler + Assets',
                description: 'RoutingServiceProvider, QueueServiceProvider, MailServiceProvider, NotificationServiceProvider, SchedulerServiceProvider, AssetsServiceProvider',
                code: '$app->register(new RoutingServiceProvider()); // + Queue, Mail, Notification, Scheduler, Assets',
              },
              {
                phase: 8,
                name: 'CLI (conditional) + User providers + Boot',
                description: 'WpCliServiceProvider (only when WP_CLI), then user providers from config, then $app->boot()',
                code: "if (defined('WP_CLI') && WP_CLI) { $app->register(new WpCliServiceProvider()); } $app->boot();",
              },
            ],
            criticalRules: [
              'Use PluginContext::create([...]) factory — NEVER new PluginContext()',
              'Lifecycle methods are STATIC: Activator::activate($context)',
              'bootstrap/app.php returns a CALLABLE, not inline code',
              'All service binding happens through ServiceProviders: register() for bindings, boot() for setup',
              'The Container is private to each plugin — no global state',
              'Context-based prefixing prevents hook/option collisions',
              'Provider order matters — dependencies before dependents',
            ],
          }, null, 2),
        }],
      };
    }
  );
}

function getTimestamp(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  const hours = String(now.getHours()).padStart(2, '0');
  const minutes = String(now.getMinutes()).padStart(2, '0');
  const seconds = String(now.getSeconds()).padStart(2, '0');
  return `${year}_${month}_${day}_${hours}${minutes}${seconds}`;
}
