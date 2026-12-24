export interface StorageListItem {
  name: string;
}

export interface StorageBucketLike {
  list(
    path?: string,
    options?: { limit?: number; offset?: number },
  ): Promise<{ data: StorageListItem[] | null; error: { message: string } | null }>;
  upload(
    path: string,
    fileBody: ArrayBuffer | Uint8Array,
    options?: { contentType?: string; cacheControl?: string; upsert?: boolean },
  ): Promise<{ data: unknown; error: { message: string; statusCode?: string | number } | null }>;
}

const IMAGE_TIMEOUT_MS = 15_000;
export const MAX_UPLOAD_IMAGE_BYTES = 5 * 1024 * 1024;
export const MIRRORED_IMAGE_FILENAME_RE = /^[a-z0-9][a-z0-9-]{0,120}\.(jpg|jpeg|png|webp|gif)$/i;
export const SUPPLIER_CODE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export interface UploadImageValidationResult {
  ok: true;
  supplierCode: string;
  filename: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface UploadImageValidationError {
  ok: false;
  error: string;
}

export function decodeBase64ToBytes(base64: string): Uint8Array {
  const cleaned = String(base64 ?? "").replace(/^data:[^;]+;base64,/i, "").replace(/\s+/g, "");
  if (!cleaned || cleaned.length % 4 === 1 || !/^[A-Za-z0-9+/]+={0,2}$/.test(cleaned)) {
    throw new Error("invalid_base64");
  }
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function validateUploadImagePayload(input: {
  supplier_code?: unknown;
  filename?: unknown;
  content_type?: unknown;
  base64?: unknown;
}): UploadImageValidationResult | UploadImageValidationError {
  const supplierCode = String(input.supplier_code ?? "").trim();
  if (!SUPPLIER_CODE_RE.test(supplierCode)) {
    return { ok: false, error: "invalid_supplier_code" };
  }
  const filename = String(input.filename ?? "").trim();
  if (!MIRRORED_IMAGE_FILENAME_RE.test(filename)) {
    return { ok: false, error: "invalid_filename" };
  }
  const ext = filename.split(".").pop()?.toLowerCase() ?? "jpg";
  const rawCt = String(input.content_type ?? "").trim().toLowerCase();
  if (rawCt && !rawCt.startsWith("image/")) {
    return { ok: false, error: "invalid_content_type" };
  }
  const contentType = rawCt ? rawCt.split(";")[0].trim() : contentTypeForExt(ext);
  let bytes: Uint8Array;
  try {
    bytes = decodeBase64ToBytes(String(input.base64 ?? ""));
  } catch {
    return { ok: false, error: "invalid_base64" };
  }
  if (bytes.byteLength === 0) {
    return { ok: false, error: "empty_image" };
  }
  if (bytes.byteLength > MAX_UPLOAD_IMAGE_BYTES) {
    return { ok: false, error: "image_too_large" };
  }
  return { ok: true, supplierCode, filename, contentType, bytes };
}

export function normalizeExternalImageUrl(rawUrl: string): string {
  const trimmed = String(rawUrl ?? "").trim();
  if (!trimmed) throw new Error("empty_image_url");
  // new URL() encodes raw UTF-8 path segments (e.g. Thai filenames) cleanly.
  const parsed = new URL(trimmed);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`unsupported_image_protocol:${parsed.protocol}`);
  }
  return parsed.href;
}

export async function sha1Hex(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-1", bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function extractImageExtension(
  normalizedUrl: string,
  contentType?: string | null,
): string {
  const ct = String(contentType ?? "").toLowerCase();
  if (ct.includes("webp")) return "webp";
  if (ct.includes("png")) return "png";
  if (ct.includes("gif")) return "gif";
  if (ct.includes("jpeg") || ct.includes("jpg")) return "jpg";
  try {
    const pathname = new URL(normalizedUrl).pathname.toLowerCase();
    const match = pathname.match(/\.([a-z0-9]{2,5})$/);
    if (match) {
      const ext = match[1];
      if (["jpg", "jpeg", "png", "webp", "gif"].includes(ext)) return ext;
    }
  } catch {
    // fall through to default jpg
  }
  return "jpg";
}

export const MAX_SUPPLIER_IMAGE_BYTES = 5 * 1024 * 1024;

export function buildSupplierSeoImageFilename(
  hint: string | null | undefined,
  hash: string,
  ext: string,
): string {
  const slug = String(hint ?? "")
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/g, "");
  return slug ? `${slug}-${hash.slice(0, 10)}.${ext}` : `${hash}.${ext}`;
}

function contentTypeForExt(ext: string, responseType?: string | null): string {
  if (responseType && responseType.startsWith("image/")) return responseType.split(";")[0].trim();
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "gif") return "image/gif";
  return "image/jpeg";
}

export interface MirrorImageResult {
  publicUrl: string;
  hash: string;
  mirrored: boolean;
}

export interface MirrorGalleryResult {
  urls: string[];
  primaryHash: string | null;
  mirroredCount: number;
}

