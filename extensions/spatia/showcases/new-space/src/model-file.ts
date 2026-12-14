const MAX_FILE_BYTES = 100 * 1024 * 1024;
const MAX_JSON_BYTES = 16 * 1024 * 1024;
const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Reject network resources before the SDK receives any model bytes. */
function validateResourceUris(root: unknown) {
  const pending: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 0 }];
  let visited = 0;
  while (pending.length) {
    const { value, depth } = pending.pop()!;
    if (++visited > 500_000 || depth > 64) {
      throw new Error('模型描述过于复杂，请简化模型后重试。');
    }
    if (Array.isArray(value)) {
      for (const child of value) pending.push({ value: child, depth: depth + 1 });
    } else if (record(value)) {
      for (const [key, child] of Object.entries(value)) {
        if (key.toLowerCase() === 'uri' &&
          (typeof child !== 'string' || !/^data:[^,]*,/iu.test(child))) {
          throw new Error('模型引用了外部文件。请将纹理和几何数据打包为单个自包含 GLB 后导入。');
        }
        pending.push({ value: child, depth: depth + 1 });
      }
    }
  }
}

function validateBufferBounds(root: Record<string, unknown>, binaryLength: number | null) {
  const buffers = root.buffers;
  if (buffers === undefined) return;
  if (!Array.isArray(buffers)) throw new Error('GLB 的缓冲区描述无效，请重新导出模型。');
  for (let index = 0; index < buffers.length; index++) {
    const buffer: unknown = buffers[index];
    if (!record(buffer) || !Number.isSafeInteger(buffer.byteLength) || Number(buffer.byteLength) < 0) {
      throw new Error('GLB 的缓冲区长度无效，请重新导出模型。');
    }
    if (buffer.uri === undefined && (index !== 0 || binaryLength === null ||
      Number(buffer.byteLength) > binaryLength || binaryLength - Number(buffer.byteLength) > 3)) {
      throw new Error('GLB 的内嵌几何数据缺失或长度不匹配，请重新导出模型。');
    }
  }
  if (root.bufferViews === undefined) return;
  if (!Array.isArray(root.bufferViews)) throw new Error('GLB 的数据区域描述无效，请重新导出模型。');
  for (const view of root.bufferViews) {
    if (!record(view) || !Number.isSafeInteger(view.buffer) || Number(view.buffer) < 0) {
      throw new Error('GLB 引用了无效的数据区域，请重新导出模型。');
    }
    const buffer: unknown = buffers[Number(view.buffer)];
    const offset = view.byteOffset ?? 0;
    if (!record(buffer) || !Number.isSafeInteger(offset) || Number(offset) < 0 ||
      !Number.isSafeInteger(view.byteLength) || Number(view.byteLength) < 0 ||
      Number(offset) + Number(view.byteLength) > Number(buffer.byteLength)) {
      throw new Error('GLB 的数据区域超出了缓冲区边界，请重新导出模型。');
    }
  }
}

/** Validate a single self-contained glTF 2.0 binary before creating a Blob URL. */
export async function validateGlbFile(file: File): Promise<void> {
  if (!/\.glb$/iu.test(file.name)) throw new Error('请选择 .glb 格式的模型文件。');
  if (file.size === 0) throw new Error('模型文件为空，请重新选择。');
  if (file.size > MAX_FILE_BYTES) throw new Error('模型超过 100 MB，请压缩后重试。');
  if (file.size < 20) throw new Error('GLB 文件不完整，请重新导出模型。');

  let bytes: ArrayBuffer;
  try { bytes = await file.arrayBuffer(); }
  catch { throw new Error('无法读取模型文件，请重新选择。'); }
  const header = new DataView(bytes);
  if (bytes.byteLength !== file.size || bytes.byteLength < 20 || header.getUint32(0, true) !== GLB_MAGIC) {
    throw new Error('文件内容不是有效的 GLB 模型，请勿直接修改文件扩展名。');
  }
  if (header.getUint32(4, true) !== 2) throw new Error('仅支持 glTF 2.0 的 GLB 文件，请按此版本重新导出。');
  if (header.getUint32(8, true) !== bytes.byteLength) throw new Error('GLB 文件长度与文件头不一致，文件可能已损坏。');

  let offset = 12;
  let chunks = 0;
  let json: unknown;
  let binaryLength: number | null = null;
  while (offset < bytes.byteLength) {
    if (++chunks > 1024) throw new Error('GLB 数据块过多，请重新导出模型。');
    if (bytes.byteLength - offset < 8) throw new Error('GLB 数据块头不完整，文件可能已损坏。');
    const length = header.getUint32(offset, true);
    const type = header.getUint32(offset + 4, true);
    offset += 8;
    if (length % 4 !== 0 || length > bytes.byteLength - offset) {
      throw new Error('GLB 数据块长度或对齐无效，文件可能已损坏。');
    }
    if (chunks === 1 && type !== JSON_CHUNK) throw new Error('GLB 缺少首个 JSON 描述块，请重新导出模型。');
    if (type === JSON_CHUNK) {
      if (chunks !== 1 || length === 0) throw new Error('GLB 的 JSON 描述块顺序或数量无效。');
      if (length > MAX_JSON_BYTES) throw new Error('模型描述超过 16 MB，请简化模型后重试。');
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes, offset, length));
        json = JSON.parse(text) as unknown;
      } catch { throw new Error('GLB 的模型描述无法解析，请重新导出模型。'); }
    } else if (type === BIN_CHUNK) {
      if (chunks !== 2 || binaryLength !== null) throw new Error('GLB 的二进制数据块顺序或数量无效。');
      binaryLength = length;
    }
    // glTF 2.0 readers must ignore unknown chunk types after the JSON chunk.
    offset += length;
  }
  if (!record(json) || !record(json.asset) || json.asset.version !== '2.0' ||
    (json.asset.minVersion !== undefined && json.asset.minVersion !== '2.0')) {
    throw new Error('模型描述不是受支持的 glTF 2.0 格式，请重新导出模型。');
  }
  if (!Array.isArray(json.meshes) || !json.meshes.some((mesh: unknown) =>
    record(mesh) && Array.isArray(mesh.primitives) && mesh.primitives.length > 0)) {
    throw new Error('模型中没有可显示的网格，请选择包含网格的 GLB 文件。');
  }
  validateResourceUris(json);
  validateBufferBounds(json, binaryLength);
}
