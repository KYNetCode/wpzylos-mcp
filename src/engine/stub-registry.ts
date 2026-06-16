/**
 * WPZylos MCP — Stub Registry.
 *
 * Discovers and manages all stub templates from the framework
 * (primarily from wpzylos-cli-devtool/stubs/).
 *
 * Provides stub lookup, token replacement (compilation), and listing.
 */

import { readFile } from 'fs/promises';
import { join, basename } from 'path';
import fg from 'fast-glob';
import { Cache } from '../core/cache.js';
import type { StubInfo } from '../core/types.js';

const cache = new Cache();

/**
 * Discover all stubs across the framework.
 */
export async function discoverAllStubs(
  frameworkRoot: string,
  options?: { refresh?: boolean }
): Promise<StubInfo[]> {
  return cache.get(
    'stubs:all',
    async () => {
      // Primary stubs location
      const stubPaths = await fg('wpzylos-*/stubs/*.stub', {
        cwd: frameworkRoot,
        absolute: true,
        onlyFiles: true,
      });

      const stubs: StubInfo[] = [];

      for (const filePath of stubPaths) {
        try {
          const content = await readFile(filePath, 'utf-8');
          const fileName = basename(filePath);
          const name = fileName.replace('.stub', '');

          // Extract replaceable tokens
          const tokens = extractTokens(content);

          stubs.push({ name, fileName, content, tokens, filePath });
        } catch { /* skip */ }
      }

      return stubs.sort((a, b) => a.name.localeCompare(b.name));
    },
    { refresh: options?.refresh }
  );
}

/**
 * Get a specific stub by name.
 */
export async function getStub(
  frameworkRoot: string,
  name: string
): Promise<StubInfo | null> {
  const stubs = await discoverAllStubs(frameworkRoot);
  return stubs.find((s) => s.name === name) || null;
}

/**
 * Compile a stub by replacing tokens with values.
 *
 * Supports both {{ TOKEN }} and DummyXxx patterns.
 */
export function compileStub(
  content: string,
  replacements: Record<string, string>
): string {
  let result = content;

  for (const [token, value] of Object.entries(replacements)) {
    // Replace {{ TOKEN }} pattern
    const braceRegex = new RegExp(`\\{\\{\\s*${token}\\s*\\}\\}`, 'g');
    result = result.replace(braceRegex, value);

    // Replace DummyXxx patterns
    if (token === 'CLASS_NAME' || token === 'class') {
      result = result.replace(/DummyClass/g, value);
    }
    if (token === 'NAMESPACE' || token === 'namespace') {
      result = result.replace(/DummyNamespace/g, value);
    }
  }

  return result;
}

/**
 * Extract replaceable tokens from a stub's content.
 */
function extractTokens(content: string): string[] {
  const tokens: Set<string> = new Set();

  // {{ TOKEN }} pattern
  const braceRegex = /\{\{\s*(\w+)\s*\}\}/g;
  let match: RegExpExecArray | null;
  while ((match = braceRegex.exec(content)) !== null) {
    tokens.add(match[1]);
  }

  // DummyXxx patterns
  const dummyRegex = /Dummy\w+/g;
  while ((match = dummyRegex.exec(content)) !== null) {
    tokens.add(match[0]);
  }

  return Array.from(tokens);
}

/**
 * List all available stub names.
 */
export async function listStubNames(
  frameworkRoot: string
): Promise<string[]> {
  const stubs = await discoverAllStubs(frameworkRoot);
  return stubs.map((s) => s.name);
}
