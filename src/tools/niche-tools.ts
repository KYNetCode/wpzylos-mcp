/**
 * WPZylos MCP — Niche WordPress Tools.
 * WP-CLI commands, Customizer, Transient caching, Shortcode UI,
 * Test suites, Dashboard widgets.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

function pascal(str: string): string {
  return str.split(/[-_]/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

export function registerNicheTools(server: McpServer, _frameworkRoot: string): void {

  // ── scaffold_wp_cli_command ──
  server.tool(
    'scaffold_wp_cli_command',
    'Generate a WP-CLI command class with arguments, synopsis, progress bar support, and ServiceProvider registration.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      commandName: z.string().describe('Command name (e.g., "sync-products")'),
      parentCommand: z.string().optional().describe('Parent command namespace (default: plugin text domain)'),
      textDomain: z.string().describe('Plugin text domain'),
      description: z.string().describe('Command description'),
      args: z.string().optional().describe('Arguments as "name:type:description" (e.g., "batch_size:int:Items per batch,dry_run:flag:Simulate only")'),
    },
    async ({ rootNamespace, commandName, parentCommand, textDomain, description, args }) => {
      const cls = pascal(commandName);
      const parent = parentCommand || textDomain;
      const argList = args ? args.split(',').map(a => {
        const [name, type, desc] = a.trim().split(':');
        return { name: name.trim(), type: (type || 'string').trim(), desc: (desc || name).trim() };
      }) : [];

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\CLI;

use WP_CLI;
use WP_CLI\\Utils;

/**
 * ${description}
 */
