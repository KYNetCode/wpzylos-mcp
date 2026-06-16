/**
 * WPZylos MCP — Code Generation Tools.
 *
 * Registers tools that generate framework-compliant code from stubs.
 * Each generate_* tool reads the corresponding stub, applies token
 * replacements, and returns the generated file content.
 */

import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { getStub, compileStub } from '../engine/stub-registry.js';

/**
 * Register all code generation tools on the MCP server.
 */
export function registerGenerationTools(server: McpServer, frameworkRoot: string): void {

  // ---------------------------------------------------------------------------
  // Generic generate_from_stub (covers all 42 stubs)
  // ---------------------------------------------------------------------------
  server.tool(
    'generate_from_stub',
    'Generate a PHP class from any framework stub template. Reads the stub, applies token replacements, and returns the generated code. Covers all 42 stub types: provider, model, controller, middleware, migration, event, listener, subscriber, posttype, taxonomy, shortcode, widget, metabox, menu, settings, rest, ajax, cron, command, cast, enum, exception, factory, filter, action, interface, job, mail, notification, observer, policy, render, resource, rule, scope, seeder, service, test, trait, block, columns.',
    {
      stub: z.string().describe('Stub name (e.g., "provider", "model", "middleware", "posttype", "settings")'),
      namespace: z.string().describe('PHP namespace (e.g., "MyPlugin\\\\Providers")'),
      className: z.string().describe('Class name to generate (e.g., "SettingsServiceProvider")'),
      extraTokens: z.record(z.string()).optional().describe('Additional token replacements beyond NAMESPACE and CLASS_NAME'),
    },
    async ({ stub, namespace, className, extraTokens }) => {
      const stubInfo = await getStub(frameworkRoot, stub);

      if (!stubInfo) {
        return {
          content: [{
            type: 'text' as const,
            text: `Stub "${stub}" not found. Available stubs: action, ajax, block, block.json, cast, columns, command, config, cron, enum, enum.plain, event, exception, factory, filter, interface, job, listener, mail, menu, metabox, middleware, model, notification, observer, policy, posttype, provider, render, resource, rest, rule, scope, seeder, service, settings, shortcode, subscriber, taxonomy, test, trait, widget`,
          }],
        };
      }

      const replacements: Record<string, string> = {
        NAMESPACE: namespace,
        namespace: namespace,
        CLASS_NAME: className,
        class: className,
        ...extraTokens,
      };

      const generated = compileStub(stubInfo.content, replacements);

      // Determine suggested file path
      const subdir = suggestSubdir(stub);
      const suggestedPath = `app/${subdir}/${className}.php`;

      return {
        content: [{
          type: 'text' as const,
          text: JSON.stringify({
            stub: stub,
            className,
            namespace,
            suggestedPath,
            tokensReplaced: Object.keys(replacements),
            unreplacedTokens: stubInfo.tokens.filter(
              (t) => !replacements[t] && t !== 'DummyClass' && t !== 'DummyNamespace'
            ),
            code: generated,
          }, null, 2),
        }],
      };
    }
  );

  // ---------------------------------------------------------------------------
  // Shortcut tools for the most common generators
  // ---------------------------------------------------------------------------

  const shortcuts = [
    {
      name: 'generate_provider',
      stub: 'provider',
      desc: 'Generate a ServiceProvider class. Providers register services in the container and boot hook integrations.',
      defaultNsSuffix: 'Providers',
      defaultSubdir: 'Providers',
    },
    {
      name: 'generate_model',
      stub: 'model',
      desc: 'Generate an Eloquent-style Model class with fillable, casts, and table name.',
      defaultNsSuffix: 'Models',
      defaultSubdir: 'Models',
    },
    {
      name: 'generate_middleware',
      stub: 'middleware',
      desc: 'Generate a Middleware class implementing MiddlewareInterface for the HTTP pipeline.',
      defaultNsSuffix: 'Http\\Middleware',
      defaultSubdir: 'Http/Middleware',
    },
    {
      name: 'generate_controller',
      stub: 'rest',
      desc: 'Generate a REST/HTTP Controller class for handling requests.',
      defaultNsSuffix: 'Http\\Controllers',
      defaultSubdir: 'Http/Controllers',
    },
    {
      name: 'generate_event',
      stub: 'event',
      desc: 'Generate an Event class for the event dispatcher system.',
      defaultNsSuffix: 'Events',
      defaultSubdir: 'Events',
    },
    {
      name: 'generate_listener',
      stub: 'listener',
      desc: 'Generate a Listener class that handles dispatched events.',
      defaultNsSuffix: 'Listeners',
      defaultSubdir: 'Listeners',
    },
    {
      name: 'generate_command',
      stub: 'command',
      desc: 'Generate a CLI Command class for WP-CLI or Symfony Console.',
      defaultNsSuffix: 'Commands',
      defaultSubdir: 'Commands',
    },
    {
      name: 'generate_posttype',
      stub: 'posttype',
      desc: 'Generate a Custom Post Type registration class.',
      defaultNsSuffix: 'PostTypes',
      defaultSubdir: 'PostTypes',
    },
    {
      name: 'generate_taxonomy',
      stub: 'taxonomy',
      desc: 'Generate a Custom Taxonomy registration class.',
      defaultNsSuffix: 'Taxonomies',
      defaultSubdir: 'Taxonomies',
    },
    {
      name: 'generate_shortcode',
      stub: 'shortcode',
      desc: 'Generate a Shortcode class with render method.',
      defaultNsSuffix: 'Shortcodes',
      defaultSubdir: 'Shortcodes',
    },
    {
      name: 'generate_settings',
      stub: 'settings',
      desc: 'Generate a Settings Page class with sections and fields.',
      defaultNsSuffix: 'Admin',
      defaultSubdir: 'Admin',
    },
    {
      name: 'generate_menu',
      stub: 'menu',
      desc: 'Generate an Admin Menu Page class.',
      defaultNsSuffix: 'Admin',
      defaultSubdir: 'Admin',
    },
    {
      name: 'generate_job',
      stub: 'job',
      desc: 'Generate a background Job class for queued processing.',
      defaultNsSuffix: 'Jobs',
      defaultSubdir: 'Jobs',
    },
    {
      name: 'generate_rule',
      stub: 'rule',
      desc: 'Generate a custom Validation Rule class implementing RuleInterface.',
      defaultNsSuffix: 'Rules',
      defaultSubdir: 'Rules',
    },
    {
      name: 'generate_service',
      stub: 'service',
      desc: 'Generate a Service class for business logic.',
      defaultNsSuffix: 'Services',
      defaultSubdir: 'Services',
    },
  ];

  for (const sc of shortcuts) {
    server.tool(
      sc.name,
      sc.desc,
      {
        rootNamespace: z.string().describe('Plugin root namespace (e.g., "MyPlugin")'),
        className: z.string().describe(`Class name (e.g., "${sc.defaultSubdir.split('/').pop()}Example")`),
        extraTokens: z.record(z.string()).optional().describe('Additional token replacements'),
      },
      async ({ rootNamespace, className, extraTokens }) => {
        const stubInfo = await getStub(frameworkRoot, sc.stub);

        if (!stubInfo) {
          return {
            content: [{ type: 'text' as const, text: `Stub "${sc.stub}" not found.` }],
          };
        }

        const namespace = `${rootNamespace}\\${sc.defaultNsSuffix}`;
        const replacements: Record<string, string> = {
          NAMESPACE: namespace,
          namespace: namespace,
          CLASS_NAME: className,
          class: className,
          ...extraTokens,
        };

        const generated = compileStub(stubInfo.content, replacements);

        return {
          content: [{
            type: 'text' as const,
            text: JSON.stringify({
              stub: sc.stub,
              className,
              namespace,
              suggestedPath: `app/${sc.defaultSubdir}/${className}.php`,
              code: generated,
            }, null, 2),
          }],
        };
      }
    );
  }
}

