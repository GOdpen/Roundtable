export type Crop = { zoom: number, x: number, y: number }

export async function decode(url: string) {
  const image = new Image()
  image.src = url
  try { await image.decode() } catch { throw new Error('图片无法读取，请试试 PNG、JPEG 或 WebP。') }
  return image
}

export async function resizeFile(file: File) {
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 32 * 1024 * 1024)
    throw new Error('请选择 32 MB 以内的 PNG、JPEG 或 WebP。')
  const url = URL.createObjectURL(file)
  try {
    const image = await decode(url)
    const scale = Math.min(1, 2048 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(image.width * scale)
    canvas.height = Math.round(image.height * scale)
    const ctx = canvas.getContext('2d')!
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally { URL.revokeObjectURL(url) }
}

// Crop coordinates are relative to the square, independent of the current window size.
export function frame(image: HTMLImageElement, crop: Crop) {
  const scale = crop.zoom / Math.min(image.naturalWidth, image.naturalHeight)
  const width = image.naturalWidth * scale
  const height = image.naturalHeight * scale
  const left = Math.min(0, Math.max(1 - width, (1 - width) / 2 + crop.x))
  const top = Math.min(0, Math.max(1 - height, (1 - height) / 2 + crop.y))
  return { width, height, left, top }
}

export function renderAvatar(image: HTMLImageElement, crop: Crop, size: number) {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')!
  const box = frame(image, crop)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, size * box.left, size * box.top, size * box.width, size * box.height)
  return canvas.toDataURL('image/png')
}
