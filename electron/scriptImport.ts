import { createHash } from 'node:crypto';
import path from 'node:path';
import { extractPineMeta } from '../src/renderer/engine/pine/detect.js';
import type { CustomScript } from '../src/shared/types.js';

export const SCRIPT_IMPORT_EXTENSIONS = ['json', 'pine'];

/** Reads the scripts in an exported .json backup or a single .pine source file. */
export function parseScriptFile(filePath: string, content: string): CustomScript[] {
  const text = content.replace(/^\uFEFF/, '');
  return path.extname(filePath).toLowerCase() === '.pine'
    ? [parsePineSource(filePath, text)]
    : parseBackup(text);
}

function parsePineSource(filePath: string, text: string): CustomScript {
  const code = text.replace(/\r\n?/g, '\n');
  if (!code.trim()) throw new Error('脚本文件是空的');
  const meta = extractPineMeta(code);
  return {
    // From the full path: importing the same file again updates its script, and a file of the
    // same name in another folder does not replace it.
    id: `script-file-${createHash('sha1').update(path.resolve(filePath).toLowerCase()).digest('hex').slice(0, 12)}`,
    name: meta.title?.trim() || path.basename(filePath, path.extname(filePath)),
    paneType: meta.overlay ? 'overlay' : 'sub',
    language: 'pine',
    code,
    updatedAt: Date.now(),
  };
}

function parseBackup(text: string): CustomScript[] {
  const parsed = JSON.parse(text) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error('脚本文件格式无效，应为指标数组 JSON');
  }
  const valid: CustomScript[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<CustomScript>;
    if (typeof obj.name === 'string' && typeof obj.code === 'string') {
      valid.push({
        id: typeof obj.id === 'string' && obj.id ? obj.id : `script-${Date.now()}-${valid.length}`,
        name: obj.name,
        paneType: obj.paneType === 'sub' ? 'sub' : 'overlay',
        code: obj.code,
        updatedAt: Date.now(),
      });
    }
  }
  if (valid.length === 0) {
    throw new Error('文件中未包含有效的自定义指标定义');
  }
  return valid;
}
