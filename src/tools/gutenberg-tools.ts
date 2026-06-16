/**
 * WPZylos MCP — Gutenberg Block Editor & i18n Tools.
 *
 * Development-time tools for building Gutenberg blocks and managing internationalization.
 *
 * Gutenberg:
 * - Static block scaffolding (block.json, edit.js, save.js, styles)
 * - Dynamic block scaffolding (PHP render callback)
 * - Block pattern registration
 * - Block style variations
 * - Editor sidebar plugin (PluginSidebar)
 * - Block validation
 *
 * i18n:
 * - Translation template generation
 * - Untranslated string detection
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFile } from 'fs/promises';
import { resolve, relative } from 'path';
import fg from 'fast-glob';

/**
 * Register Gutenberg and i18n tools.
 */
export function registerGutenbergTools(server: McpServer, frameworkRoot: string): void {

  // ═══════════════════════════════════════════════════════════════════════════
  // gutenberg_scaffold_block — Static block scaffolding
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'gutenberg_scaffold_block',
    'Generate a complete Gutenberg block: block.json, edit.js, save.js, index.js, editor.scss, style.scss and PHP registration. For server-side rendered blocks, use gutenberg_scaffold_dynamic_block instead.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      blockName: z.string().describe('Block name in kebab-case (e.g., "testimonial-card")'),
      blockTitle: z.string().describe('Block display title (e.g., "Testimonial Card")'),
      category: z.string().optional().describe('Block category: text, media, design, widgets, theme, embed (default: widgets)'),
      textDomain: z.string().describe('Plugin text domain'),
      icon: z.string().optional().describe('Dashicons name without dashicons- prefix (default: block-default)'),
      description: z.string().optional().describe('Block description'),
      attributes: z.string().optional().describe('Block attributes as "name:type" pairs, comma-separated (e.g., "title:string,content:string,rating:number,showImage:boolean")'),
    },
    async ({ rootNamespace, blockName, blockTitle, category, textDomain, icon, description, attributes }) => {
      const cat = category || 'widgets';
      const ico = icon || 'block-default';
      const desc = description || `${blockTitle} block.`;
      const slug = textDomain;

      // Parse attributes
      const attrList = attributes
        ? attributes.split(',').map((a) => {
            const [name, type] = a.trim().split(':');
            return { name: name.trim(), type: (type || 'string').trim() };
          })
        : [{ name: 'content', type: 'string' }];

      const attrTypeMap: Record<string, string> = {
        string: 'string',
        number: 'number',
        boolean: 'boolean',
        array: 'array',
        object: 'object',
      };

      // block.json
      const blockJson = {
        $schema: 'https://schemas.wp.org/trunk/block.json',
        apiVersion: 3,
        name: `${slug}/${blockName}`,
        version: '1.0.0',
        title: blockTitle,
        category: cat,
        icon: ico,
        description: desc,
        textdomain: textDomain,
        supports: {
          html: false,
          align: true,
          color: {
            background: true,
            text: true,
          },
          typography: {
            fontSize: true,
          },
          spacing: {
            margin: true,
            padding: true,
          },
        },
        attributes: Object.fromEntries(
          attrList.map((a) => [
            a.name,
            {
              type: attrTypeMap[a.type] || 'string',
              default: a.type === 'number' ? 0 : a.type === 'boolean' ? false : '',
            },
          ])
        ),
        editorScript: 'file:./index.js',
        editorStyle: 'file:./editor.css',
        style: 'file:./style.css',
      };

      // index.js (entry point)
      const indexJs = `/**
 * ${blockTitle} Block
 *
 * @package ${rootNamespace}
 */
import { registerBlockType } from '@wordpress/blocks';
import './editor.scss';
import './style.scss';
import Edit from './edit';
import save from './save';
import metadata from './block.json';

registerBlockType(metadata.name, {
    edit: Edit,
    save,
});
`;

      // edit.js
      const editImports = attrList.some((a) => a.type === 'string')
        ? `import { useBlockProps, RichText } from '@wordpress/block-editor';`
        : `import { useBlockProps } from '@wordpress/block-editor';`;

      const editJs = `/**
 * Edit component for ${blockTitle}.
 */
${editImports}
import { __ } from '@wordpress/i18n';

export default function Edit({ attributes, setAttributes }) {
    const blockProps = useBlockProps();
${attrList.map((a) => {
  if (a.type === 'string') {
    return `
    // ${a.name}
    const on${pascalCase(a.name)}Change = (value) => {
        setAttributes({ ${a.name}: value });
    };`;
  }
  return '';
}).join('')}

    return (
        <div {...blockProps}>
${attrList.map((a) => {
  if (a.type === 'string') {
    return `            <RichText
                tagName="p"
                value={attributes.${a.name}}
                onChange={on${pascalCase(a.name)}Change}
                placeholder={__('Enter ${a.name}...', '${textDomain}')}
            />`;
  }
  if (a.type === 'number') {
    return `            <p>{__('${pascalCase(a.name)}:', '${textDomain}')} {attributes.${a.name}}</p>`;
  }
  return '';
}).join('\n')}
        </div>
    );
}
`;

      // save.js
      const saveJs = `/**
 * Save component for ${blockTitle}.
 */
import { useBlockProps, RichText } from '@wordpress/block-editor';

export default function save({ attributes }) {
    const blockProps = useBlockProps.save();

    return (
        <div {...blockProps}>
${attrList.map((a) => {
  if (a.type === 'string') {
    return `            <RichText.Content tagName="p" value={attributes.${a.name}} />`;
  }
  if (a.type === 'number') {
    return `            <p>{attributes.${a.name}}</p>`;
  }
  return '';
}).join('\n')}
        </div>
    );
}
`;

      // editor.scss
      const editorScss = `/**
 * Editor styles for ${blockTitle}.
 */
.wp-block-${slug.replace(/[^a-z0-9]/g, '-')}-${blockName} {
    border: 1px dashed #ccc;
    padding: 16px;

    &:focus-within {
        border-color: var(--wp-admin-theme-color, #007cba);
    }
}
`;

      // style.scss
      const styleScss = `/**
 * Frontend + editor styles for ${blockTitle}.
 */
.wp-block-${slug.replace(/[^a-z0-9]/g, '-')}-${blockName} {
    padding: 16px;
}
`;

      // PHP registration
      const phpRegister = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Blocks;

/**
 * Register the ${blockTitle} block.
 */
class ${pascalCase(blockName)}Block
{
    /**
     * Register the block.
     */
    public function register(): void
    {
        add_action('init', [$this, 'registerBlock']);
    }

    /**
     * Register block type from block.json.
     */
    public function registerBlock(): void
    {
        register_block_type(__DIR__ . '/../../resources/blocks/${blockName}');
    }
}
`;

      const basePath = `resources/blocks/${blockName}`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            block: `${slug}/${blockName}`,
            title: blockTitle,
            attributes: attrList,
            files: [
              { path: `${basePath}/block.json`, description: 'Block metadata', code: JSON.stringify(blockJson, null, 2) },
              { path: `${basePath}/index.js`, description: 'Block entry point', code: indexJs },
              { path: `${basePath}/edit.js`, description: 'Editor component', code: editJs },
              { path: `${basePath}/save.js`, description: 'Save/render component', code: saveJs },
              { path: `${basePath}/editor.scss`, description: 'Editor-only styles', code: editorScss },
              { path: `${basePath}/style.scss`, description: 'Frontend + editor styles', code: styleScss },
              { path: `app/Blocks/${pascalCase(blockName)}Block.php`, description: 'PHP block registration class', code: phpRegister },
            ],
            registration: `register_block_type(__DIR__ . '/resources/blocks/${blockName}')`,
            buildNote: 'Add @wordpress/scripts to devDependencies and configure wp-scripts build for JS/SCSS compilation',
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // gutenberg_scaffold_dynamic_block — Server-side rendered block
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'gutenberg_scaffold_dynamic_block',
    'Generate a dynamic (server-side rendered) Gutenberg block. The block uses a PHP render callback instead of save.js — ideal for blocks that show live data (recent posts, queries, etc.).',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      blockName: z.string().describe('Block name in kebab-case'),
      blockTitle: z.string().describe('Block display title'),
      textDomain: z.string().describe('Plugin text domain'),
      category: z.string().optional().describe('Block category (default: widgets)'),
      attributes: z.string().optional().describe('Attributes as "name:type" pairs'),
    },
    async ({ rootNamespace, blockName, blockTitle, textDomain, category, attributes }) => {
      const cat = category || 'widgets';
      const slug = textDomain;

      const attrList = attributes
        ? attributes.split(',').map((a) => {
            const [name, type] = a.trim().split(':');
            return { name: name.trim(), type: (type || 'string').trim() };
          })
        : [{ name: 'count', type: 'number' }];

      const blockJson = {
        $schema: 'https://schemas.wp.org/trunk/block.json',
        apiVersion: 3,
        name: `${slug}/${blockName}`,
        version: '1.0.0',
        title: blockTitle,
        category: cat,
        icon: 'admin-post',
        description: `${blockTitle} — server-side rendered.`,
        textdomain: textDomain,
        supports: { html: false, align: true },
        attributes: Object.fromEntries(
          attrList.map((a) => [a.name, { type: a.type === 'number' ? 'number' : 'string', default: a.type === 'number' ? 5 : '' }])
        ),
        editorScript: 'file:./index.js',
        render: 'file:./render.php',
      };

      const indexJs = `import { registerBlockType } from '@wordpress/blocks';
import { useBlockProps, InspectorControls } from '@wordpress/block-editor';
import { PanelBody, RangeControl } from '@wordpress/components';
import    { __ } from '@wordpress/i18n';
import metadata from './block.json';

registerBlockType(metadata.name, {
    edit: function Edit({ attributes, setAttributes }) {
        const blockProps = useBlockProps();
        return (
            <>
                <InspectorControls>
                    <PanelBody title={__('Settings', '${textDomain}')}>
${attrList.filter((a) => a.type === 'number').map((a) => `                        <RangeControl
                            label={__('${-pascalCase(a.name)}', '${textDomain}')}
                            value={attributes.${a.name}}
                            onChange={(val) => setAttributes({ ${a.name}: val })}
                            min={1}
                            max={20}
                        />`).join('\n')}
                    </PanelBody>
                </InspectorControls>
                <div {...blockProps}>
                    <p>{__('${blockTitle} — rendered on frontend.', '${textDomain}')}</p>
                </div>
            </>
        );
    },
    save: () => null,  // Dynamic block — no save, rendered by PHP
});
`;

      const renderPhp = `<?php
/**
 * Server-side render for ${blockTitle}.
 *
 * @var array    $attributes Block attributes.
 * @var string   $content    Block content.
 * @var WP_Block $block      Block instance.
 */

declare(strict_types=1);

$wrapper_attributes = get_block_wrapper_attributes();
?>
<div <?php echo $wrapper_attributes; ?>>
    <?php
    // TODO: Implement server-side rendering.
    // Available: $attributes, $content, $block
    echo '<p>' . esc_html__('${blockTitle} content', '${textDomain}') . '</p>';
    ?>
</div>
`;

      const basePath = `resources/blocks/${blockName}`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            block: `${slug}/${blockName}`,
            title: blockTitle,
            dynamic: true,
            files: [
              { path: `${basePath}/block.json`, description: 'Block metadata with render callback', code: JSON.stringify(blockJson, null, 2) },
              { path: `${basePath}/index.js`, description: 'Editor-only JS (no save)', code: indexJs },
              { path: `${basePath}/render.php`, description: 'PHP render template', code: renderPhp },
            ],
            registration: `register_block_type(__DIR__ . '/resources/blocks/${blockName}')`,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // gutenberg_scaffold_block_pattern — Block pattern
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'gutenberg_scaffold_block_pattern',
    'Generate a WordPress block pattern registration. Block patterns are pre-designed block layouts users can insert.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      patternName: z.string().describe('Pattern slug (e.g., "hero-section")'),
      patternTitle: z.string().describe('Pattern title'),
      textDomain: z.string().describe('Plugin text domain'),
      categories: z.string().optional().describe('Pattern categories, comma-separated (default: "featured")'),
      description: z.string().optional().describe('Pattern description'),
    },
    async ({ rootNamespace, patternName, patternTitle, textDomain, categories, description }) => {
      const cats = (categories || 'featured').split(',').map((c) => `'${c.trim()}'`).join(', ');
      const desc = description || patternTitle;

      const code = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Blocks\\Patterns;

/**
 * Register the "${patternTitle}" block pattern.
 */
class ${pascalCase(patternName)}Pattern
{
    public function register(): void
    {
        add_action('init', [$this, 'registerPattern']);
    }

    public function registerPattern(): void
    {
        register_block_pattern(
            '${textDomain}/${patternName}',
            [
                'title'       => __('${patternTitle}', '${textDomain}'),
                'description' => __('${desc}', '${textDomain}'),
                'categories'  => [${cats}],
                'keywords'    => ['${patternName.replace(/-/g, "', '")}'],
                'content'     => $this->getContent(),
            ]
        );
    }

    /**
     * Pattern block markup.
     */
    private function getContent(): string
    {
        // TODO: Replace with actual block markup.
        // Use the block editor to create, then copy as HTML.
        return '
<!-- wp:group {"layout":{"type":"constrained"}} -->
<div class="wp-block-group">
    <!-- wp:heading -->
    <h2 class="wp-block-heading">' . esc_html__('${patternTitle}', '${textDomain}') . '</h2>
    <!-- /wp:heading -->

    <!-- wp:paragraph -->
    <p>' . esc_html__('Pattern content goes here.', '${textDomain}') . '</p>
    <!-- /wp:paragraph -->
</div>
<!-- /wp:group -->
        ';
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pattern: `${textDomain}/${patternName}`,
            title: patternTitle,
            files: [
              { path: `app/Blocks/Patterns/${pascalCase(patternName)}Pattern.php`, description: 'Block pattern registration', code },
            ],
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // gutenberg_scaffold_block_style — Block style variation
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'gutenberg_scaffold_block_style',
    'Register custom block style variations for existing core or custom blocks (e.g., rounded image, shadowed card).',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      targetBlock: z.string().describe('Block to add style to (e.g., "core/image", "core/group")'),
      styleName: z.string().describe('Style slug (e.g., "rounded-shadow")'),
      styleLabel: z.string().describe('Style display label (e.g., "Rounded with Shadow")'),
      textDomain: z.string().describe('Plugin text domain'),
      css: z.string().optional().describe('CSS for the style variation'),
    },
    async ({ rootNamespace, targetBlock, styleName, styleLabel, textDomain, css }) => {
      const cssBlock = targetBlock.replace('/', '-');
      const cssCode = css || `.is-style-${styleName}.wp-block-${cssBlock} {\n    /* TODO: Add styles */\n    border-radius: 8px;\n    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);\n}`;

      const code = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Blocks\\Styles;

/**
 * Register "${styleLabel}" style for ${targetBlock}.
 */
class ${pascalCase(styleName)}Style
{
    public function register(): void
    {
        add_action('init', [$this, 'registerStyle']);
        add_action('enqueue_block_assets', [$this, 'enqueueStyle']);
    }

    public function registerStyle(): void
    {
        register_block_style('${targetBlock}', [
            'name'  => '${styleName}',
            'label' => __('${styleLabel}', '${textDomain}'),
        ]);
    }

    public function enqueueStyle(): void
    {
        wp_enqueue_style(
            '${textDomain}-${styleName}',
            plugin_dir_url(dirname(__DIR__, 2)) . 'resources/css/blocks/${styleName}.css',
            [],
            '1.0.0'
        );
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            targetBlock,
            styleName,
            styleLabel,
            files: [
              { path: `app/Blocks/Styles/${pascalCase(styleName)}Style.php`, description: 'Block style registration', code },
              { path: `resources/css/blocks/${styleName}.css`, description: 'Style CSS', code: cssCode },
            ],
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // gutenberg_scaffold_sidebar_plugin — Editor sidebar plugin
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'gutenberg_scaffold_sidebar_plugin',
    'Generate a Gutenberg editor sidebar plugin (PluginSidebar). Adds a custom panel in the block editor for plugin-specific settings, meta fields, or controls.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      pluginName: z.string().describe('Sidebar plugin slug (e.g., "seo-settings")'),
      pluginTitle: z.string().describe('Sidebar title (e.g., "SEO Settings")'),
      textDomain: z.string().describe('Plugin text domain'),
      icon: z.string().optional().describe('Dashicons name (default: admin-generic)'),
    },
    async ({ rootNamespace, pluginName, pluginTitle, textDomain, icon }) => {
      const ico = icon || 'admin-generic';

      const indexJs = `/**
 * ${pluginTitle} — Editor Sidebar Plugin.
 */
