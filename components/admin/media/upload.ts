import { publicEnv } from '@/lib/env';
import {
  createMediaUploadUrlAction,
  finalizeMediaUploadAction,
  uploadMediaAction,
} from '@/lib/media/actions';
import { DIRECT_UPLOAD_THRESHOLD, MEDIA_MAX_BYTES, type MediaItem } from '@/lib/media/types';
import { fail, type ActionResult } from '@/lib/utils';

export type UploadState = {
  id: string;
  name: string;
  status: 'queued' | 'uploading' | 'processing' | 'done' | 'error';
  /** 0–100 while bytes are being sent; null while the server is processing */
  percent: number | null;
  error?: string;
};

/**
 * Upload one file to the media library (browser side).
 *  · small files → one Server Action call (validated + processed on the server)
 *  · large files → signed URL straight to Storage with real byte progress, then a
 *    second call that validates the stored bytes and publishes the library record
 */
export async function uploadFile(
  file: File,
  folder: string,
  onProgress: (patch: Partial<UploadState>) => void,
): Promise<ActionResult<MediaItem>> {
  if (file.size > MEDIA_MAX_BYTES) return fail('File is too large (max 50 MB).');
  try {
    if (file.size <= DIRECT_UPLOAD_THRESHOLD) {
      onProgress({ status: 'processing', percent: null });
      const formData = new FormData();
      formData.set('file', file);
      formData.set('folder', folder);
      return await uploadMediaAction(formData);
    }
    onProgress({ status: 'uploading', percent: 0 });
    const start = await createMediaUploadUrlAction({ size: file.size, type: file.type });
    if (!start.ok) return start;
    await putWithProgress(start.data.signedUrl, file, (percent) =>
      onProgress({ status: 'uploading', percent }),
    );
    onProgress({ status: 'processing', percent: null });
    return await finalizeMediaUploadAction({ path: start.data.path, name: file.name, folder });
  } catch {
    return fail('Upload failed. Check your connection and try again.');
  }
}

/** Same request supabase-js `uploadToSignedUrl` sends, but through XHR so we get upload progress. */
function putWithProgress(url: string, file: File, onPercent: (percent: number) => void): Promise<void> {
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('cacheControl', '31536000');
    body.append('', file);
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.setRequestHeader('x-upsert', 'false');
    const anonKey = publicEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (anonKey) {
      xhr.setRequestHeader('apikey', anonKey);
      xhr.setRequestHeader('Authorization', `Bearer ${anonKey}`);
    }
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) onPercent(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () =>
      xhr.status >= 200 && xhr.status < 300 ? resolve() : reject(new Error(xhr.responseText));
    xhr.onerror = () => reject(new Error('network'));
    xhr.send(body);
  });
}
