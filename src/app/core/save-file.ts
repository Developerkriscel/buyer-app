import { HttpErrorResponse } from '@angular/common/http';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

/** The folder in the phone's Documents where downloaded files go. */
const DOCUMENTS_FOLDER = 'Buyer Connect';

export type SaveResult =
  /** Browser: the download started. */
  | { kind: 'downloaded' }
  /** Android: written to Documents/Buyer Connect. `uri` can be passed to shareFile. */
  | { kind: 'saved'; uri: string; location: string }
  /** Android: could not write to Documents (storage permission denied on Android 10 and older,
   *  or a file of that name left by an earlier install), so the share sheet was offered instead. */
  | { kind: 'shared' };

/**
 * Saves a file the app downloaded. In the browser this is an ordinary download.
 * On Android the file goes to Documents/Buyer Connect, where the Files app shows it.
 */
export async function saveFile(blob: Blob, fileName: string): Promise<SaveResult> {
  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return { kind: 'downloaded' };
  }

  // Without an encoding, Filesystem treats the data as base64 and writes the bytes.
  const data = await blobToBase64(blob);
  try {
    const { uri } = await Filesystem.writeFile({
      path: `${DOCUMENTS_FOLDER}/${fileName}`,
      data,
      directory: Directory.Documents,
      recursive: true
    });
    return { kind: 'saved', uri, location: `Documents/${DOCUMENTS_FOLDER}` };
  } catch {
    const { uri } = await Filesystem.writeFile({ path: fileName, data, directory: Directory.Cache });
    await shareFile(uri, fileName);
    return { kind: 'shared' };
  }
}

/** Opens the Android share sheet for a saved file: save to Drive, send on WhatsApp or email, and so on. */
export async function shareFile(uri: string, title: string) {
  try {
    await Share.share({ title, files: [uri], dialogTitle: title });
  } catch (error) {
    // Closing the share sheet without choosing an app is not an error.
    if (!/cancel/i.test(String((error as { message?: string } | null)?.message ?? error))) throw error;
  }
}

/**
 * The server's error message from a failed file download. With responseType 'blob' the
 * JSON error body arrives as a Blob, which apiErrorMessage cannot read.
 */
export async function blobErrorMessage(error: unknown): Promise<string | null> {
  if (!(error instanceof HttpErrorResponse) || !(error.error instanceof Blob)) return null;
  try {
    return JSON.parse(await error.error.text())?.error || null;
  } catch {
    return null;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',', 2)[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
