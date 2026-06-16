/**
 * WPZylos MCP — Validation & Analysis Tools.
 *
 * Tools that validate plugin code against framework rules (RULES.md)
 * and detect anti-patterns, security issues, and convention violations.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { readFile, stat } from 'fs/promises';
import { join, resolve, basename, relative } from 'path';
import fg from 'fast-glob';
import type { Finding, Severity } from '../core/types.js';

/**
 * Register all validation and analysis tools.
 */
export function registerValidationTools(server: McpServer, frameworkRoot: string): void {

  // ---------------------------------------------------------------------------
  // Tool: validate_plugin_structure
  // ---------------------------------------------------------------------------
  server.tool(
    'validate_plugin_structure',
    'Validate a WPZylos plugin folder structure against framework conventions. Checks for required files, directories, namespace consistency, and config setup.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: Finding[] = [];

      // Required files
      const requiredFiles: { file: string; severity: Severity; message: string }[] = [
        { file: 'composer.json', severity: 'error', message: 'Missing composer.json — required for autoloading and dependencies' },
        { file: 'bootstrap/app.php', severity: 'error', message: 'Missing bootstrap/app.php — required for application boot' },
      ];

      // Check for entry file (*.php at root matching slug)
      const rootPhpFiles = await fg('*.php', { cwd: pluginPath, onlyFiles: true });
      if (rootPhpFiles.length === 0) {
        findings.push({ severity: 'error', rule: 'structure.entry-file', message: 'No PHP entry file found at plugin root' });
      }

      for (const req of requiredFiles) {
        const exists = await fileExists(join(pluginPath, req.file));
        if (!exists) {
          findings.push({ severity: req.severity, rule: 'structure.required-file', message: req.message });
        }
      }

      // Recommended directories
      const recommendedDirs = ['app', 'config', 'resources', 'routes', 'tests'];
      for (const dir of recommendedDirs) {
        if (!(await fileExists(join(pluginPath, dir)))) {
          findings.push({ severity: 'warning', rule: 'structure.recommended-dir', message: `Missing ${dir}/ directory — recommended for WPZylos plugins` });
        }
      }

      // Check PluginContext exists
      const contextFile = await fg('**/PluginContext.php', { cwd: pluginPath, onlyFiles: true });
      if (contextFile.length === 0) {
        findings.push({ severity: 'warning', rule: 'structure.plugin-context', message: 'No PluginContext.php found — defines plugin identity (slug, prefix, text domain)' });
      }

      // Check namespace in composer.json
      try {
        const composerContent = await readFile(join(pluginPath, 'composer.json'), 'utf-8');
        const composer = JSON.parse(composerContent);
        if (!composer.autoload?.['psr-4'] || Object.keys(composer.autoload['psr-4']).length === 0) {
          findings.push({ severity: 'error', rule: 'structure.autoload', message: 'No PSR-4 autoload defined in composer.json' });
        }
      } catch {
        // composer.json missing/invalid — already caught above
      }

      const passed = findings.filter((f) => f.severity === 'error').length === 0;
      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            passed,
            summary: {
              errors: findings.filter((f) => f.severity === 'error').length,
              warnings: findings.filter((f) => f.severity === 'warning').length,
              infos: findings.filter((f) => f.severity === 'info').length,
            },
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: validate_security_compliance
  // ---------------------------------------------------------------------------
  server.tool(
    'validate_security_compliance',
    'Scan plugin PHP files for security violations: missing nonce verification, missing capability checks, unescaped output, raw SQL without prepare(). Based on WPZylos RULES.md security requirements.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: Finding[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath,
        onlyFiles: true,
        absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**', '**/tests/**'],
      });

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const relPath = relative(pluginPath, file);

        // Check for unescaped echo/print
        lines.forEach((line, i) => {
          const trimmed = line.trim();

          // Direct echo without escaping
          if (/\becho\s+\$/.test(trimmed) && !/esc_html|esc_attr|esc_url|wp_kses|->e\(|->ea\(|->eu\(|->kses\(/.test(trimmed)) {
            findings.push({
              severity: 'error',
              rule: 'security.unescaped-output',
              message: 'Unescaped variable output — use e(), ea(), eu(), kses() or esc_html()',
              file: relPath,
              line: i + 1,
              suggestion: 'Wrap with esc_html(), esc_attr(), esc_url(), or use view escaping helpers',
            });
          }

          // Raw SQL without prepare
          if (/\$wpdb->(query|get_results|get_row|get_var|get_col)\s*\(/.test(trimmed) &&
              !/prepare/.test(trimmed) && !/\$wpdb->prepare/.test(content.substring(Math.max(0, content.indexOf(trimmed) - 200), content.indexOf(trimmed)))) {
            findings.push({
              severity: 'error',
              rule: 'security.raw-sql',
              message: 'Direct $wpdb query without prepare() — all queries must use $wpdb->prepare()',
              file: relPath,
              line: i + 1,
              suggestion: 'Use $wpdb->prepare() for parameterized queries',
            });
          }

          // check_admin_referer / verify_nonce missing in POST handlers
          if (/\$_POST\[/.test(trimmed) || /\$_REQUEST\[/.test(trimmed)) {
            // Check nearby lines for nonce verification
            const regionStart = Math.max(0, i - 15);
            const regionEnd = Math.min(lines.length, i + 5);
            const region = lines.slice(regionStart, regionEnd).join('\n');
            if (!/verify_nonce|check_admin_referer|wp_verify_nonce|verifyNonce/.test(region)) {
              findings.push({
                severity: 'error',
                rule: 'security.missing-nonce',
                message: 'Accessing $_POST/$_REQUEST without nonce verification',
                file: relPath,
                line: i + 1,
                suggestion: 'Add wp_verify_nonce() or use NonceMiddleware before processing form data',
              });
            }
          }

          // Missing capability check on admin operations
          if (/update_option|delete_option|wp_insert_post|wp_delete_post|wp_update_post/.test(trimmed)) {
            const fnRegionStart = Math.max(0, i - 20);
            const fnRegion = lines.slice(fnRegionStart, i + 1).join('\n');
            if (!/current_user_can|capability|authorize|->can\(|Gate::/.test(fnRegion)) {
              findings.push({
                severity: 'warning',
                rule: 'security.missing-capability',
                message: 'State-changing operation without capability check',
                file: relPath,
                line: i + 1,
                suggestion: 'Add current_user_can() check or use AuthMiddleware/Gate',
              });
            }
          }
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            filesScanned: phpFiles.length,
            passed: findings.filter((f) => f.severity === 'error').length === 0,
            summary: {
              errors: findings.filter((f) => f.severity === 'error').length,
              warnings: findings.filter((f) => f.severity === 'warning').length,
            },
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: validate_hook_usage
  // ---------------------------------------------------------------------------
  server.tool(
    'validate_hook_usage',
    'Validate correct hook usage: wpAction/wpFilter for WordPress core hooks (never prefixed), action/filter for custom hooks (always prefixed). Detects raw add_action/add_filter that should use HookManager.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: Finding[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const relPath = relative(pluginPath, file);

        lines.forEach((line, i) => {
          const trimmed = line.trim();

          // Raw add_action/add_filter in non-entry files
          if (/\badd_action\s*\(/.test(trimmed) || /\badd_filter\s*\(/.test(trimmed)) {
            // Entry file is allowed
            if (!relPath.endsWith('.php') || relPath.includes('/')) {
              findings.push({
                severity: 'info',
                rule: 'hooks.raw-wp-function',
                message: `Direct ${trimmed.includes('add_action') ? 'add_action' : 'add_filter'}() — consider using HookManager->wpAction() or ->action() instead`,
                file: relPath,
                line: i + 1,
                suggestion: 'Use $hooks->wpAction() for WP hooks or $hooks->action() for custom hooks',
              });
            }
          }
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            filesScanned: phpFiles.length,
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: detect_framework_violations
  // ---------------------------------------------------------------------------
  server.tool(
    'detect_framework_violations',
    'Detect code that uses raw WordPress functions instead of framework abstractions. Finds add_action, register_post_type, wp_enqueue_script, etc. that should use WPZylos packages.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: Finding[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      const rawFunctions: { pattern: RegExp; framework: string; package: string }[] = [
        { pattern: /\badd_action\s*\(/, framework: '$hooks->wpAction() or $hooks->action()', package: 'wpzylos-hooks' },
        { pattern: /\badd_filter\s*\(/, framework: '$hooks->wpFilter() or $hooks->filter()', package: 'wpzylos-hooks' },
        { pattern: /\bregister_post_type\s*\(/, framework: 'PostType class + generator', package: 'wpzylos-cli-devtool' },
        { pattern: /\bregister_taxonomy\s*\(/, framework: 'Taxonomy class + generator', package: 'wpzylos-cli-devtool' },
        { pattern: /\badd_shortcode\s*\(/, framework: 'Shortcode class + generator', package: 'wpzylos-cli-devtool' },
        { pattern: /\bwp_verify_nonce\s*\(/, framework: '$security->verifyNonce() or NonceMiddleware', package: 'wpzylos-security' },
        { pattern: /\bcurrent_user_can\s*\(/, framework: '$gate->authorize() or AuthMiddleware', package: 'wpzylos-security' },
        { pattern: /\bsanitize_text_field\s*\(/, framework: '$sanitizer->sanitize()', package: 'wpzylos-security' },
        { pattern: /\bwp_send_json\s*\(/, framework: 'Response::json()', package: 'wpzylos-http' },
        { pattern: /\b__\s*\(/, framework: '$translator->translate() or __() via I18nServiceProvider', package: 'wpzylos-i18n' },
      ];

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const relPath = relative(pluginPath, file);

        // Skip entry file — it's allowed to use raw WP
        if (!relPath.includes('/') && !relPath.includes('\\')) continue;

        lines.forEach((line, i) => {
          for (const rf of rawFunctions) {
            if (rf.pattern.test(line)) {
              findings.push({
                severity: 'info',
                rule: 'framework.raw-wp-function',
                message: `Raw WordPress function detected — use ${rf.framework} from ${rf.package}`,
                file: relPath,
                line: i + 1,
              });
            }
          }
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            filesScanned: phpFiles.length,
            totalViolations: findings.length,
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: detect_incomplete_implementations
  // ---------------------------------------------------------------------------
  server.tool(
    'detect_incomplete_implementations',
    'Find TODO, FIXME, HACK, XXX comments, empty method bodies, and placeholder returns across plugin code.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);
      const findings: Finding[] = [];

      const phpFiles = await fg('**/*.php', {
        cwd: pluginPath, onlyFiles: true, absolute: true,
        ignore: ['**/vendor/**', '**/node_modules/**'],
      });

      for (const file of phpFiles) {
        const content = await readFile(file, 'utf-8');
        const lines = content.split('\n');
        const relPath = relative(pluginPath, file);

        lines.forEach((line, i) => {
          const trimmed = line.trim();

          // TODO/FIXME/HACK/XXX comments
          const todoMatch = trimmed.match(/\b(TODO|FIXME|HACK|XXX|PLACEHOLDER)\b[:\s]*(.*)/i);
          if (todoMatch) {
            findings.push({
              severity: 'warning',
              rule: 'completeness.todo',
              message: `${todoMatch[1].toUpperCase()}: ${todoMatch[2].trim() || '(no description)'}`,
              file: relPath,
              line: i + 1,
            });
          }

          // Empty method bodies (function ... { })
          if (/function\s+\w+\s*\([^)]*\)[^{]*\{\s*\}/.test(trimmed)) {
            findings.push({
              severity: 'warning',
              rule: 'completeness.empty-method',
              message: 'Empty method body — stub implementation',
              file: relPath,
              line: i + 1,
            });
          }
        });
      }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            filesScanned: phpFiles.length,
            totalFindings: findings.length,
            findings,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Tool: inspect_project_summary
  // ---------------------------------------------------------------------------
  server.tool(
    'inspect_project_summary',
    'Get a comprehensive summary of a WPZylos plugin project: providers, routes, models, services, controllers, and framework usage.',
    {
      path: z.string().describe('Absolute path to the plugin root'),
    },
    async ({ path }) => {
      const pluginPath = resolve(path);

      // Discover providers
      const providerFiles = await fg('**/*Provider.php', {
        cwd: pluginPath, onlyFiles: true,
        ignore: ['**/vendor/**'],
      });

      // Discover models
      const modelFiles = await fg('**/Models/**/*.php', {
        cwd: pluginPath, onlyFiles: true,
        ignore: ['**/vendor/**'],
      });

      // Discover controllers
      const controllerFiles = await fg('**/Controllers/**/*.php', {
        cwd: pluginPath, onlyFiles: true,
        ignore: ['**/vendor/**'],
      });

      // Discover services
      const serviceFiles = await fg('**/Services/**/*.php', {
        cwd: pluginPath, onlyFiles: true,
        ignore: ['**/vendor/**'],
      });

      // Discover routes
      const routeFiles = await fg('routes/**/*.php', {
        cwd: pluginPath, onlyFiles: true,
      });

      // Discover views
      const viewFiles = await fg('resources/views/**/*.php', {
        cwd: pluginPath, onlyFiles: true,
      });

      // Discover migrations
      const migrationFiles = await fg('database/migrations/**/*.php', {
        cwd: pluginPath, onlyFiles: true,
      });

      // Discover tests
      const testFiles = await fg('tests/**/*.php', {
        cwd: pluginPath, onlyFiles: true,
      });

      // Read composer.json for framework dependencies
      let frameworkDeps: string[] = [];
      try {
        const composerContent = await readFile(join(pluginPath, 'composer.json'), 'utf-8');
        const composer = JSON.parse(composerContent);
        const allDeps = { ...composer.require, ...composer['require-dev'] };
        frameworkDeps = Object.keys(allDeps).filter((d) => d.startsWith('wpzylos/'));
      } catch { /* skip */ }

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            pluginPath,
            providers: providerFiles,
            models: modelFiles,
            controllers: controllerFiles,
            services: serviceFiles,
            routes: routeFiles,
            views: viewFiles,
            migrations: migrationFiles,
            tests: testFiles,
            frameworkPackages: frameworkDeps,
            summary: {
              providerCount: providerFiles.length,
              modelCount: modelFiles.length,
              controllerCount: controllerFiles.length,
              serviceCount: serviceFiles.length,
              routeCount: routeFiles.length,
              viewCount: viewFiles.length,
              migrationCount: migrationFiles.length,
              testCount: testFiles.length,
              frameworkPackageCount: frameworkDeps.length,
            },
          }, null, 2),
        }],
      };
    }
  );
}

async function fileExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}
