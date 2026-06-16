/**
 * WPZylos MCP — Configuration.
 *
 * Holds the framework root path, optional project target,
 * and any per-project config overrides from .wpzylos-mcp.json.
 */

import { readFile } from 'fs/promises';
import { join } from 'path';

export interface McpConfig {
  /** Absolute path to the WPZylos framework monorepo root. */
  frameworkRoot: string;
  /** Optional: currently targeted plugin project path. */
  projectTarget: string | null;
  /** Custom overrides loaded from .wpzylos-mcp.json */
  overrides: Record<string, unknown>;
}

let config: McpConfig | null = null;

/**
 * Initialize configuration.
 * Requires the framework root path (where all wpzylos-* packages live).
 */
export function initConfig(frameworkRoot: string): McpConfig {
  config = {
    frameworkRoot,
    projectTarget: null,
    overrides: {},
  };
  return config;
}

/**
 * Get the current configuration. Throws if not initialized.
 */
export function getConfig(): McpConfig {
  if (!config) {
    throw new Error('MCP config not initialized. Call initConfig() first.');
  }
  return config;
}

/**
 * Set the project target path.
 */
export function setProjectTarget(path: string | null): void {
  const cfg = getConfig();
  cfg.projectTarget = path;
}

/**
 * Load per-project config overrides from .wpzylos-mcp.json if it exists.
 */
export async function loadProjectConfig(projectPath: string): Promise<Record<string, unknown>> {
  try {
    const configPath = join(projectPath, '.wpzylos-mcp.json');
    const content = await readFile(configPath, 'utf-8');
    const overrides = JSON.parse(content) as Record<string, unknown>;
    const cfg = getConfig();
    cfg.overrides = overrides;
    return overrides;
  } catch {
    return {};
  }
}
