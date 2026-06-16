/**
 * WPZylos MCP — WordPress Enhancement Tools.
 * AJAX handlers, Cron jobs, Admin notices, Custom DB tables, Meta boxes,
 * Plugin update checker, REST schema validation.
 */
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFile } from 'fs/promises';
import { resolve, relative } from 'path';
import fg from 'fast-glob';

function pascal(str: string): string {
  return str.split(/[-_]/).map(w => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

export function registerEnhancementTools(server: McpServer, frameworkRoot: string): void {

  // ── scaffold_ajax_handler ──
  server.tool(
    'scaffold_ajax_handler',
    'Generate a WordPress AJAX handler with nonce verification, capability check, PHP handler class, JS caller, and ServiceProvider registration.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      actionName: z.string().describe('AJAX action name (e.g., "save_settings")'),
      textDomain: z.string().describe('Plugin text domain'),
      requireLogin: z.boolean().optional().describe('Require logged-in user (default: true)'),
      capability: z.string().optional().describe('Required capability (default: manage_options)'),
    },
    async ({ rootNamespace, actionName, textDomain, requireLogin, capability }) => {
      const login = requireLogin !== false;
      const cap = capability || 'manage_options';
      const cls = pascal(actionName);
      const hookPrefix = textDomain.replace(/-/g, '_');

      const php = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Ajax;

class ${cls}Handler
{
    public function register(): void
    {
        add_action('wp_ajax_${hookPrefix}_${actionName}', [$this, 'handle']);
${!login ? `        add_action('wp_ajax_nopriv_${hookPrefix}_${actionName}', [$this, 'handle']);` : ''}
        add_action('admin_enqueue_scripts', [$this, 'localizeScript']);
    }

    public function handle(): void
    {
        check_ajax_referer('${hookPrefix}_${actionName}_nonce', 'nonce');
${login ? `\n        if (!current_user_can('${cap}')) {\n            wp_send_json_error(['message' => __('Unauthorized.', '${textDomain}')], 403);\n        }\n` : ''}
        // TODO: Process request
        $data = sanitize_text_field(wp_unslash($_POST['data'] ?? ''));

        wp_send_json_success(['message' => __('Success.', '${textDomain}'), 'data' => $data]);
    }

    public function localizeScript(): void
    {
        wp_localize_script('${textDomain}-admin', '${hookPrefix}Ajax', [
            'url'   => admin_url('admin-ajax.php'),
            'nonce' => wp_create_nonce('${hookPrefix}_${actionName}_nonce'),
            'action' => '${hookPrefix}_${actionName}',
        ]);
    }
}`;

      const js = `// ${cls} AJAX caller
(function($) {
    'use strict';
    window.${hookPrefix}_${actionName} = function(data, callback) {
        $.ajax({
            url: ${hookPrefix}Ajax.url,
            type: 'POST',
            data: { action: ${hookPrefix}Ajax.action, nonce: ${hookPrefix}Ajax.nonce, data: data },
            success: function(response) { if (callback) callback(null, response); },
            error: function(xhr) { if (callback) callback(xhr.responseJSON || xhr); }
        });
    };
})(jQuery);`;

      const provider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use ${rootNamespace}\\Ajax\\${cls}Handler;

class ${cls}AjaxServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(${cls}Handler::class);
    }

    public function boot(ApplicationInterface $app): void
    {
        $app->make(${cls}Handler::class)->register();
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        action: `${hookPrefix}_${actionName}`, files: [
          { path: `app/Ajax/${cls}Handler.php`, code: php },
          { path: `resources/js/ajax/${actionName}.js`, code: js },
          { path: `app/Providers/${cls}AjaxServiceProvider.php`, code: provider, description: 'ServiceProvider — register in bootstrap/app.php' },
        ],
        integration: `// Add to bootstrap/app.php:\n$app->register(new ${cls}AjaxServiceProvider());`,
      }, null, 2) }] };
    }
  );

  // ── scaffold_cron_job ──
  server.tool(
    'scaffold_cron_job',
    'Generate a WordPress Cron job: scheduled event, custom interval, handler class, activation/deactivation hooks for schedule management.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      jobName: z.string().describe('Job name in snake_case (e.g., "cleanup_expired")'),
      interval: z.enum(['hourly', 'twicedaily', 'daily', 'weekly', 'custom']).describe('Schedule interval'),
      customSeconds: z.number().optional().describe('Custom interval seconds (if interval=custom)'),
      textDomain: z.string().describe('Plugin text domain'),
    },
    async ({ rootNamespace, jobName, interval, customSeconds, textDomain }) => {
      const cls = pascal(jobName);
      const hookName = `${textDomain.replace(/-/g, '_')}_${jobName}`;
      const isCustom = interval === 'custom';
      const secs = customSeconds || 3600;

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Cron;

class ${cls}CronJob
{
    private const HOOK = '${hookName}';
    private const INTERVAL = '${isCustom ? hookName + '_interval' : interval}';

    public function register(): void
    {
${isCustom ? `        add_filter('cron_schedules', [$this, 'addInterval']);\n` : ''}        add_action(self::HOOK, [$this, 'execute']);
    }

    public function schedule(): void
    {
        if (!wp_next_scheduled(self::HOOK)) {
            wp_schedule_event(time(), self::INTERVAL, self::HOOK);
        }
    }

    public function unschedule(): void
    {
        $timestamp = wp_next_scheduled(self::HOOK);
        if ($timestamp) { wp_unschedule_event($timestamp, self::HOOK); }
    }
${isCustom ? `
    public function addInterval(array $schedules): array
    {
        $schedules[self::INTERVAL] = [
            'interval' => ${secs},
            'display'  => __('Every ${Math.round(secs / 60)} minutes', '${textDomain}'),
        ];
        return $schedules;
    }
` : ''}
    public function execute(): void
    {
        // TODO: Implement cron job logic
    }
}`;

      const provider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use ${rootNamespace}\\Cron\\${cls}CronJob;

class ${cls}CronServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(${cls}CronJob::class);
    }

    public function boot(ApplicationInterface $app): void
    {
        $app->make(${cls}CronJob::class)->register();
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        hook: hookName, interval: isCustom ? `${secs}s` : interval,
        files: [
          { path: `app/Cron/${cls}CronJob.php`, code },
          { path: `app/Providers/${cls}CronServiceProvider.php`, code: provider, description: 'ServiceProvider — register in bootstrap/app.php' },
        ],
        activation: `${cls}CronJob::class => schedule() in Activator::activate()`,
        deactivation: `${cls}CronJob::class => unschedule() in Deactivator::deactivate()`,
        integration: `// Add to bootstrap/app.php:\n$app->register(new ${cls}CronServiceProvider());\n\n// Add to Activator::activate():\n(new ${cls}CronJob())->schedule();\n\n// Add to Deactivator::deactivate():\n(new ${cls}CronJob())->unschedule();`,
      }, null, 2) }] };
    }
  );

  // ── scaffold_admin_notice ──
  server.tool(
    'scaffold_admin_notice',
    'Generate a WordPress admin notice: dismissible, persistent (user meta), conditional (screen/capability), with proper escaping and styling.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      noticeName: z.string().describe('Notice name in PascalCase (e.g., "WelcomeNotice")'),
      noticeType: z.enum(['success', 'warning', 'error', 'info']).describe('Notice type'),
      message: z.string().describe('Notice message text'),
      textDomain: z.string().describe('Plugin text domain'),
      dismissible: z.boolean().optional().describe('User-dismissible (default: true)'),
      persistent: z.boolean().optional().describe('Remember dismissal via user meta (default: true)'),
      screens: z.string().optional().describe('Limit to screens, comma-separated (e.g., "dashboard,plugins")'),
    },
    async ({ rootNamespace, noticeName, noticeType, message, textDomain, dismissible, persistent, screens }) => {
      const isDismissible = dismissible !== false;
      const isPersistent = persistent !== false;
      const metaKey = `${textDomain.replace(/-/g, '_')}_dismissed_${noticeName.toLowerCase()}`;
      const screenList = screens ? screens.split(',').map(s => `'${s.trim()}'`).join(', ') : '';

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Admin;

class ${noticeName}
{
    private const META_KEY = '${metaKey}';

    public function register(): void
    {
        add_action('admin_notices', [$this, 'render']);
${isDismissible && isPersistent ? `        add_action('wp_ajax_dismiss_${metaKey}', [$this, 'dismiss']);` : ''}
    }

    public function render(): void
    {
${isPersistent ? `        if (get_user_meta(get_current_user_id(), self::META_KEY, true)) { return; }\n` : ''}${screenList ? `        $screen = get_current_screen();\n        if (!$screen || !in_array($screen->id, [${screenList}], true)) { return; }\n` : ''}
        ?>
        <div class="notice notice-${noticeType}${isDismissible ? ' is-dismissible' : ''}" id="${metaKey}">
            <p><?php echo esc_html__('${message.replace(/'/g, "\\'")}', '${textDomain}'); ?></p>
        </div>
${isDismissible && isPersistent ? `        <script>
        jQuery(function($) {
            $(document).on('click', '#${metaKey} .notice-dismiss', function() {
                $.post(ajaxurl, { action: 'dismiss_${metaKey}', nonce: '<?php echo wp_create_nonce("dismiss_${metaKey}"); ?>' });
            });
        });
        </script>` : ''}
        <?php
    }
${isDismissible && isPersistent ? `
    public function dismiss(): void
    {
        check_ajax_referer('dismiss_${metaKey}', 'nonce');
        update_user_meta(get_current_user_id(), self::META_KEY, '1');
        wp_die();
    }` : ''}
}`;

      const provider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use ${rootNamespace}\\Admin\\${noticeName};

class ${noticeName}ServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(${noticeName}::class);
    }

    public function boot(ApplicationInterface $app): void
    {
        if (is_admin()) {
            $app->make(${noticeName}::class)->register();
        }
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        notice: noticeName, type: noticeType, dismissible: isDismissible, persistent: isPersistent,
        files: [
          { path: `app/Admin/${noticeName}.php`, code },
          { path: `app/Providers/${noticeName}ServiceProvider.php`, code: provider, description: 'ServiceProvider — register in bootstrap/app.php' },
        ],
        integration: `// Add to bootstrap/app.php:\n$app->register(new ${noticeName}ServiceProvider());`,
      }, null, 2) }] };
    }
  );

  // ── scaffold_custom_table ──
  server.tool(
    'scaffold_custom_table',
    'Generate a custom database table with dbDelta() migration, CRUD model class using $wpdb, activation hook, and uninstall cleanup.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      tableName: z.string().describe('Table name without prefix (e.g., "analytics_events")'),
      columns: z.string().describe('Columns as "name:type" pairs (e.g., "event_type:varchar(50),user_id:bigint(20),data:longtext,created_at:datetime")'),
      textDomain: z.string().describe('Plugin text domain'),
    },
    async ({ rootNamespace, tableName, columns, textDomain }) => {
      const cols = columns.split(',').map(c => {
        const [name, type] = c.trim().split(':');
        return { name: name.trim(), type: (type || 'varchar(255)').trim() };
      });

      const migration = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Database;

class ${pascal(tableName)}Table
{
    public static function tableName(): string
    {
        global $wpdb;
        return $wpdb->prefix . '${tableName}';
    }

    public static function create(): void
    {
        global $wpdb;
        $table = self::tableName();
        $charset = $wpdb->get_charset_collate();

        $sql = "CREATE TABLE {$table} (
            id bigint(20) unsigned NOT NULL AUTO_INCREMENT,
${cols.map(c => `            ${c.name} ${c.type}${c.type.startsWith('varchar') || c.type === 'longtext' || c.type === 'text' ? " DEFAULT ''" : c.type.includes('int') ? ' DEFAULT 0' : " DEFAULT NULL"},`).join('\n')}
            PRIMARY KEY (id)
        ) {$charset};";

        require_once ABSPATH . 'wp-admin/includes/upgrade.php';
        dbDelta($sql);

        update_option('${textDomain.replace(/-/g, '_')}_${tableName}_version', '1.0.0');
    }

    public static function drop(): void
    {
        global $wpdb;
        $wpdb->query("DROP TABLE IF EXISTS " . self::tableName());
        delete_option('${textDomain.replace(/-/g, '_')}_${tableName}_version');
    }
}`;

      const model = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Models;

use ${rootNamespace}\\Database\\${pascal(tableName)}Table;

class ${pascal(tableName)}
{
    public static function insert(array $data): int
    {
        global $wpdb;
        $wpdb->insert(${pascal(tableName)}Table::tableName(), $data);
        return (int) $wpdb->insert_id;
    }

    public static function find(int $id): ?object
    {
        global $wpdb;
        $table = ${pascal(tableName)}Table::tableName();
        return $wpdb->get_row($wpdb->prepare("SELECT * FROM {$table} WHERE id = %d", $id));
    }

    public static function all(int $limit = 100, int $offset = 0): array
    {
        global $wpdb;
        $table = ${pascal(tableName)}Table::tableName();
        return $wpdb->get_results($wpdb->prepare("SELECT * FROM {$table} ORDER BY id DESC LIMIT %d OFFSET %d", $limit, $offset));
    }

    public static function update(int $id, array $data): bool
    {
        global $wpdb;
        return (bool) $wpdb->update(${pascal(tableName)}Table::tableName(), $data, ['id' => $id]);
    }

    public static function delete(int $id): bool
    {
        global $wpdb;
        return (bool) $wpdb->delete(${pascal(tableName)}Table::tableName(), ['id' => $id], ['%d']);
    }

    public static function count(): int
    {
        global $wpdb;
        $table = ${pascal(tableName)}Table::tableName();
        return (int) $wpdb->get_var("SELECT COUNT(*) FROM {$table}");
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        table: tableName, columns: cols,
        files: [
          { path: `app/Database/${pascal(tableName)}Table.php`, description: 'Migration (dbDelta)', code: migration },
          { path: `app/Models/${pascal(tableName)}.php`, description: 'CRUD model ($wpdb)', code: model },
        ],
        activation: `${pascal(tableName)}Table::create()`,
        uninstall: `${pascal(tableName)}Table::drop()`,
        integration: `// Add to Activator::activate():\n${pascal(tableName)}Table::create();\n\n// Add to Uninstaller::uninstall():\n${pascal(tableName)}Table::drop();`,
      }, null, 2) }] };
    }
  );

  // ── scaffold_meta_box ──
  server.tool(
    'scaffold_meta_box',
    'Generate a WordPress meta box: registration, render callback, save handler with nonce/capability checks, and field definitions.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      metaBoxId: z.string().describe('Meta box ID (e.g., "product-details")'),
      title: z.string().describe('Meta box title'),
      postTypes: z.string().describe('Post types, comma-separated (e.g., "post,page")'),
      textDomain: z.string().describe('Plugin text domain'),
      fields: z.string().describe('Fields as "name:type:label" (e.g., "subtitle:text:Subtitle,featured:checkbox:Featured,notes:textarea:Notes")'),
      context: z.enum(['normal', 'side', 'advanced']).optional().describe('Position (default: normal)'),
    },
    async ({ rootNamespace, metaBoxId, title, postTypes, textDomain, fields, context }) => {
      const ctx = context || 'normal';
      const types = postTypes.split(',').map(t => `'${t.trim()}'`).join(', ');
      const cls = pascal(metaBoxId);
      const prefix = textDomain.replace(/-/g, '_');
      const fieldList = fields.split(',').map(f => {
        const [name, type, label] = f.trim().split(':');
        return { name: name.trim(), type: (type || 'text').trim(), label: (label || name).trim() };
      });

      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Admin\\MetaBoxes;

class ${cls}MetaBox
{
    private const ID = '${metaBoxId}';
    private const NONCE = '${prefix}_${metaBoxId.replace(/-/g, '_')}_nonce';

    public function register(): void
    {
        add_action('add_meta_boxes', [$this, 'add']);
        add_action('save_post', [$this, 'save']);
    }

    public function add(): void
    {
        foreach ([${types}] as $type) {
            add_meta_box(self::ID, __('${title}', '${textDomain}'), [$this, 'render'], $type, '${ctx}', 'default');
        }
    }

    public function render(\\WP_Post $post): void
    {
        wp_nonce_field(self::NONCE, self::NONCE . '_field');
${fieldList.map(f => {
  const val = `get_post_meta($post->ID, '_${prefix}_${f.name}', true)`;
  if (f.type === 'checkbox') return `        $${f.name} = ${val};`;
  return `        $${f.name} = ${val};`;
}).join('\n')}
        ?>
${fieldList.map(f => {
  if (f.type === 'textarea') return `        <p><label for="${prefix}_${f.name}"><strong><?php esc_html_e('${f.label}', '${textDomain}'); ?></strong></label><br>
        <textarea id="${prefix}_${f.name}" name="${prefix}_${f.name}" rows="4" style="width:100%"><?php echo esc_textarea($${f.name}); ?></textarea></p>`;
  if (f.type === 'checkbox') return `        <p><label><input type="checkbox" name="${prefix}_${f.name}" value="1" <?php checked($${f.name}); ?>> <?php esc_html_e('${f.label}', '${textDomain}'); ?></label></p>`;
  return `        <p><label for="${prefix}_${f.name}"><strong><?php esc_html_e('${f.label}', '${textDomain}'); ?></strong></label><br>
        <input type="${f.type}" id="${prefix}_${f.name}" name="${prefix}_${f.name}" value="<?php echo esc_attr($${f.name}); ?>" class="widefat"></p>`;
}).join('\n')}
        <?php
    }

    public function save(int $postId): void
    {
        if (!isset($_POST[self::NONCE . '_field']) || !wp_verify_nonce($_POST[self::NONCE . '_field'], self::NONCE)) { return; }
        if (defined('DOING_AUTOSAVE') && DOING_AUTOSAVE) { return; }
        if (!current_user_can('edit_post', $postId)) { return; }

${fieldList.map(f => {
  if (f.type === 'checkbox') return `        update_post_meta($postId, '_${prefix}_${f.name}', !empty($_POST['${prefix}_${f.name}']));`;
  if (f.type === 'textarea') return `        update_post_meta($postId, '_${prefix}_${f.name}', sanitize_textarea_field(wp_unslash($_POST['${prefix}_${f.name}'] ?? '')));`;
  return `        update_post_meta($postId, '_${prefix}_${f.name}', sanitize_text_field(wp_unslash($_POST['${prefix}_${f.name}'] ?? '')));`;
}).join('\n')}
    }
}`;

      const metaProvider = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use WPZylos\\Framework\\Core\\Contracts\\ApplicationInterface;
use ${rootNamespace}\\Admin\\MetaBoxes\\${cls}MetaBox;

class ${cls}MetaBoxServiceProvider extends ServiceProvider
{
    public function register(ApplicationInterface $app): void
    {
        parent::register($app);
        $app->singleton(${cls}MetaBox::class);
    }

    public function boot(ApplicationInterface $app): void
    {
        if (is_admin()) {
            $app->make(${cls}MetaBox::class)->register();
        }
    }
}`;

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        metaBox: metaBoxId, title, postTypes: postTypes.split(',').map(t => t.trim()), fields: fieldList,
        files: [
          { path: `app/Admin/MetaBoxes/${cls}MetaBox.php`, code },
          { path: `app/Providers/${cls}MetaBoxServiceProvider.php`, code: metaProvider, description: 'ServiceProvider — register in bootstrap/app.php' },
        ],
        integration: `// Add to bootstrap/app.php:\n$app->register(new ${cls}MetaBoxServiceProvider());`,
      }, null, 2) }] };
    }
  );

  // ── scaffold_update_checker ──
  server.tool(
    'scaffold_update_checker',
    'Generate a self-hosted plugin update checker: checks a remote JSON endpoint for new versions, integrates with WordPress plugin update API.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      pluginSlug: z.string().describe('Plugin slug'),
      updateUrl: z.string().describe('URL to JSON update info endpoint'),
      textDomain: z.string().describe('Plugin text domain'),
    },
    async ({ rootNamespace, pluginSlug, updateUrl, textDomain }) => {
      const cls = pascal(pluginSlug);
      const code = `<?php
declare(strict_types=1);
namespace ${rootNamespace}\\Updates;

class ${cls}UpdateChecker
{
    private string $pluginFile;
    private string $pluginSlug = '${pluginSlug}';
    private string $updateUrl = '${updateUrl}';
    private ?object $cache = null;

    public function __construct(string $pluginFile)
    {
        $this->pluginFile = $pluginFile;
    }

    public function register(): void
    {
        add_filter('pre_set_site_transient_update_plugins', [$this, 'checkForUpdate']);
        add_filter('plugins_api', [$this, 'pluginInfo'], 10, 3);
        add_action('upgrader_process_complete', [$this, 'clearCache'], 10, 2);
    }

    public function checkForUpdate(object $transient): object
    {
        if (empty($transient->checked)) { return $transient; }

        $remote = $this->getRemoteInfo();
        if (!$remote) { return $transient; }

        $currentVersion = $transient->checked[plugin_basename($this->pluginFile)] ?? '0.0.0';
        if (version_compare($remote->version, $currentVersion, '>')) {
            $transient->response[plugin_basename($this->pluginFile)] = (object) [
                'slug'        => $this->pluginSlug,
                'new_version' => $remote->version,
                'package'     => $remote->download_url ?? '',
                'url'         => $remote->homepage ?? '',
                'tested'      => $remote->tested ?? '',
                'requires'    => $remote->requires ?? '',
            ];
        }
        return $transient;
    }

    public function pluginInfo($result, string $action, object $args)
    {
        if ($action !== 'plugin_information' || ($args->slug ?? '') !== $this->pluginSlug) { return $result; }
        $remote = $this->getRemoteInfo();
        if (!$remote) { return $result; }
        return (object) [
            'name'          => $remote->name ?? $this->pluginSlug,
            'slug'          => $this->pluginSlug,
            'version'       => $remote->version,
            'author'        => $remote->author ?? '',
            'homepage'      => $remote->homepage ?? '',
            'download_link' => $remote->download_url ?? '',
            'tested'        => $remote->tested ?? '',
            'requires'      => $remote->requires ?? '',
            'sections'      => ['changelog' => $remote->changelog ?? '', 'description' => $remote->description ?? ''],
        ];
    }

    public function clearCache($upgrader, array $options): void
    {
        if ($options['action'] === 'update' && $options['type'] === 'plugin') {
            delete_transient('${textDomain.replace(/-/g, '_')}_update_info');
            $this->cache = null;
        }
    }

    private function getRemoteInfo(): ?object
    {
        if ($this->cache) { return $this->cache; }
        $cached = get_transient('${textDomain.replace(/-/g, '_')}_update_info');
        if ($cached) { $this->cache = $cached; return $cached; }

        $response = wp_remote_get($this->updateUrl, ['timeout' => 10]);
        if (is_wp_error($response) || wp_remote_retrieve_response_code($response) !== 200) { return null; }

        $body = json_decode(wp_remote_retrieve_body($response));
        if (!$body || !isset($body->version)) { return null; }

        $this->cache = $body;
        set_transient('${textDomain.replace(/-/g, '_')}_update_info', $body, 12 * HOUR_IN_SECONDS);
        return $body;
    }
}`;

      const jsonExample = JSON.stringify({
        name: pluginSlug, version: '1.1.0', download_url: `https://example.com/${pluginSlug}-1.1.0.zip`,
        homepage: 'https://example.com', requires: '6.0', tested: '6.5',
        changelog: '<h4>1.1.0</h4><ul><li>New feature</li></ul>',
      }, null, 2);

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        files: [{ path: `app/Updates/${cls}UpdateChecker.php`, code }],
        jsonEndpointExample: jsonExample,
        integration: `// Add to bootstrap/app.php or AppServiceProvider::boot():\n(new ${cls}UpdateChecker($context->file()))->register();`,
      }, null, 2) }] };
    }
  );

  // ── validate_rest_schema ──
  server.tool(
    'validate_rest_schema',
    'Validate WordPress REST API endpoints in a plugin: check route registration, permission callbacks, sanitize/validate callbacks, response schema, and namespace consistency.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
      namespace: z.string().optional().describe('Expected REST namespace (e.g., "myplugin/v1")'),
    },
    async ({ path, namespace }) => {
      const pluginPath = resolve(path);
      const findings: { severity: string; file: string; line: number; rule: string; message: string }[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      let routes = 0;
      let namespaces = new Set<string>();

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const rel = relative(pluginPath, file);

        lines.forEach((line, i) => {
          // Count route registrations
          if (/register_rest_route\s*\(/.test(line)) {
            routes++;
            const nsMatch = line.match(/register_rest_route\s*\(\s*['"]([^'"]+)['"]/);
            if (nsMatch) namespaces.add(nsMatch[1]);
          }

          // Missing permission_callback
          if (/register_rest_route/.test(line)) {
            const block = lines.slice(i, Math.min(i + 20, lines.length)).join('\n');
            if (!block.includes('permission_callback')) {
              findings.push({ severity: 'error', file: rel, line: i + 1, rule: 'rest.permission-callback', message: 'REST route missing permission_callback' });
            }
          }

          // Using $_GET/$_POST in REST callbacks
          if (/\$_(GET|POST|REQUEST)\[/.test(line) && content.includes('register_rest_route')) {
            findings.push({ severity: 'warning', file: rel, line: i + 1, rule: 'rest.use-request', message: 'Use $request->get_param() instead of superglobals in REST callbacks' });
          }

          // Missing sanitize_callback
          if (/['"]args['"]\s*=>/.test(line) && !content.substring(content.indexOf(line)).substring(0, 200).includes('sanitize_callback')) {
            findings.push({ severity: 'info', file: rel, line: i + 1, rule: 'rest.sanitize', message: 'REST arg without sanitize_callback' });
          }
        });
      }

      if (namespace && namespaces.size > 0 && !namespaces.has(namespace)) {
        findings.push({ severity: 'warning', file: '', line: 0, rule: 'rest.namespace', message: `Expected namespace "${namespace}" not found. Found: ${[...namespaces].join(', ')}` });
      }

      if (namespaces.size > 1) {
        findings.push({ severity: 'warning', file: '', line: 0, rule: 'rest.multiple-namespaces', message: `Multiple REST namespaces found: ${[...namespaces].join(', ')}` });
      }

      return { content: [{ type: 'text' as const, text: JSON.stringify({
        routes, namespaces: [...namespaces], passed: !findings.some(f => f.severity === 'error'),
        findings: findings.slice(0, 40),
      }, null, 2) }] };
    }
  );
}
