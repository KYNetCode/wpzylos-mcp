/**
 * WPZylos MCP — PHP File Analyzer.
 *
 * Parses PHP source files using regex-based analysis to extract:
 * - Class/interface/trait/enum declarations
 * - Method signatures with full parameter info (types, defaults, variadic, nullable)
 * - Properties with types, visibility, readonly, defaults
 * - Constants
 * - Use statements (imports)
 * - Docblocks
 * - Namespace
 *
 * This is the deepest layer of framework awareness — every single function,
 * class, property, and constant in every package is extracted here.
 */

import { readFile } from 'fs/promises';
import type {
  ClassInfo,
  MethodSignature,
  ParameterInfo,
  PropertyInfo,
  ConstantInfo,
} from '../core/types.js';

/**
 * Analyze a single PHP file and extract all class/interface/trait information.
 */
export async function analyzePhpFile(filePath: string): Promise<ClassInfo[]> {
  const content = await readFile(filePath, 'utf-8');
  const lines = content.split('\n');
  const lineCount = lines.length;

  const namespace = extractNamespace(content);
  const imports = extractImports(content);
  const classes: ClassInfo[] = [];

  // Match class/interface/trait/enum/abstract class declarations
  const classRegex = /^(?:\/\*\*[\s\S]*?\*\/\s*)?(?:(abstract)\s+)?(class|interface|trait|enum)\s+(\w+)(?:\s+extends\s+([\w\\]+))?(?:\s+implements\s+([\w\\,\s]+))?/gm;

  let match: RegExpExecArray | null;

  while ((match = classRegex.exec(content)) !== null) {
    const isAbstract = match[1] === 'abstract';
    const rawType = match[2] as 'class' | 'interface' | 'trait' | 'enum';
    const className = match[3];
    const extendsClass = match[4] || null;
    const implementsList = match[5]
      ? match[5].split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    const type = isAbstract && rawType === 'class' ? 'abstract_class' : rawType;
    const fqcn = namespace ? `${namespace}\\${className}` : className;

    // Find the docblock above this declaration
    const declLine = content.substring(0, match.index).split('\n').length;
    const docblock = extractDocblockBefore(content, match.index);

    // Extract the class body
    const classBody = extractClassBody(content, match.index + match[0].length);

    const methods = extractMethods(classBody, rawType === 'interface');
    const properties = extractProperties(classBody);
    const constants = extractConstants(classBody);
    const traits = extractTraitUses(classBody);

    classes.push({
      name: className,
      namespace: namespace || '',
      fqcn,
      type,
      extends: extendsClass,
      implements: implementsList,
      uses: traits,
      methods,
      properties,
      constants,
      imports,
      filePath,
      docblock,
      lineCount,
    });
  }

  return classes;
}

/**
 * Extract the namespace from a PHP file.
 */
function extractNamespace(content: string): string | null {
  const match = content.match(/^namespace\s+([\w\\]+)\s*;/m);
  return match ? match[1] : null;
}

/**
 * Extract all use/import statements from a PHP file.
 */
function extractImports(content: string): string[] {
  const imports: string[] = [];
  const regex = /^use\s+([\w\\]+)(?:\s+as\s+\w+)?;/gm;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(content)) !== null) {
    imports.push(match[1]);
  }
  return imports;
}

/**
 * Extract the body of a class/interface/trait by counting braces.
 */
function extractClassBody(content: string, startOffset: number): string {
  let depth = 0;
  let started = false;
  let bodyStart = startOffset;
  let bodyEnd = startOffset;

  for (let i = startOffset; i < content.length; i++) {
    const char = content[i];
    if (char === '{') {
      if (!started) {
        started = true;
        bodyStart = i + 1;
      }
      depth++;
    } else if (char === '}') {
      depth--;
      if (started && depth === 0) {
        bodyEnd = i;
        break;
      }
    }
  }

  return content.substring(bodyStart, bodyEnd);
}

/**
 * Extract the docblock immediately before a given position.
 */
function extractDocblockBefore(content: string, position: number): string | null {
  const before = content.substring(0, position).trimEnd();
  const match = before.match(/(\/\*\*[\s\S]*?\*\/)\s*$/);
  return match ? match[1].trim() : null;
}

/**
 * Extract all methods from a class body.
 */