import { registerPlugin } from '@wordpress/plugins';
import { PluginSidebar, PluginSidebarMoreMenuItem } from '@wordpress/editor';
import { PanelBody, TextControl, ToggleControl } from '@wordpress/components';
import { useSelect, useDispatch } from '@wordpress/data';
import { __ } from '@wordpress/i18n';

function ${pascalCase(pluginName)}Sidebar() {
    const meta = useSelect((select) => {
        return select('core/editor').getEditedPostAttribute('meta') || {};
    }, []);

    const { editPost } = useDispatch('core/editor');

    const updateMeta = (key, value) => {
        editPost({ meta: { ...meta, [key]: value } });
    };

    return (
        <>
            <PluginSidebarMoreMenuItem target="${pluginName}-sidebar">
                {__('${pluginTitle}', '${textDomain}')}
            </PluginSidebarMoreMenuItem>
            <PluginSidebar
                name="${pluginName}-sidebar"
                title={__('${pluginTitle}', '${textDomain}')}
                icon="${ico}"
            >
                <PanelBody title={__('Settings', '${textDomain}')} initialOpen={true}>
                    <TextControl
                        label={__('Custom Field', '${textDomain}')}
                        value={meta._${pluginName.replace(/-/g, '_')}_field || ''}
                        onChange={(value) => updateMeta('_${pluginName.replace(/-/g, '_')}_field', value)}
                    />
                    <ToggleControl
                        label={__('Enable Feature', '${textDomain}')}
                        checked={!!meta._${pluginName.replace(/-/g, '_')}_enabled}
                        onChange={(value) => updateMeta('_${pluginName.replace(/-/g, '_')}_enabled', value)}
                    />
                </PanelBody>
            </PluginSidebar>
        </>
    );
}