/**
 * Suggest a subdirectory for a given stub type.
 */
function suggestSubdir(stubName: string): string {
  const map: Record<string, string> = {
    provider: 'Providers',
    model: 'Models',
    middleware: 'Http/Middleware',
    rest: 'Http/Rest',
    controller: 'Http/Controllers',
    request: 'Http/Requests',
    resource: 'Http/Resources',
    event: 'Events',
    listener: 'Listeners',
    subscriber: 'Listeners',
    command: 'Console/Commands',
    posttype: 'PostTypes',
    taxonomy: 'Taxonomies',
    shortcode: 'Shortcodes',
    widget: 'Widgets',
    metabox: 'Admin/MetaBoxes',
    menu: 'Admin',
    settings: 'Admin',
    ajax: 'Http/Ajax',
    cron: 'Console/Cron',
    schedule: 'Console/Schedules',
    job: 'Jobs',
    mail: 'Mail',
    notification: 'Notifications',
    observer: 'Observers',
    policy: 'Policies',
    rule: 'Rules',
    scope: 'Models/Scopes',
    seeder: 'Database/Seeders',
    factory: 'Database/Factories',
    migration: 'Database/Migrations',
    cast: 'Casts',
    enum: 'Enums',
    exception: 'Exceptions',
    interface: 'Contracts',
    trait: 'Traits',
    service: 'Services',
    config: 'Config',
    test: 'Tests',
    action: 'WordPress/Actions',
    filter: 'WordPress/Filters',
    render: 'Render',
    block: 'WordPress/Blocks',
    columns: 'Admin/Columns',
    asset: 'Assets',
  };

  return map[stubName] || 'App';
}