function extractMethods(classBody: string, isInterface: boolean): MethodSignature[] {
  const methods: MethodSignature[] = [];

  // Match method declarations including docblocks
  const methodRegex = /(?:(\/\*\*[\s\S]*?\*\/)\s*)?(public|protected|private)?\s*(static)?\s*(?:abstract\s+)?function\s+(\w+)\s*\(([^)]*)\)(?:\s*:\s*([\w\\|?]+(?:\s*\|\s*[\w\\|?]+)*))?/g;

  let match: RegExpExecArray | null;
  while ((match = methodRegex.exec(classBody)) !== null) {
    const docblock = match[1]?.trim() || null;
    const visibility = (match[2] as 'public' | 'protected' | 'private') || 'public';
    const isStatic = match[3] === 'static';
    const name = match[4];
    const paramsStr = match[5];
    const returnType = match[6]?.trim() || null;

    // Check if abstract (no body)
    const afterMatch = classBody.substring(match.index + match[0].length).trimStart();
    const isAbstract = afterMatch.startsWith(';') || isInterface;

    const parameters = parseParameters(paramsStr);

    // Compute approximate line number within class body
    const lineNumber = classBody.substring(0, match.index).split('\n').length;

    methods.push({
      name,
      visibility,
      isStatic,
      isAbstract,
      parameters,
      returnType,
      docblock,
      lineNumber,
    });
  }

  return methods;
}

/**
 * Parse a parameter string like "string $name, ?int $age = null, ...$rest"
 * into structured ParameterInfo objects.
 */
function parseParameters(paramsStr: string): ParameterInfo[] {
  if (!paramsStr.trim()) return [];

  const params: ParameterInfo[] = [];

  // Split by comma, but respect nested types like Closure(int): bool
  const parts = smartSplitParams(paramsStr);

  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;

    const isVariadic = trimmed.includes('...');

    // Match: ?Type $name = default
    const paramMatch = trimmed.match(
      /^(?:([\w\\|?]+(?:\s*\|\s*[\w\\|?]+)*)\s+)?(\.\.\.)?\$(\w+)(?:\s*=\s*(.+))?$/
    );

    if (paramMatch) {
      let type = paramMatch[1]?.trim() || null;
      const isNullable = type?.startsWith('?') || false;
      if (isNullable && type) {
        type = type.substring(1);
      }

      params.push({
        name: paramMatch[3],
        type,
        defaultValue: paramMatch[4]?.trim() || null,
        isVariadic: !!paramMatch[2],
        isNullable,
      });
    }
  }

  return params;
}

/**
 * Smart-split parameters handling nested parentheses and generics.
 */
function smartSplitParams(str: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = '';

  for (const char of str) {
    if (char === '(' || char === '<') depth++;
    else if (char === ')' || char === '>') depth--;
    else if (char === ',' && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }

  if (current.trim()) parts.push(current);
  return parts;
}

/**
 * Extract properties from a class body.
 */
function extractProperties(classBody: string): PropertyInfo[] {
  const properties: PropertyInfo[] = [];

  const propRegex = /(?:(\/\*\*[\s\S]*?\*\/)\s*)?(public|protected|private)\s+(static\s+)?(readonly\s+)?(?:([\w\\|?]+)\s+)?\$(\w+)(?:\s*=\s*([^;]+))?;/g;

  let match: RegExpExecArray | null;
  while ((match = propRegex.exec(classBody)) !== null) {
    const docblock = match[1]?.trim() || null;
    const visibility = match[2] as 'public' | 'protected' | 'private';
    const isStatic = !!match[3];
    const isReadonly = !!match[4];
    const type = match[5]?.trim() || null;
    const name = match[6];
    const defaultValue = match[7]?.trim() || null;

    properties.push({
      name,
      type,
      visibility,
      isStatic,
      isReadonly,
      defaultValue,
      docblock,
    });
  }

  return properties;
}

/**
 * Extract constants from a class body.
 */
function extractConstants(classBody: string): ConstantInfo[] {
  const constants: ConstantInfo[] = [];

  const constRegex = /(?:(\/\*\*[\s\S]*?\*\/)\s*)?(public|protected|private)?\s*const\s+(\w+)\s*=\s*([^;]+);/g;

  let match: RegExpExecArray | null;
  while ((match = constRegex.exec(classBody)) !== null) {
    constants.push({
      name: match[3],
      value: match[4].trim(),
      visibility: (match[2] as 'public' | 'protected' | 'private') || 'public',
      docblock: match[1]?.trim() || null,
    });
  }

  return constants;
}

/**
 * Extract trait use statements from a class body.
 */
function extractTraitUses(classBody: string): string[] {
  const traits: string[] = [];
  const regex = /use\s+([\w\\]+(?:\s*,\s*[\w\\]+)*)\s*[;{]/g;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(classBody)) !== null) {
    const traitNames = match[1].split(',').map((s) => s.trim());
    traits.push(...traitNames);
  }

  return traits;
}