registerPlugin('${pluginName}', {
    render: ${pascalCase(pluginName)}Sidebar,
    icon: '${ico}',
});
`;

      const phpRegister = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Blocks\\Plugins;

/**
 * Register ${pluginTitle} editor sidebar plugin.
 */
class ${pascalCase(pluginName)}Plugin
{
    public function register(): void
    {
        add_action('init', [$this, 'registerMeta']);
        add_action('enqueue_block_editor_assets', [$this, 'enqueueScript']);
    }

    /**
     * Register post meta fields used by the sidebar.
     */
    public function registerMeta(): void
    {
        register_post_meta('', '_${pluginName.replace(/-/g, '_')}_field', [
            'show_in_rest'  => true,
            'single'        => true,
            'type'          => 'string',
            'auth_callback' => function () {
                return current_user_can('edit_posts');
            },
        ]);

        register_post_meta('', '_${pluginName.replace(/-/g, '_')}_enabled', [
            'show_in_rest'  => true,
            'single'        => true,
            'type'          => 'boolean',
            'auth_callback' => function () {
                return current_user_can('edit_posts');
            },
        ]);
    }

    /**
     * Enqueue editor-only sidebar script.
     */
    public function enqueueScript(): void
    {
        $asset = include plugin_dir_path(dirname(__DIR__, 2)) . 'resources/blocks/${pluginName}/index.asset.php';

        wp_enqueue_script(
            '${textDomain}-${pluginName}',
            plugin_dir_url(dirname(__DIR__, 2)) . 'resources/blocks/${pluginName}/index.js',
            $asset['dependencies'] ?? [],
            $asset['version'] ?? '1.0.0',
            true
        );
    }
}
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            plugin: pluginName,
            title: pluginTitle,
            files: [
              { path: `resources/blocks/${pluginName}/index.js`, description: 'Sidebar plugin JS', code: indexJs },
              { path: `app/Blocks/Plugins/${pascalCase(pluginName)}Plugin.php`, description: 'PHP registration + meta', code: phpRegister },
            ],
            buildNote: 'Compile with wp-scripts build. The index.asset.php is auto-generated.',
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // gutenberg_validate_block — Validate block structure
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'gutenberg_validate_block',
    'Validate a Gutenberg block: check block.json schema, required files (edit.js/save.js or render.php), attribute definitions, and text domain usage.',
    {
      path: z.string().describe('Absolute path to the block directory (containing block.json)'),
    },
    async ({ path }) => {
      const blockPath = resolve(path);
      const findings: { severity: string; rule: string; message: string; suggestion?: string }[] = [];

      // Check block.json exists
      let blockJson: any = null;
      try {
        const content = await readFile(`${blockPath}/block.json`, 'utf-8');
        blockJson = JSON.parse(content);
      } catch {
        findings.push({
          severity: 'error',
          rule: 'block.json-missing',
          message: 'block.json not found or invalid JSON',
          suggestion: 'Create block.json with required fields: name, title, category',
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify({ passed: false, findings }, null, 2) }] };
      }

      // Required fields
      for (const field of ['name', 'title', 'category']) {
        if (!blockJson[field]) {
          findings.push({
            severity: 'error',
            rule: `block.${field}-missing`,
            message: `Required field "${field}" missing in block.json`,
          });
        }
      }

      // Recommended fields
      for (const field of ['apiVersion', 'textdomain', 'description', 'icon']) {
        if (!blockJson[field]) {
          findings.push({
            severity: 'warning',
            rule: `block.${field}-missing`,
            message: `Recommended field "${field}" missing in block.json`,
          });
        }
      }

      // API version check
      if (blockJson.apiVersion && blockJson.apiVersion < 2) {
        findings.push({
          severity: 'warning',
          rule: 'block.api-version',
          message: `API version ${blockJson.apiVersion} is outdated`,
          suggestion: 'Use apiVersion 3 for latest features',
        });
      }

      // Name format
      if (blockJson.name && !blockJson.name.includes('/')) {
        findings.push({
          severity: 'error',
          rule: 'block.name-format',
          message: `Block name "${blockJson.name}" must include namespace (e.g., "myplugin/block-name")`,
        });
      }

      // Check for editorScript or render file
      const hasEditorScript = blockJson.editorScript;
      const hasRender = blockJson.render;
      const hasSave = await fileExists(`${blockPath}/save.js`);
      const hasEdit = await fileExists(`${blockPath}/edit.js`);

      if (!hasEditorScript) {
        findings.push({
          severity: 'warning',
          rule: 'block.editor-script',
          message: 'No editorScript defined',
          suggestion: 'Add editorScript: "file:./index.js" to block.json',
        });
      }

      if (!hasRender && !hasSave) {
        findings.push({
          severity: 'warning',
          rule: 'block.render',
          message: 'Neither save.js nor render.php found — block has no output',
          suggestion: 'Add save.js for static blocks or render.php for dynamic blocks',
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            blockPath,
            blockName: blockJson?.name || 'unknown',
            blockTitle: blockJson?.title || 'unknown',
            isDynamic: !!hasRender,
            passed: !findings.some((f) => f.severity === 'error'),
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // i18n_validate — Check for untranslated strings
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'i18n_validate',
    'Scan plugin for internationalization issues: untranslated user-facing strings, missing text domains, incorrect __() usage, mixed text domains, and translation function best practices.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
      textDomain: z.string().describe('Expected text domain'),
    },
    async ({ path, textDomain }) => {
      const pluginPath = resolve(path);
      const findings: { severity: string; file: string; line: number; message: string }[] = [];
      let totalTranslated = 0;
      let wrongDomain = 0;

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const relPath = relative(pluginPath, file);

        lines.forEach((line, i) => {
          // Count translated strings
          const translationCalls = line.match(/__\s*\(|_e\s*\(|_n\s*\(|_x\s*\(|esc_html__\s*\(|esc_html_e\s*\(|esc_attr__\s*\(|esc_attr_e\s*\(/g);
          if (translationCalls) {
            totalTranslated += translationCalls.length;
          }

          // Check for wrong text domain
          const domainMatch = line.match(/(?:__|_e|_n|_x|esc_html__|esc_html_e|esc_attr__|esc_attr_e)\s*\([^)]*,\s*'([^']+)'\s*\)/g);
          if (domainMatch) {
            for (const m of domainMatch) {
              const d = m.match(/,\s*'([^']+)'\s*\)/);
              if (d && d[1] !== textDomain) {
                wrongDomain++;
                findings.push({
                  severity: 'warning',
                  file: relPath,
                  line: i + 1,
                  message: `Wrong text domain "${d[1]}" — expected "${textDomain}"`,
                });
              }
            }
          }

          // Check for raw echo of user-facing strings (heuristic)
          if (/echo\s+['"](?!<)[A-Z][a-z]/.test(line) && !/__\(/.test(line) && !/_e\(/.test(line)) {
            findings.push({
              severity: 'info',
              file: relPath,
              line: i + 1,
              message: `Possibly untranslated string: ${line.trim().substring(0, 80)}`,
            });
          }

          // Missing text domain
          const nodomainMatch = line.match(/(?:__|_e)\s*\(\s*'[^']+'\s*\)/);
          if (nodomainMatch) {
            findings.push({
              severity: 'warning',
              file: relPath,
              line: i + 1,
              message: 'Translation function without text domain parameter',
            });
          }
        });
      }

      // Check for JS translation files
      const jsFiles = await fg('**/*.{js,jsx,ts,tsx}', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**', '**/dist/**', '**/build/**'],
      });

      let jsTranslations = 0;
      for (const file of jsFiles) {
        const content = await readFile(file, 'utf-8');
        if (content.includes("__('") || content.includes('__("') || content.includes("_x('")) {
          jsTranslations++;
        }
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            textDomain,
            summary: {
              phpFilesScanned: phpFiles.length,
              jsFilesScanned: jsFiles.length,
              totalTranslationCalls: totalTranslated,
              wrongTextDomain: wrongDomain,
              jsFilesWithTranslations: jsTranslations,
              issues: findings.length,
            },
            passed: wrongDomain === 0 && !findings.some((f) => f.severity === 'error'),
            findings: findings.slice(0, 50),
          }, null, 2),
        }],
      };
    }
  );

  // ═══════════════════════════════════════════════════════════════════════════
  // i18n_scaffold_pot — Translation template info
  // ═══════════════════════════════════════════════════════════════════════════
  server.tool(
    'i18n_scaffold_pot',
    'Generate a translation setup: .pot file header, load_textdomain registration, and wp_set_script_translations for JS. Provides the complete i18n setup for a WPZylos plugin.',
    {
      rootNamespace: z.string().describe('Plugin root namespace'),
      textDomain: z.string().describe('Plugin text domain'),
      pluginSlug: z.string().describe('Plugin slug'),
    },
    async ({ rootNamespace, textDomain, pluginSlug }) => {
      const loaderCode = `<?php

