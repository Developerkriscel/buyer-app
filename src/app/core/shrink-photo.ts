/**
 * Makes a photo quicker to upload: at most `maxSide` pixels on its longer side, saved as JPEG.
 * A file this browser cannot decode (for example HEIC on some phones), or one that would not get
 * smaller, is returned unchanged.
 */
export async function shrinkPhoto(file: File, maxSide = 1600, quality = 0.82): Promise<File> {
  // Some Android galleries give a photo no type: it is still tried as an image.
  if ((file.type && !file.type.startsWith('image/')) || file.type === 'image/gif') return file;
  let bitmap: ImageBitmap;
  try {
    // Turns the photo upright from its EXIF orientation, as a camera photo needs.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    return file;
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) {
    bitmap.close();
    return file;
  }
  // JPEG has no transparency: a transparent PNG gets a white background, not a black one.
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
  if (!blob || blob.size >= file.size) return file;
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
  return new File([blob], `${baseName}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
}

/**
 * A profile photo: the middle square of the photo, `side` pixels across, as JPEG, turned upright from
 * its EXIF orientation. Throws when this browser cannot read the file as an image (e.g. HEIC on some phones).
 */
export async function squarePhoto(file: File, side = 512, quality = 0.86): Promise<Blob> {
  if (file.type && !file.type.startsWith('image/')) throw new Error('not-an-image');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const crop = Math.min(bitmap.width, bitmap.height);
    const size = Math.max(1, Math.min(side, crop));
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('no-canvas');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, size, size);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, (bitmap.width - crop) / 2, (bitmap.height - crop) / 2, crop, crop, 0, 0, size, size);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (!blob) throw new Error('no-blob');
    return blob;
  } finally {
    bitmap.close();
  }
}
