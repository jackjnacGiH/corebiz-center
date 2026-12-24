/** Uniform upload image standard for CoreBiz Center (products & product-groups):
 * WebP, max 1200x1200 px (never upscale), adaptive quality 0.86..0.70 targeting <= 200 KB.
 * Skips GIF, APNG animation, and already-compliant WebP (<= 200 KB).
 * Falls back safely to the original file on any browser encoder error. */
export const IMAGE_STANDARD_MAX_DIM = 1200;
export const IMAGE_STANDARD_TARGET_BYTES = 204_800; // 200 KB
export const IMAGE_STANDARD_QUALITY_STEPS = [0.86, 0.82, 0.78, 0.74, 0.70] as const;

export async function optimizeProductImage(file: File): Promise<File> {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file;
    if (file.type === 'image/webp' && file.size <= IMAGE_STANDARD_TARGET_BYTES) return file;
    let bitmap: ImageBitmap | undefined;
    try {
        if (file.type === 'image/png') {
            // APNG must not silently turn into a still image.
            const header = new Uint8Array(await file.arrayBuffer());
            for (let i = 8; i + 12 <= header.length;) {
                const size = new DataView(header.buffer).getUint32(i);
                if (String.fromCharCode(...header.subarray(i + 4, i + 8)) === 'acTL') return file;
                if (size > header.length - i - 12) return file;
                i += size + 12;
            }
        }
        bitmap = await createImageBitmap(file);
        const ratio = Math.min(1, IMAGE_STANDARD_MAX_DIM / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(bitmap.width * ratio));
        canvas.height = Math.max(1, Math.round(bitmap.height * ratio));
        const context = canvas.getContext('2d');
        if (!context) return file;
        context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

        let best: Blob | null = null;
        for (const q of IMAGE_STANDARD_QUALITY_STEPS) {
            const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', q));
            if (!blob || blob.type !== 'image/webp') return file;
            best = blob;
            if (blob.size <= IMAGE_STANDARD_TARGET_BYTES) break;
        }
        if (!best) return file;
        // For WebP originals that did not get smaller, keep the original.
        if (file.type === 'image/webp' && best.size >= file.size) return file;
        // For non-WebP (JPG/PNG), convert to WebP unless WebP somehow grew larger than a tiny original.
        if (file.size <= IMAGE_STANDARD_TARGET_BYTES && best.size >= file.size) return file;
        return new File([best], file.name.replace(/\.[^.]+$/, '') + '.webp', { type: 'image/webp', lastModified: file.lastModified });
    } catch { return file; }
    finally { bitmap?.close(); }
}
