import { supabase } from './supabase'

/** Shrink a photo to at most 800 px wide (JPEG), upload it to the ad-images bucket in the user's folder, return its public link. */
export async function uploadAdImage(file: File, userId: string): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error('Use a JPG, PNG or WebP photo.')
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 800 / bitmap.width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  const blob: Blob = await new Promise((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error('Could not read that photo.'))), 'image/jpeg', 0.82))
  if (blob.size > 1024 * 1024) throw new Error('That photo is too large. Try a smaller one.')
  const path = `${userId}/${Date.now()}.jpg`
  const { error } = await supabase.storage.from('ad-images').upload(path, blob, { contentType: 'image/jpeg', upsert: false })
  if (error && /row-level security|policy/i.test(error.message)) throw new Error('You have reached the limit of 40 saved ad photos. Remove an old ad photo first, or ask Treasure Route for more room.')
  if (error) throw error
  return supabase.storage.from('ad-images').getPublicUrl(path).data.publicUrl
}