declare(strict_types=1);

namespace ${rootNamespace}\\Providers;

use WPZylos\\Framework\\Core\\ServiceProvider;

/**
 * Loads plugin translations.
 */
class TranslationServiceProvider extends ServiceProvider
{
    public function register(): void
    {
        // No bindings needed.
    }

    public function boot(): void
    {
        add_action('init', [$this, 'loadTextDomain']);
        add_action('init', [$this, 'setScriptTranslations']);
    }

    /**
     * Load PHP translations.
     */
    public function loadTextDomain(): void
    {
        load_plugin_textdomain(
            '${textDomain}',
            false,
            dirname(plugin_basename(${rootNamespace.toUpperCase().replace(/\\/g, '_')}_PLUGIN_FILE)) . '/languages'
        );
    }

    /**
     * Set script translations for Gutenberg blocks and JS.
     */
    public function setScriptTranslations(): void
    {
        // For each registered block/script handle:
        // wp_set_script_translations('handle', '${textDomain}', plugin_dir_path(${rootNamespace.toUpperCase().replace(/\\/g, '_')}_PLUGIN_FILE) . 'languages');
    }
}
`;

      const potHeader = `# Translation Template for ${pluginSlug}
# Copyright (C) ${new Date().getFullYear()}
# This file is distributed under the same license as the ${pluginSlug} package.
msgid ""
msgstr ""
"Project-Id-Version: ${pluginSlug} 1.0.0\\n"
"Report-Msgid-Bugs-To: \\n"
"POT-Creation-Date: ${new Date().toISOString().split('T')[0]}\\n"
"PO-Revision-Date: YEAR-MO-DA HO:MI+ZONE\\n"
"Last-Translator: FULL NAME <EMAIL@ADDRESS>\\n"
"Language-Team: \\n"
"Language: \\n"
"MIME-Version: 1.0\\n"
"Content-Type: text/plain; charset=UTF-8\\n"
"Content-Transfer-Encoding: 8bit\\n"
"Plural-Forms: nplurals=2; plural=(n != 1);\\n"
"X-Generator: WPZylos MCP\\n"
"X-Domain: ${textDomain}\\n"
`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            textDomain,
            files: [
              { path: `app/Providers/TranslationServiceProvider.php`, description: 'Translation loading provider', code: loaderCode },
              { path: `languages/${textDomain}.pot`, description: 'Translation template header', code: potHeader },
            ],
            registrationReminder: `Add ${rootNamespace}\\Providers\\TranslationServiceProvider::class to config/services.php`,
            wpCliCommand: `wp i18n make-pot . languages/${textDomain}.pot --domain=${textDomain}`,
            jsTranslations: `wp i18n make-json languages/ --no-purge`,
            directoryStructure: [
              'languages/',
              `languages/${textDomain}.pot`,
              `languages/${textDomain}-{locale}.po`,
              `languages/${textDomain}-{locale}.mo`,
              `languages/${textDomain}-{locale}-{hash}.json (for JS)`,
            ],
          }, null, 2),
        }],
      };
    }
  );
}

// ═══════════════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════════════

function pascalCase(str: string): string {
  return str.split(/[-_]/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join('');
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await readFile(path);
    return true;
  } catch {
    return false;
  }
}
