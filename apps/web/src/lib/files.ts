// Browser-only file handling: reads picked files into SourceItems, fixing
// phone photo rotation (EXIF) and shrinking huge camera images.
import type { SourceItem } from './pdf'

// ~A4 at 300 dpi on the long side: plenty for print, small to upload.
const MAX_IMAGE_SIDE = 3508

export const ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp,image/heic,image/heif,.pdf,.jpg,.jpeg,.png,.webp,.heic'

export async function readFileAsItem(file: File): Promise<SourceItem> {
  const lower = file.name.toLowerCase()
  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    return { kind: 'pdf', name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }
  }
  if (file.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|heif)$/.test(lower)) {
    return { kind: 'jpg', name: file.name, bytes: await normaliseImage(file) }
  }
  throw new Error(`${file.name}: only PDF and photos (JPG, PNG) are supported`)
}

/** Decodes with EXIF orientation applied, downsizes, re-encodes as JPEG. */
async function normaliseImage(file: File): Promise<Uint8Array> {
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
  } catch {
    throw new Error(`${file.name}: this image format can't be opened on this phone. Try a JPG or PDF.`)
  }
  const scale = Math.min(1, MAX_IMAGE_SIDE / Math.max(bitmap.width, bitmap.height))
  const w = Math.round(bitmap.width * scale)
  const h = Math.round(bitmap.height * scale)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas not available')
  ctx.fillStyle = '#ffffff' // transparent PNGs print on white
  ctx.fillRect(0, 0, w, h)
  ctx.drawImage(bitmap, 0, 0, w, h)
  bitmap.close()
  const blob = await new Promise<Blob | null>(res => canvas.toBlob(res, 'image/jpeg', 0.9))
  if (!blob) throw new Error(`${file.name}: could not process image`)
  return new Uint8Array(await blob.arrayBuffer())
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}