export class SupplierImageMirror {
  private readonly supplierCode: string;
  private readonly supabaseUrl: string;
  private readonly bucket: StorageBucketLike;
  private readonly dryRun: boolean;
  private readonly fetchImpl: typeof fetch;
  private readonly cache = new Map<string, Promise<MirrorImageResult | null>>();
  private existingNames: Set<string> | null = null;
  private preloadPromise: Promise<void> | null = null;

  constructor(options: {
    supplierCode: string;
    supabaseUrl: string;
    bucket: StorageBucketLike;
    dryRun?: boolean;
    fetchImpl?: typeof fetch;
  }) {
    this.supplierCode = options.supplierCode;
    this.supabaseUrl = options.supabaseUrl.replace(/\/+$/, "");
    this.bucket = options.bucket;
    this.dryRun = Boolean(options.dryRun);
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async ensurePreloaded(): Promise<void> {
    if (this.existingNames) return;
    if (!this.preloadPromise) {
      this.preloadPromise = (async () => {
        const names = new Set<string>();
        const prefix = `suppliers/${this.supplierCode}`;
        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await this.bucket.list(prefix, { limit: pageSize, offset });
          if (error || !data || data.length === 0) break;
          for (const item of data) {
            if (item?.name) names.add(item.name);
          }
          if (data.length < pageSize) break;
        }
        this.existingNames = names;
      })();
    }
    await this.preloadPromise;
  }

  mirrorImage(rawUrl: string): Promise<MirrorImageResult | null> {
    const key = String(rawUrl ?? "").trim();
    if (!key) return Promise.resolve(null);
    const existing = this.cache.get(key);
    if (existing) return existing;
    const task = this.mirrorImageUncached(key).catch((err) => {
      console.warn(`image mirror failed for ${key}:`, err instanceof Error ? err.message : String(err));
      return null;
    });
    this.cache.set(key, task);
    return task;
  }

  private async mirrorImageUncached(rawUrl: string): Promise<MirrorImageResult | null> {
    const normalized = normalizeExternalImageUrl(rawUrl);
    const hash = await sha1Hex(normalized);
    const initialExt = extractImageExtension(normalized);
    const fileName = `${hash}.${initialExt}`;
    const storagePath = `suppliers/${this.supplierCode}/${fileName}`;
    const publicUrl = `${this.supabaseUrl}/storage/v1/object/public/products/${storagePath}`;

    await this.ensurePreloaded();
    if (this.existingNames?.has(fileName)) {
      return { publicUrl, hash, mirrored: false };
    }

    if (this.dryRun) {
      return { publicUrl, hash, mirrored: false };
    }

    // Fetch with NO Referer header to avoid hotlink 403 blocks.
    const res = await this.fetchImpl(normalized, {
      method: "GET",
      redirect: "follow",
      referrerPolicy: "no-referrer",
      headers: { "User-Agent": "CoreBiz-Catalog-Sync/1.0" },
      signal: AbortSignal.timeout(IMAGE_TIMEOUT_MS),
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }

    const bodyBytes = new Uint8Array(await res.arrayBuffer());
    if (bodyBytes.byteLength === 0) {
      throw new Error("empty_image_body");
    }
    if (bodyBytes.byteLength > MAX_SUPPLIER_IMAGE_BYTES) {
      throw new Error(`image_too_large_${bodyBytes.byteLength}`);
    }

    const finalExt = extractImageExtension(normalized, res.headers.get("content-type"));
    const finalName = `${hash}.${finalExt}`;
    const finalPath = `suppliers/${this.supplierCode}/${finalName}`;
    const finalPublicUrl = `${this.supabaseUrl}/storage/v1/object/public/products/${finalPath}`;

    if (this.existingNames?.has(finalName)) {
      return { publicUrl: finalPublicUrl, hash, mirrored: false };
    }

    const { error } = await this.bucket.upload(finalPath, bodyBytes, {
      contentType: contentTypeForExt(finalExt, res.headers.get("content-type")),
      cacheControl: "31536000",
      upsert: false,
    });

    if (error) {
      const msg = String(error.message ?? "").toLowerCase();
      const code = String(error.statusCode ?? "");
      if (code === "409" || msg.includes("already exists") || msg.includes("duplicate")) {
        this.existingNames?.add(finalName);
        return { publicUrl: finalPublicUrl, hash, mirrored: false };
      }
      throw new Error(error.message || "storage_upload_failed");
    }

    this.existingNames?.add(finalName);
    return { publicUrl: finalPublicUrl, hash, mirrored: true };
  }

  async mirrorGallery(rawUrls: string[]): Promise<MirrorGalleryResult> {
    const urls: string[] = [];
    let primaryHash: string | null = null;
    let mirroredCount = 0;

    for (const rawUrl of rawUrls) {
      const result = await this.mirrorImage(rawUrl);
      if (!result) continue;
      if (!primaryHash) primaryHash = result.hash;
      if (!urls.includes(result.publicUrl)) urls.push(result.publicUrl);
      if (result.mirrored) mirroredCount++;
    }

    return { urls, primaryHash, mirroredCount };
  }
}
