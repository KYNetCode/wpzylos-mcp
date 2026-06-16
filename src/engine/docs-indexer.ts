/**
 * WPZylos MCP — Documentation Indexer.
 *
 * Indexes all framework documentation from the docs/ directory
 * so the MCP can expose them as resources.
 */

import { readdir, readFile } from 'fs/promises';
import { join, basename, extname } from 'path';
import { Cache } from '../core/cache.js';
import type { DocTopic } from '../core/types.js';

const cache = new Cache();

/**
 * Index all documentation topics from the framework docs/ directory.
 */
export async function indexDocs(
  frameworkRoot: string,
  options?: { refresh?: boolean }
): Promise<DocTopic[]> {
  return cache.get(
    'docs:all',
    async () => {
      const docsRoot = join(frameworkRoot, 'docs');
      const topics: DocTopic[] = [];

      // Scan top-level docs
      await scanDocsDir(docsRoot, 'other', topics);

      // Scan subdirectories
      const subdirs: { dir: string; cat: DocTopic['category'] }[] = [
        { dir: 'concepts', cat: 'concepts' },
        { dir: 'packages', cat: 'packages' },
        { dir: 'getting-started', cat: 'getting-started' },
        { dir: 'testing', cat: 'testing' },
        { dir: 'security', cat: 'security' },
      ];

      for (const { dir, cat } of subdirs) {
        await scanDocsDir(join(docsRoot, dir), cat, topics);
      }

      return topics;
    },
    { refresh: options?.refresh }
  );
}

/**
 * Scan a directory for markdown files and add them to topics.
 */
async function scanDocsDir(
  dirPath: string,
  category: DocTopic['category'],
  topics: DocTopic[]
): Promise<void> {
  try {
    const entries = await readdir(dirPath, { withFileTypes: true });

    for (const entry of entries) {
      if (!entry.isFile() || extname(entry.name) !== '.md') continue;

      const filePath = join(dirPath, entry.name);
      const content = await readFile(filePath, 'utf-8');
      const slug = basename(entry.name, '.md');

      // Extract title from first H1
      const titleMatch = content.match(/^#\s+(.+)$/m);
      const title = titleMatch ? titleMatch[1].trim() : slug;

      topics.push({
        slug,
        title,
        content,
        filePath,
        category,
      });
    }
  } catch {
    // Directory doesn't exist, skip
  }
}

/**
 * Get a specific doc topic by slug.
 */
export async function getDocTopic(
  frameworkRoot: string,
  slug: string
): Promise<DocTopic | null> {
  const topics = await indexDocs(frameworkRoot);
  return topics.find((t) => t.slug === slug) || null;
}

/**
 * Get all doc topics in a category.
 */
export async function getDocsByCategory(
  frameworkRoot: string,
  category: DocTopic['category']
): Promise<DocTopic[]> {
  const topics = await indexDocs(frameworkRoot);
  return topics.filter((t) => t.category === category);
}