class ${cls}Command
{
    /**
     * ${description}
     *
     * ## OPTIONS
     *
${argList.map(a => a.type === 'flag'
  ? ` * [--${a.name}]\n * : ${a.desc}`
  : ` * [--${a.name}=<${a.name}>]\n * : ${a.desc}`
).join('\n *\n')}
     *
     * ## EXAMPLES
     *
     *     wp ${parent} ${commandName}
     *
     * @param array $args       Positional arguments.
     * @param array $assocArgs  Named arguments.
     */
    public function __invoke(array $args, array $assocArgs): void
    {
${argList.map(a => {
  if (a.type === 'flag') return `        $${a.name} = Utils\\get_flag_value($assocArgs, '${a.name}', false);`;
  if (a.type === 'int') return `        $${a.name} = (int) ($assocArgs['${a.name}'] ?? 10);`;
  return `        $${a.name} = $assocArgs['${a.name}'] ?? '';`;
}).join('\n')}

        WP_CLI::log(sprintf('Starting %s...', '${commandName}'));

        // Example: progress bar
        $items = []; // TODO: Replace with actual data
        $progress = Utils\\make_progress_bar('Processing', count($items));

        foreach ($items as $item) {
            // TODO: Process each item
            $progress->tick();
        }

        $progress->finish();
        WP_CLI::success('${description} completed.');
    }
}`;

      const provider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;

class ${cls}CLIServiceProvider extends ServiceProvider
{
    public function register(): void {}

    public function boot(): void
    {
        if (defined('WP_CLI') && WP_CLI) {
            \\WP_CLI::add_command('${parent} ${commandName}', \\${rootNamespace}\\CLI\\${cls}Command::class);
        }
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        command: `wp ${parent} ${commandName}`, files: [
          { path: `app/CLI/${cls}Command.php`, code },
          { path: `app/Providers/${cls}CLIServiceProvider.php`, code: provider },
        ],
      }, null, 2) }] };
    }
  );

  // ── scaffold_customizer ──
  server.tool(
    'scaffold_customizer',
    'Generate WordPress Customizer panel, section, and controls with sanitization, live preview JS, and ServiceProvider.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      panelName: z.string().describe('Panel name in PascalCase (e.g., "ThemeOptions")'),
      panelId: z.string().describe('Panel ID (e.g., "theme_options")'),
      textDomain: z.string().describe('Plugin text domain'),
      controls: z.string().describe('Controls as "id:type:label:default" (e.g., "primary_color:color:Primary Color:#3b82f6,site_logo_width:number:Logo Width:200,show_search:checkbox:Show Search:true")'),
    },
    async ({ rootNamespace, panelName, panelId, textDomain, controls }) => {
      const prefix = textDomain.replace(/-/g, '_');
      const ctrlList = controls.split(',').map(c => {
        const [id, type, label, def] = c.trim().split(':');
        return { id: id.trim(), type: (type || 'text').trim(), label: (label || id).trim(), default: (def || '').trim() };
      });

      const sanitizeMap: Record<string, string> = {
        color: 'sanitize_hex_color', text: 'sanitize_text_field', textarea: 'sanitize_textarea_field',
        number: 'absint', checkbox: "[$this, 'sanitizeCheckbox']", url: 'esc_url_raw',
        email: 'sanitize_email', select: 'sanitize_text_field', radio: 'sanitize_text_field',
      };

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Customizer;

use WP_Customize_Manager;
use WP_Customize_Color_Control;

class ${panelName}Customizer
{
    public function register(): void
    {
        add_action('customize_register', [$this, 'registerControls']);
        add_action('customize_preview_init', [$this, 'livePreview']);
    }

    public function registerControls(WP_Customize_Manager $wp_customize): void
    {
        // Panel
        $wp_customize->add_panel('${panelId}', [
            'title'    => __('${panelName}', '${textDomain}'),
            'priority' => 30,
        ]);

        // Section
        $wp_customize->add_section('${panelId}_section', [
            'title' => __('${panelName} Settings', '${textDomain}'),
            'panel' => '${panelId}',
        ]);

        // Controls
${ctrlList.map(c => {
  const settingBlock = `        $wp_customize->add_setting('${prefix}_${c.id}', [
            'default'           => '${c.default}',
            'sanitize_callback' => ${sanitizeMap[c.type] || "'sanitize_text_field'"},
            'transport'         => 'postMessage',
        ]);`;
  if (c.type === 'color') return `${settingBlock}
        $wp_customize->add_control(new WP_Customize_Color_Control($wp_customize, '${prefix}_${c.id}', [
            'label'   => __('${c.label}', '${textDomain}'),
            'section' => '${panelId}_section',
        ]));`;
  return `${settingBlock}
        $wp_customize->add_control('${prefix}_${c.id}', [
            'label'   => __('${c.label}', '${textDomain}'),
            'section' => '${panelId}_section',
            'type'    => '${c.type}',
        ]);`;
}).join('\n\n')}
    }

    public function livePreview(): void
    {
        wp_enqueue_script(
            '${textDomain}-customizer-preview',
            plugin_dir_url(dirname(__DIR__)) . 'resources/js/customizer-preview.js',
            ['customize-preview', 'jquery'],
            '1.0.0',
            true
        );
    }

    public function sanitizeCheckbox($value): bool
    {
        return (bool) $value;
    }
}`;

      const previewJs = `// Customizer Live Preview
(function($) {
    'use strict';
    wp.customize.bind('preview-ready', function() {
${ctrlList.map(c => `        wp.customize('${prefix}_${c.id}', function(value) {
            value.bind(function(to) {
                // TODO: Apply live preview for ${c.id}
                console.log('${c.id} changed to:', to);
            });
        });`).join('\n')}
    });
})(jQuery);`;

      const custProvider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use ${rootNamespace}\\Customizer\\${panelName}Customizer;

