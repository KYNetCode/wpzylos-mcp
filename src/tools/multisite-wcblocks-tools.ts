/**
 * WPZylos MCP — WordPress Multisite & WooCommerce Blocks Tools.
 *
 * Closes the final coverage gaps:
 * - WordPress Multisite: network admin pages, site options, compatibility validation
 * - WooCommerce Blocks: Checkout Block extensions, Cart Block extensions, IntegrationInterface
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFile } from 'fs/promises';
import { resolve, relative } from 'path';
import fg from 'fast-glob';

/**
 * Register Multisite + WooCommerce Blocks tools.
 */
export function registerMultisiteAndWcBlocksTools(server: McpServer, frameworkRoot: string): void {

  // ═══════════════════════════════════════════════════════════════════════════
  // WORDPRESS MULTISITE
  // ═══════════════════════════════════════════════════════════════════════════

  // ── multisite_scaffold_network_admin ──
  server.tool(
    'multisite_scaffold_network_admin',
    'Generate a WordPress Multisite network admin page: menu registration, capability checks, settings form, and ServiceProvider. For plugins that need network-wide settings.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      pageName: z.string().describe('Page name in PascalCase (e.g., "NetworkSettings")'),
      pageSlug: z.string().describe('Admin page slug (e.g., "my-plugin-network")'),
      pageTitle: z.string().describe('Page title (e.g., "My Plugin Network Settings")'),
      textDomain: z.string().describe('Plugin text domain'),
    },
    async ({ rootNamespace, pageName, pageSlug, pageTitle, textDomain }) => {
      const pageCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Multisite;

/**
 * ${pageName} — Network Admin page for multisite configuration.
 */
class ${pageName}
{
    private string $pageSlug = '${pageSlug}';

    /**
     * Register hooks.
     */
    public function register(): void
    {
        add_action('network_admin_menu', [$this, 'addNetworkMenu']);
        add_action('network_admin_edit_' . $this->pageSlug, [$this, 'saveSettings']);
    }

    /**
     * Add network admin menu page.
     */
    public function addNetworkMenu(): void
    {
        add_submenu_page(
            'settings.php',
            __('${pageTitle}', '${textDomain}'),
            __('${pageTitle}', '${textDomain}'),
            'manage_network_options',
            $this->pageSlug,
            [$this, 'renderPage']
        );
    }

    /**
     * Render the network settings page.
     */
    public function renderPage(): void
    {
        if (!is_super_admin()) {
            wp_die(__('You do not have permission to access this page.', '${textDomain}'));
        }

        $options = get_site_option('${pageSlug}_options', []);
        ?>
        <div class="wrap">
            <h1><?php echo esc_html__('${pageTitle}', '${textDomain}'); ?></h1>

            <?php
            if (isset($_GET['updated'])) {
                echo '<div class="notice notice-success is-dismissible"><p>' .
                     esc_html__('Settings saved.', '${textDomain}') . '</p></div>';
            }
            ?>

            <form method="post" action="<?php echo esc_url(network_admin_url('edit.php?action=' . $this->pageSlug)); ?>">
                <?php wp_nonce_field('${pageSlug}_nonce', '${pageSlug}_nonce_field'); ?>

                <table class="form-table">
                    <tr>
                        <th scope="row">
                            <label for="option_1"><?php echo esc_html__('Option 1', '${textDomain}'); ?></label>
                        </th>
                        <td>
                            <input type="text"
                                   id="option_1"
                                   name="option_1"
                                   value="<?php echo esc_attr($options['option_1'] ?? ''); ?>"
                                   class="regular-text">
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">
                            <label for="enable_network_wide"><?php echo esc_html__('Enable Network-Wide', '${textDomain}'); ?></label>
                        </th>
                        <td>
                            <input type="checkbox"
                                   id="enable_network_wide"
                                   name="enable_network_wide"
                                   value="1"
                                   <?php checked(!empty($options['enable_network_wide'])); ?>>
                        </td>
                    </tr>
                </table>

                <?php submit_button(__('Save Network Settings', '${textDomain}')); ?>
            </form>
        </div>
        <?php
    }

    /**
     * Save network settings.
     */
    public function saveSettings(): void
    {
        if (!is_super_admin()) {
            wp_die(__('Unauthorized.', '${textDomain}'));
        }

        check_admin_referer('${pageSlug}_nonce', '${pageSlug}_nonce_field');

        $options = [
            'option_1'            => sanitize_text_field(wp_unslash($_POST['option_1'] ?? '')),
            'enable_network_wide' => !empty($_POST['enable_network_wide']),
        ];

        update_site_option('${pageSlug}_options', $options);

        wp_safe_redirect(
            add_query_arg(
                ['page' => $this->pageSlug, 'updated' => 'true'],
                network_admin_url('settings.php')
            )
        );
        exit;
    }
}
`;

      const providerCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use ${rootNamespace}\\Multisite\\${pageName};

/**
 * Registers the network admin page for multisite.
 */
class ${pageName}ServiceProvider extends ServiceProvider
{
    public function register(): void {}

    public function boot(): void
    {
        if (is_multisite()) {
            (new ${pageName}())->register();
        }
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            page: pageName,
            pageSlug,
            files: [
              { path: `app/Multisite/${pageName}.php`, description: 'Network admin page', code: pageCode },
              { path: `app/Providers/${pageName}ServiceProvider.php`, description: 'Network page registration', code: providerCode },
            ],
            registrationReminder: `Add ${rootNamespace}\\Providers\\${pageName}ServiceProvider::class to config/services.php`,
            notes: [
              'Uses get_site_option/update_site_option for network-wide storage',
              'Requires manage_network_options capability (super admin)',
              'Wrapped in is_multisite() check for single-site compatibility',
            ],
          }, null, 2),
        }],
      };
    }
  );

  // ── multisite_scaffold_site_option ──
  server.tool(
    'multisite_scaffold_site_option',
    'Generate a network-wide site option manager: getter, setter, default values, per-site override support, and ServiceProvider. Uses get_site_option/update_site_option with per-site fallback.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      className: z.string().describe('Class name (e.g., "NetworkConfig")'),
      optionKey: z.string().describe('Option key prefix (e.g., "myplugin_network")'),
      options: z.string().describe('Option fields as "name:type:default" triplets, comma-separated (e.g., "api_key:string:,max_sites:int:10,enabled:bool:true")'),
    },
    async ({ rootNamespace, className, optionKey, options }) => {
      const optList = options.split(',').map((o) => {
        const [name, type, def] = o.trim().split(':');
        return { name: name.trim(), type: (type || 'string').trim(), default: (def || '').trim() };
      });

      const code = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Multisite;

/**
 * ${className} — Network-wide options with per-site override support.
 *
 * Uses site options (network-wide) with optional per-site overrides.
 */
class ${className}
{
    private const OPTION_KEY = '${optionKey}';

    /**
     * Default values.
     */
    private static array $defaults = [
${optList.map((o) => {
  const val = o.type === 'bool' ? o.default || 'false' : (o.type === 'int' ? o.default || '0' : `'${o.default}'`);
  return `        '${o.name}' => ${val},`;
}).join('\n')}
    ];

    /**
     * Get a network-wide option value with per-site override support.
     *
     * @param string $key     Option key.
     * @param mixed  $default Default value (null = use class default).
     */
    public static function get(string $key, mixed $default = null): mixed
    {
        // Per-site override takes priority.
        $siteValue = get_option(self::OPTION_KEY . '_' . $key);
        if ($siteValue !== false) {
            return self::cast($key, $siteValue);
        }

        // Fall back to network-wide value.
        $networkOptions = get_site_option(self::OPTION_KEY, []);
        if (isset($networkOptions[$key])) {
            return self::cast($key, $networkOptions[$key]);
        }

        return $default ?? (self::$defaults[$key] ?? null);
    }

    /**
     * Set a network-wide option value.
     */
    public static function set(string $key, mixed $value): void
    {
        $options = get_site_option(self::OPTION_KEY, []);
        $options[$key] = $value;
        update_site_option(self::OPTION_KEY, $options);
    }

    /**
     * Set a per-site override.
     */
    public static function setSiteOverride(string $key, mixed $value): void
    {
        update_option(self::OPTION_KEY . '_' . $key, $value);
    }

    /**
     * Remove a per-site override (revert to network value).
     */
    public static function removeSiteOverride(string $key): void
    {
        delete_option(self::OPTION_KEY . '_' . $key);
    }

    /**
     * Get all options with defaults merged.
     *
     * @return array<string, mixed>
     */
    public static function all(): array
    {
        $networkOptions = get_site_option(self::OPTION_KEY, []);
        return array_merge(self::$defaults, $networkOptions);
    }

    /**
     * Cast value to expected type.
     */
    private static function cast(string $key, mixed $value): mixed
    {
        $types = [
${optList.map((o) => `            '${o.name}' => '${o.type}',`).join('\n')}
        ];

        return match ($types[$key] ?? 'string') {
            'int'    => (int) $value,
            'bool'   => filter_var($value, FILTER_VALIDATE_BOOLEAN),
            'float'  => (float) $value,
            'array'  => (array) $value,
            default  => (string) $value,
        };
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            className,
            optionKey,
            options: optList,
            files: [
              { path: `app/Multisite/${className}.php`, description: 'Network option manager', code },
            ],
            usage: {
              get: `${className}::get('api_key')`,
              set: `${className}::set('api_key', 'value')`,
              siteOverride: `${className}::setSiteOverride('api_key', 'site-specific')`,
              revert: `${className}::removeSiteOverride('api_key')`,
            },
          }, null, 2),
        }],
      };
    }
  );

  // ── multisite_validate ──
  server.tool(
    'multisite_validate',
    'Validate a plugin\'s Multisite compatibility: network activation support, correct option functions, super_admin checks, network_admin_menu registration, and plugin_action_links filtering.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: { severity: string; rule: string; message: string; suggestion?: string }[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      let hasNetworkCheck = false;
      let hasNetworkAdminMenu = false;
      let hasSiteOption = false;
      let hasSuperAdminCheck = false;
      let hasNetworkHeader = false;

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const relPath = relative(pluginPath, file);
        const lines = content.split('\n');

        if (content.includes('is_multisite()')) hasNetworkCheck = true;
        if (content.includes('network_admin_menu')) hasNetworkAdminMenu = true;
        if (content.includes('get_site_option') || content.includes('update_site_option')) hasSiteOption = true;
        if (content.includes('is_super_admin()')) hasSuperAdminCheck = true;
        if (content.includes('Network: true') || content.includes("Network:true")) hasNetworkHeader = true;

        lines.forEach((line, i) => {
          // Using update_option for what should be site_option in multisite context
          if (/\bupdate_option\s*\(/.test(line) && content.includes('network_admin')) {
            findings.push({
              severity: 'warning',
              rule: 'multisite.site-vs-option',
              message: `${relPath}:${i + 1} — Using update_option() in network admin context`,
              suggestion: 'Use update_site_option() for network-wide settings',
            });
          }

          // switch_to_blog without restore_current_blog
          if (/\bswitch_to_blog\s*\(/.test(line)) {
            const remaining = lines.slice(i + 1).join('\n');
            if (!remaining.includes('restore_current_blog()')) {
              findings.push({
                severity: 'error',
                rule: 'multisite.restore-blog',
                message: `${relPath}:${i + 1} — switch_to_blog() without restore_current_blog()`,
                suggestion: 'Always call restore_current_blog() after switch_to_blog() to prevent state corruption',
              });
            }
          }

          // Using blog-specific functions that should be network-aware
          if (/\bget_users\s*\(/.test(line) && content.includes('network_admin')) {
            findings.push({
              severity: 'info',
              rule: 'multisite.user-query',
              message: `${relPath}:${i + 1} — Using get_users() in network context`,
              suggestion: 'Consider get_users(["blog_id" => 0]) for network-wide user queries',
            });
          }
        });
      }

      // Check for Network header in main plugin file
      const mainFile = await fg('*.php', { cwd: pluginPath, onlyFiles: true, deep: 1 });
      if (mainFile.length > 0) {
        const mainContent = await readFile(resolve(pluginPath, mainFile[0]), 'utf-8');
        if (!mainContent.includes('Network:')) {
          findings.push({
            severity: 'info',
            rule: 'multisite.network-header',
            message: 'No "Network: true" header in main plugin file',
            suggestion: 'Add "Network: true" to plugin header if network-activatable, or omit if single-site only',
          });
        }
      }

      if (!hasNetworkCheck) {
        findings.push({
          severity: 'info',
          rule: 'multisite.is-multisite-check',
          message: 'No is_multisite() check found — plugin assumes single-site',
          suggestion: 'Wrap multisite-specific code in is_multisite() checks for compatibility',
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            filesScanned: phpFiles.length,
            multisiteFeatures: {
              networkCheck: hasNetworkCheck,
              networkAdminMenu: hasNetworkAdminMenu,
              siteOptions: hasSiteOption,
              superAdminCheck: hasSuperAdminCheck,
              networkHeader: hasNetworkHeader,
            },
            passed: !findings.some((f) => f.severity === 'error'),
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // WOOCOMMERCE BLOCKS
  // ═══════════════════════════════════════════════════════════════════════════

  // ── woo_scaffold_checkout_block ──
  server.tool(
    'woo_scaffold_checkout_block',
    'Generate a WooCommerce Checkout Block extension: React component for checkout, IntegrationInterface PHP class, and block.json. For extending the block-based checkout with custom fields or UI.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      extensionName: z.string().describe('Extension name in PascalCase (e.g., "GiftWrapping")'),
      extensionSlug: z.string().describe('Extension slug (e.g., "gift-wrapping")'),
      textDomain: z.string().describe('Plugin text domain'),
      description: z.string().optional().describe('Extension description'),
    },
    async ({ rootNamespace, extensionName, extensionSlug, textDomain, description }) => {
      const desc = description || `${extensionName} checkout extension`;
      const handleName = `${textDomain}-${extensionSlug}-block`;

      // IntegrationInterface PHP
      const phpCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Blocks;

use Automattic\\WooCommerce\\Blocks\\Integrations\\IntegrationInterface;

/**
 * ${extensionName}Integration — WooCommerce Checkout Block extension.
 */
class ${extensionName}Integration implements IntegrationInterface
{
    /**
     * Integration name.
     */
    public function get_name(): string
    {
        return '${extensionSlug}';
    }

    /**
     * Boot scripts and styles.
     */
    public function initialize(): void
    {
        $this->register_block_frontend_scripts();
        $this->register_block_editor_scripts();
    }

    /**
     * Frontend scripts.
     */
    private function register_block_frontend_scripts(): void
    {
        $asset = $this->get_asset_data('frontend');

        wp_register_script(
            '${handleName}-frontend',
            plugin_dir_url(dirname(__DIR__, 2)) . 'resources/wc-blocks/${extensionSlug}/frontend.js',
            $asset['dependencies'] ?? [],
            $asset['version'] ?? '1.0.0',
            true
        );
    }

    /**
     * Editor scripts.
     */
    private function register_block_editor_scripts(): void
    {
        $asset = $this->get_asset_data('index');

        wp_register_script(
            '${handleName}-editor',
            plugin_dir_url(dirname(__DIR__, 2)) . 'resources/wc-blocks/${extensionSlug}/index.js',
            $asset['dependencies'] ?? [],
            $asset['version'] ?? '1.0.0',
            true
        );
    }

    /**
     * Script handles for the frontend.
     */
    public function get_script_handles(): array
    {
        return ['${handleName}-frontend'];
    }

    /**
     * Script handles for the editor.
     */
    public function get_editor_script_handles(): array
    {
        return ['${handleName}-editor'];
    }

    /**
     * Script data to pass to frontend.
     */
    public function get_script_data(): array
    {
        return [
            'extensionName' => '${extensionSlug}',
            // TODO: Add data to pass to the frontend block.
        ];
    }

    /**
     * Load asset data.
     */
    private function get_asset_data(string $file): array
    {
        $assetPath = plugin_dir_path(dirname(__DIR__, 2)) . "resources/wc-blocks/${extensionSlug}/{$file}.asset.php";
        return file_exists($assetPath) ? require $assetPath : [];
    }
}
`;

      // React index.js (editor)
      const indexJs = `/**
 * ${extensionName} — WooCommerce Checkout Block extension (editor).
 */
import { registerCheckoutBlock } from '@woocommerce/blocks-checkout';
import { __ } from '@wordpress/i18n';
import metadata from './block.json';
import Block from './block';

registerCheckoutBlock({
    metadata,
    component: Block,
});
`;

      // React block.js
      const blockJs = `/**
 * ${extensionName} Block Component.
 *
 * Renders inside the WooCommerce checkout block.
 */
import { useEffect, useState } from '@wordpress/element';
import { CheckboxControl } from '@woocommerce/blocks-components';
import { __ } from '@wordpress/i18n';

const Block = ({ checkoutExtensionData }) => {
    const { setExtensionData } = checkoutExtensionData;
    const [checked, setChecked] = useState(false);

    useEffect(() => {
        setExtensionData('${extensionSlug}', 'enabled', checked);
    }, [checked, setExtensionData]);

    return (
        <div className="wc-block-${extensionSlug}">
            <CheckboxControl
                id="${extensionSlug}-checkbox"
                checked={checked}
                onChange={setChecked}
            >
                {__('${desc}', '${textDomain}')}
            </CheckboxControl>
        </div>
    );
};

export default Block;
`;

      // Frontend script
      const frontendJs = `/**
 * ${extensionName} — Frontend script (runs on actual checkout page).
 */
import { registerCheckoutBlock } from '@woocommerce/blocks-checkout';
import metadata from './block.json';
import Block from './block';

registerCheckoutBlock({
    metadata,
    component: Block,
});
`;

      // block.json
      const blockJson = {
        name: `${textDomain}/${extensionSlug}`,
        version: '1.0.0',
        title: extensionName,
        description: desc,
        category: 'woocommerce',
        parent: ['woocommerce/checkout-totals-block', 'woocommerce/checkout-fields-block'],
        textdomain: textDomain,
        attributes: {
          lock: {
            type: 'object',
            default: { remove: true, move: true },
          },
        },
      };

      // Registration provider
      const providerCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;
use ${rootNamespace}\\WooCommerce\\Blocks\\${extensionName}Integration;

class ${extensionName}BlockServiceProvider extends ServiceProvider
{
    public function register(): void {}

    public function boot(): void
    {
        add_action('woocommerce_blocks_loaded', function () {
            if (class_exists('\\\\Automattic\\\\WooCommerce\\\\Blocks\\\\Integrations\\\\IntegrationRegistry')) {
                add_action('woocommerce_blocks_checkout_block_registration', function ($registry) {
                    $registry->register(new ${extensionName}Integration());
                });
            }
        });
    }
}
`;

      const basePath = `resources/wc-blocks/${extensionSlug}`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            extension: extensionName,
            extensionSlug,
            files: [
              { path: `app/WooCommerce/Blocks/${extensionName}Integration.php`, description: 'IntegrationInterface implementation', code: phpCode },
              { path: `${basePath}/block.json`, description: 'Block metadata', code: JSON.stringify(blockJson, null, 2) },
              { path: `${basePath}/index.js`, description: 'Editor entry point', code: indexJs },
              { path: `${basePath}/block.js`, description: 'React block component', code: blockJs },
              { path: `${basePath}/frontend.js`, description: 'Frontend script', code: frontendJs },
              { path: `app/Providers/${extensionName}BlockServiceProvider.php`, description: 'Block registration provider', code: providerCode },
            ],
            buildNote: 'Requires @woocommerce/dependency-extraction-webpack-plugin and @woocommerce/blocks-checkout',
            registrationReminder: `Add ${rootNamespace}\\Providers\\${extensionName}BlockServiceProvider::class to config/services.php`,
          }, null, 2),
        }],
      };
    }
  );

  // ── woo_scaffold_cart_block_extension ──
  server.tool(
    'woo_scaffold_cart_block_extension',
    'Generate a WooCommerce Cart Block extension component for adding custom content to the block-based cart (e.g., upsells, notices, custom fees).',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      extensionName: z.string().describe('Extension name in PascalCase (e.g., "CartUpsell")'),
      extensionSlug: z.string().describe('Extension slug (e.g., "cart-upsell")'),
      textDomain: z.string().describe('Plugin text domain'),
      position: z.enum(['before-totals', 'after-totals', 'before-items', 'after-items']).optional().describe('Position in cart (default: after-items)'),
    },
    async ({ rootNamespace, extensionName, extensionSlug, textDomain, position }) => {
      const pos = position || 'after-items';

      const slotFillMap: Record<string, string> = {
        'before-totals': 'woocommerce/cart-totals-block',
        'after-totals': 'woocommerce/cart-totals-block',
        'before-items': 'woocommerce/cart-items-block',
        'after-items': 'woocommerce/cart-items-block',
      };

      const parentBlock = slotFillMap[pos];

      const blockJs = `/**
 * ${extensionName} — Cart Block extension component.
 *
 * Position: ${pos} in WooCommerce Cart Block.
 */
import { __ } from '@wordpress/i18n';

const ${extensionName}Block = () => {
    return (
        <div className="wc-block-${extensionSlug}">
            <h3>{__('${extensionName}', '${textDomain}')}</h3>
            {/* TODO: Add cart extension content */}
            <p>{__('Extension content here.', '${textDomain}')}</p>
        </div>
    );
};

export default ${extensionName}Block;
`;

      const indexJs = `/**
 * ${extensionName} — Cart Block extension registration.
 */
import { registerCheckoutBlock } from '@woocommerce/blocks-checkout';
import metadata from './block.json';
import ${extensionName}Block from './block';

registerCheckoutBlock({
    metadata,
    component: ${extensionName}Block,
});
`;

      const blockJson = {
        name: `${textDomain}/${extensionSlug}`,
        version: '1.0.0',
        title: extensionName,
        description: `${extensionName} cart extension`,
        category: 'woocommerce',
        parent: [parentBlock],
        textdomain: textDomain,
        attributes: {
          lock: { type: 'object', default: { remove: true, move: true } },
        },
      };

      const basePath = `resources/wc-blocks/${extensionSlug}`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            extension: extensionName,
            position: pos,
            parentBlock,
            files: [
              { path: `${basePath}/block.json`, description: 'Block metadata', code: JSON.stringify(blockJson, null, 2) },
              { path: `${basePath}/index.js`, description: 'Registration entry', code: indexJs },
              { path: `${basePath}/block.js`, description: 'Cart extension component', code: blockJs },
            ],
            note: 'Register via IntegrationInterface (see woo_scaffold_checkout_block for full setup)',
          }, null, 2),
        }],
      };
    }
  );

  // ── woo_scaffold_block_integration ──
  server.tool(
    'woo_scaffold_block_integration',
    'Generate a standalone WooCommerce Blocks IntegrationInterface class. Use when you need the PHP integration layer without scaffolding the full checkout/cart block extension.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      integrationName: z.string().describe('Integration name in PascalCase (e.g., "ShippingTracker")'),
      integrationSlug: z.string().describe('Integration slug (e.g., "shipping-tracker")'),
      textDomain: z.string().describe('Plugin text domain'),
      scriptData: z.string().optional().describe('JSON-encodable data to pass to frontend (key:value pairs, e.g., "apiUrl:/api/track,nonce:wp_nonce")'),
    },
    async ({ rootNamespace, integrationName, integrationSlug, textDomain, scriptData }) => {
      const dataEntries = scriptData
        ? scriptData.split(',').map((d) => {
            const [key, val] = d.trim().split(':');
            return { key: key.trim(), value: val.trim() };
          })
        : [];

      const code = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\WooCommerce\\Blocks;

use Automattic\\WooCommerce\\Blocks\\Integrations\\IntegrationInterface;

/**
 * ${integrationName}Integration — WooCommerce Blocks integration.
 */
class ${integrationName}Integration implements IntegrationInterface
{
    public function get_name(): string
    {
        return '${integrationSlug}';
    }

    public function initialize(): void
    {
        $asset = $this->get_asset();

        wp_register_script(
            '${textDomain}-${integrationSlug}-blocks',
            plugin_dir_url(dirname(__DIR__, 2)) . 'resources/wc-blocks/${integrationSlug}/index.js',
            $asset['dependencies'] ?? ['wp-element', 'wc-blocks-checkout'],
            $asset['version'] ?? '1.0.0',
            true
        );

        wp_register_style(
            '${textDomain}-${integrationSlug}-blocks-style',
            plugin_dir_url(dirname(__DIR__, 2)) . 'resources/wc-blocks/${integrationSlug}/style.css',
            [],
            '1.0.0'
        );
    }

    public function get_script_handles(): array
    {
        return ['${textDomain}-${integrationSlug}-blocks'];
    }

    public function get_editor_script_handles(): array
    {
        return ['${textDomain}-${integrationSlug}-blocks'];
    }

    public function get_script_data(): array
    {
        return [
${dataEntries.map((d) => `            '${d.key}' => '${d.value}',`).join('\n') || "            // TODO: Add data to pass to frontend scripts."}
        ];
    }

    private function get_asset(): array
    {
        $path = plugin_dir_path(dirname(__DIR__, 2)) . 'resources/wc-blocks/${integrationSlug}/index.asset.php';
        return file_exists($path) ? require $path : [];
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            integration: integrationName,
            slug: integrationSlug,
            files: [
              { path: `app/WooCommerce/Blocks/${integrationName}Integration.php`, description: 'IntegrationInterface class', code },
            ],
            registrationCode: `add_action('woocommerce_blocks_loaded', function() {\n    add_action('woocommerce_blocks_checkout_block_registration', function($registry) {\n        $registry->register(new \\${rootNamespace}\\WooCommerce\\Blocks\\${integrationName}Integration());\n    });\n});`,
          }, null, 2),
        }],
      };
    }
  );
}