class ${panelName}CustomizerServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(${panelName}Customizer::class);
    }

    public function boot(ApplicationInterface $app): void
    {
        $app->make(${panelName}Customizer::class)->register();
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        panel: panelName, controls: ctrlList, files: [
          { path: `app/Customizer/${panelName}Customizer.php`, code },
          { path: `resources/js/customizer-preview.js`, code: previewJs },
          { path: `app/Providers/${panelName}CustomizerServiceProvider.php`, code: custProvider, description: 'ServiceProvider — register in bootstrap/app.php' },
        ],
        usage: ctrlList.map(c => `get_theme_mod('${prefix}_${c.id}', '${c.default}')`),
        integration: `// Add to bootstrap/app.php:\n$app->register(new ${panelName}CustomizerServiceProvider());`,
      }, null, 2) }] };
    }
  );

  // ── scaffold_transient_cache ──
  server.tool(
    'scaffold_transient_cache',
    'Generate a Transient caching helper class with get, set, remember, forget, flush pattern, and group-based invalidation.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      className: z.string().optional().describe('Class name (default: TransientCache)'),
      prefix: z.string().describe('Cache key prefix (e.g., "myplugin")'),
      defaultTtl: z.number().optional().describe('Default TTL in seconds (default: 3600)'),
    },
    async ({ rootNamespace, className, prefix, defaultTtl }) => {
      const cls = className || 'TransientCache';
      const ttl = defaultTtl || 3600;

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Cache;

/**
 * ${cls} — WordPress transient caching with group invalidation.
 */
class ${cls}
{
    private const PREFIX = '${prefix}_';
    private const VERSION_KEY = '${prefix}_cache_version';
    private const DEFAULT_TTL = ${ttl};

    /**
     * Get a cached value.
     */
    public static function get(string $key, mixed $default = null): mixed
    {
        $value = get_transient(self::key($key));
        return $value !== false ? $value : $default;
    }

    /**
     * Set a cached value.
     */
    public static function set(string $key, mixed $value, int $ttl = self::DEFAULT_TTL): bool
    {
        return set_transient(self::key($key), $value, $ttl);
    }

    /**
     * Get or compute and cache.
     *
     * @param string   $key      Cache key.
     * @param callable $callback Callback to compute value if not cached.
     * @param int      $ttl      TTL in seconds.
     */
    public static function remember(string $key, callable $callback, int $ttl = self::DEFAULT_TTL): mixed
    {
        $cached = self::get($key);
        if ($cached !== null) {
            return $cached;
        }

        $value = $callback();
        self::set($key, $value, $ttl);
        return $value;
    }

    /**
     * Delete a cached value.
     */
    public static function forget(string $key): bool
    {
        return delete_transient(self::key($key));
    }

    /**
     * Flush all plugin transients by incrementing version.
     */
    public static function flush(): void
    {
        $version = (int) get_option(self::VERSION_KEY, 0);
        update_option(self::VERSION_KEY, $version + 1);
    }

    /**
     * Build versioned cache key.
     */
    private static function key(string $key): string
    {
        $version = (int) get_option(self::VERSION_KEY, 0);
        return self::PREFIX . $version . '_' . $key;
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        className: cls, prefix, defaultTtl: ttl,
        files: [{ path: `app/Cache/${cls}.php`, code }],
        usage: {
          get: `${cls}::get('products')`,
          set: `${cls}::set('products', $data, 3600)`,
          remember: `${cls}::remember('products', fn() => Product::all(), 3600)`,
          forget: `${cls}::forget('products')`,
          flush: `${cls}::flush()`,
        },
      }, null, 2) }] };
    }
  );

  // ── scaffold_shortcode_ui ──
  server.tool(
    'scaffold_shortcode_ui',
    'Generate an enhanced WordPress shortcode with admin UI (TinyMCE button), attribute panel, and frontend rendering class.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      shortcodeName: z.string().describe('Shortcode tag (e.g., "pricing_table")'),
      textDomain: z.string().describe('Plugin text domain'),
      attributes: z.string().describe('Attributes as "name:type:label:default" (e.g., "columns:number:Columns:3,style:select:Style:modern,title:text:Title:Our Plans")'),
      hasContent: z.boolean().optional().describe('Shortcode wraps content (default: false)'),
    },
    async ({ rootNamespace, shortcodeName, textDomain, attributes, hasContent }) => {
      const cls = pascal(shortcodeName);
      const prefix = textDomain.replace(/-/g, '_');
      const attrList = attributes.split(',').map(a => {
        const [name, type, label, def] = a.trim().split(':');
        return { name: name.trim(), type: (type || 'text').trim(), label: (label || name).trim(), default: (def || '').trim() };
      });

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Shortcodes;

class ${cls}Shortcode
{
    public function register(): void
    {
        add_shortcode('${shortcodeName}', [$this, 'render']);
        add_action('admin_init', [$this, 'registerButton']);
        add_action('admin_enqueue_scripts', [$this, 'enqueueAdminAssets']);
    }

    /**
     * Render shortcode output.
     */
    public function render(array|string $atts${hasContent ? ', ?string $content = null' : ''}): string
    {
        $atts = shortcode_atts([
${attrList.map(a => `            '${a.name}' => '${a.default}',`).join('\n')}
        ], $atts, '${shortcodeName}');

        ob_start();
        ?>
        <div class="${shortcodeName}-wrapper" data-style="<?php echo esc_attr($atts['${attrList[0]?.name || 'style'}']); ?>">
            <!-- TODO: Shortcode output -->
${hasContent ? '            <div class="shortcode-content"><?php echo wp_kses_post($content); ?></div>' : `            <p><?php echo esc_html__('${cls} shortcode output', '${textDomain}'); ?></p>`}
        </div>
        <?php
        return (string) ob_get_clean();
    }

    /**
     * Register TinyMCE button.
     */
    public function registerButton(): void
    {
        if (!current_user_can('edit_posts')) { return; }
        add_filter('mce_buttons', function (array $buttons): array {
            $buttons[] = '${prefix}_${shortcodeName}';
            return $buttons;
        });
        add_filter('mce_external_plugins', function (array $plugins): array {
            $plugins['${prefix}_${shortcodeName}'] = plugin_dir_url(dirname(__DIR__)) . 'resources/js/shortcode-${shortcodeName}-button.js';
            return $plugins;
        });
    }

    /**
     * Admin assets for shortcode dialog.
     */
    public function enqueueAdminAssets(): void
    {
        wp_localize_script('editor', '${prefix}_${shortcodeName}_config', [
            'tag'    => '${shortcodeName}',
            'title'  => __('Insert ${cls}', '${textDomain}'),
            'attrs'  => ${JSON.stringify(attrList)},
        ]);
    }
}`;

      const buttonJs = `// TinyMCE button for [${shortcodeName}]
(function() {
    tinymce.create('tinymce.plugins.${prefix}_${shortcodeName}', {
        init: function(editor) {
            editor.addButton('${prefix}_${shortcodeName}', {
                title: 'Insert ${cls}',
                icon: 'code',
                onclick: function() {
                    var config = window.${prefix}_${shortcodeName}_config || {};
                    var shortcode = '[${shortcodeName}${attrList.map(a => ` ${a.name}="${a.default}"`).join('')}]';
                    ${hasContent ? `shortcode += 'Content here[/${shortcodeName}]';` : ''}
                    editor.insertContent(shortcode);
                }
            });
        }
    });
    tinymce.PluginManager.add('${prefix}_${shortcodeName}', tinymce.plugins.${prefix}_${shortcodeName});
})();`;

      const scProvider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use ${rootNamespace}\\Shortcodes\\${cls}Shortcode;

class ${cls}ShortcodeServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(${cls}Shortcode::class);
    }

    public function boot(ApplicationInterface $app): void
    {
        $app->make(${cls}Shortcode::class)->register();
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        shortcode: `[${shortcodeName}]`, attributes: attrList, files: [
          { path: `app/Shortcodes/${cls}Shortcode.php`, code },
          { path: `resources/js/shortcode-${shortcodeName}-button.js`, code: buttonJs },
          { path: `app/Providers/${cls}ShortcodeServiceProvider.php`, code: scProvider, description: 'ServiceProvider — register in bootstrap/app.php' },
        ],
        integration: `// Add to bootstrap/app.php:\n$app->register(new ${cls}ShortcodeServiceProvider());`,
      }, null, 2) }] };
    }
  );

  // ── scaffold_test_suite ──
  server.tool(
    'scaffold_test_suite',
    'Generate a PHPUnit test suite for a WPZylos plugin: bootstrap file, base test case, sample unit test, phpunit.xml configuration.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      pluginSlug: z.string().describe('Plugin slug'),
      testType: z.enum(['unit', 'integration', 'both']).optional().describe('Test type (default: both)'),
      targetClass: z.string().optional().describe('Class to generate tests for (e.g., "App\\Services\\OrderService")'),
    },
    async ({ rootNamespace, pluginSlug, testType, targetClass }) => {
      const type = testType || 'both';
      const files: { path: string; description: string; code: string }[] = [];

      // phpunit.xml
      files.push({
        path: 'phpunit.xml',
        description: 'PHPUnit configuration',
        code: `<?xml version="1.0" encoding="UTF-8"?>
<phpunit bootstrap="tests/bootstrap.php"
         colors="true"
         verbose="true"
         stopOnFailure="false">
    <testsuites>
${type !== 'integration' ? `        <testsuite name="unit">
            <directory>tests/Unit</directory>
        </testsuite>` : ''}
${type !== 'unit' ? `        <testsuite name="integration">
            <directory>tests/Integration</directory>
        </testsuite>` : ''}
    </testsuites>
    <source>
        <include>
            <directory suffix=".php">app</directory>
        </include>
    </source>
</phpunit>`,
      });

      // Bootstrap
      files.push({
        path: 'tests/bootstrap.php',
        description: 'Test bootstrap',
        code: `<?php
/**
 * PHPUnit Bootstrap for ${pluginSlug}.
 */
require_once dirname(__DIR__) . '/vendor/autoload.php';

// Load WordPress test environment if integration tests.
if (getenv('WP_TESTS_DIR')) {
    require_once getenv('WP_TESTS_DIR') . '/includes/functions.php';
    tests_add_filter('mce_external_plugins', function() {
        require dirname(__DIR__) . '/${pluginSlug}.php';
    });
    require_once getenv('WP_TESTS_DIR') . '/includes/bootstrap.php';
}`,
      });

      // Base TestCase
      files.push({
        path: 'tests/TestCase.php',
        description: 'Base test case',
        code: `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Tests;

use PHPUnit\\Framework\\TestCase as BaseTestCase;

abstract class TestCase extends BaseTestCase
{
    protected function setUp(): void
    {
        parent::setUp();
    }

    protected function tearDown(): void
    {
        parent::tearDown();
    }

    /**
     * Assert array has exact keys.
     */
    protected function assertArrayHasKeys(array $keys, array $array): void
    {
        foreach ($keys as $key) {
            $this->assertArrayHasKey($key, $array);
        }
    }
}`,
      });

      // Sample unit test
      if (type !== 'integration') {
        const testTarget = targetClass ? targetClass.split('\\').pop() : 'Example';
        files.push({
          path: `tests/Unit/${testTarget}Test.php`,
          description: 'Sample unit test',
          code: `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Tests\\Unit;

use ${rootNamespace}\\Tests\\TestCase;
${targetClass ? `use ${targetClass};` : ''}

class ${testTarget}Test extends TestCase
{
    /** @test */
    public function it_can_be_instantiated(): void
    {
        $this->assertTrue(true);
        // TODO: Add actual tests for ${testTarget}
    }

    /** @test */
    public function it_returns_expected_output(): void
    {
        $this->markTestIncomplete('Implement this test.');
    }
}`,
        });
      }

      // Sample integration test
      if (type !== 'unit') {
        files.push({
          path: 'tests/Integration/PluginTest.php',
          description: 'Sample integration test',
          code: `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Tests\\Integration;

use WP_UnitTestCase;

class PluginTest extends WP_UnitTestCase
{
    /** @test */
    public function plugin_is_active(): void
    {
        $this->assertTrue(is_plugin_active('${pluginSlug}/${pluginSlug}.php'));
    }

    /** @test */
    public function hooks_are_registered(): void
    {
        // TODO: Verify expected hooks are registered
        $this->assertTrue(has_action('init'));
    }
}`,
        });
      }

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        testType: type, files,
        runCommands: {
          all: './vendor/bin/phpunit',
          unit: './vendor/bin/phpunit --testsuite unit',
          integration: 'WP_TESTS_DIR=/path/to/wp-tests ./vendor/bin/phpunit --testsuite integration',
        },
      }, null, 2) }] };
    }
  );

  // ── scaffold_dashboard_widget ──
  server.tool(
    'scaffold_dashboard_widget',
    'Generate a WordPress admin Dashboard Widget with configurable content, AJAX refresh, and optional configuration form.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      widgetId: z.string().describe('Widget ID (e.g., "plugin_stats")'),
      widgetTitle: z.string().describe('Widget title (e.g., "Plugin Statistics")'),
      textDomain: z.string().describe('Plugin text domain'),
      hasConfig: z.boolean().optional().describe('Include configuration form (default: false)'),
      refreshable: z.boolean().optional().describe('Add AJAX refresh button (default: false)'),
    },
    async ({ rootNamespace, widgetId, widgetTitle, textDomain, hasConfig, refreshable }) => {
      const cls = pascal(widgetId);
      const prefix = textDomain.replace(/-/g, '_');

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Admin\\Widgets;

class ${cls}DashboardWidget
{
    private const ID = '${prefix}_${widgetId}';

    public function register(): void
    {
        add_action('wp_dashboard_setup', [$this, 'add']);
${refreshable ? `        add_action('wp_ajax_${prefix}_refresh_${widgetId}', [$this, 'ajaxRefresh']);` : ''}
    }

    public function add(): void
    {
        wp_add_dashboard_widget(
            self::ID,
            __('${widgetTitle}', '${textDomain}'),
            [$this, 'render']${hasConfig ? ",\n            [\$this, 'configure']" : ''}
        );
    }

    public function render(): void
    {
${refreshable ? `        ?>
        <div id="${prefix}-${widgetId}-content">
        <?php $this->renderContent(); ?>
        </div>
        <p><a href="#" id="${prefix}-refresh-${widgetId}" class="button button-small">
            <?php esc_html_e('Refresh', '${textDomain}'); ?>
        </a></p>
        <script>
        jQuery(function($) {
            $('#${prefix}-refresh-${widgetId}').on('click', function(e) {
                e.preventDefault();
                var $btn = $(this).prop('disabled', true).text('Loading...');
                $.post(ajaxurl, { action: '${prefix}_refresh_${widgetId}', nonce: '<?php echo wp_create_nonce("${prefix}_${widgetId}_nonce"); ?>' }, function(r) {
                    if (r.success) $('#${prefix}-${widgetId}-content').html(r.data.html);
                    $btn.prop('disabled', false).text('Refresh');
                });
            });
        });
        </script>
        <?php` : '        $this->renderContent();'}
    }

    private function renderContent(): void
    {
        // TODO: Widget content
        ?>
        <ul>
            <li><strong><?php esc_html_e('Total Items:', '${textDomain}'); ?></strong> 0</li>
            <li><strong><?php esc_html_e('Last Updated:', '${textDomain}'); ?></strong> <?php echo esc_html(current_time('mysql')); ?></li>
        </ul>
        <?php
    }
${hasConfig ? `
    public function configure(): void
    {
        $options = get_option(self::ID . '_config', []);

        if (isset($_POST[self::ID . '_config_nonce']) && wp_verify_nonce($_POST[self::ID . '_config_nonce'], self::ID)) {
            $options['display_count'] = absint($_POST['display_count'] ?? 5);
            update_option(self::ID . '_config', $options);
        }
        ?>
        <?php wp_nonce_field(self::ID, self::ID . '_config_nonce'); ?>
        <p>
            <label for="display_count"><?php esc_html_e('Items to display:', '${textDomain}'); ?></label>
            <input type="number" id="display_count" name="display_count" value="<?php echo esc_attr($options['display_count'] ?? 5); ?>" min="1" max="50">
        </p>
        <?php
    }` : ''}
${refreshable ? `
    public function ajaxRefresh(): void
    {
        check_ajax_referer('${prefix}_${widgetId}_nonce', 'nonce');
        ob_start();
        $this->renderContent();
        wp_send_json_success(['html' => ob_get_clean()]);
    }` : ''}
}`;

      const dwProvider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use ${rootNamespace}\\Admin\\Widgets\\${cls}DashboardWidget;

class ${cls}WidgetServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(${cls}DashboardWidget::class);
    }

    public function boot(ApplicationInterface $app): void
    {
        if (is_admin()) {
            $app->make(${cls}DashboardWidget::class)->register();
        }
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        widget: widgetId, title: widgetTitle, files: [
          { path: `app/Admin/Widgets/${cls}DashboardWidget.php`, code },
          { path: `app/Providers/${cls}WidgetServiceProvider.php`, code: dwProvider, description: 'ServiceProvider — register in bootstrap/app.php' },
        ],
        integration: `// Add to bootstrap/app.php:\n$app->register(new ${cls}WidgetServiceProvider());`,
      }, null, 2) }] };
    }
  );
}
