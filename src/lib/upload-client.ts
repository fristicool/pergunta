export interface UploadedAssetResult {
  key: string;
  publicUrl: string;
}

export type UploadedFormFileResult =
  | {
      mode: 'r2';
      key: string;
      name: string;
      size: number;
      type: string;
    }
  | {
      mode: 'inline';
    };

export async function uploadBuilderAsset(
  formId: string,
  kind: 'cover' | 'image',
  file: File
): Promise<UploadedAssetResult> {
  const contentType = file.type || 'application/octet-stream';
  if (!/^image\/[a-z0-9.+-]+$/i.test(contentType)) {
    throw new Error('Only image files are supported');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image must be 10 MB or smaller');
  }

  const formData = new FormData();
  formData.append('formId', formId);
  formData.append('kind', kind);
  formData.append('file', file, file.name || 'image.png');

  const res = await fetch('/api/uploads/direct', {
    method: 'POST',
    body: formData,
  });

  const data = (await res.json().catch(() => null)) as {
    configured?: boolean;
    key?: string;
    publicUrl?: string;
    error?: string;
  } | null;

  if (res.status === 501) {
    throw new Error('Configure R2 env vars to upload images directly');
  }

  if (!res.ok || !data?.key || !data.publicUrl) {
    throw new Error(data?.error || `Image upload failed (HTTP ${res.status})`);
  }

  return {
    key: data.key,
    publicUrl: data.publicUrl,
  };
}

export async function uploadFormFile(
  formId: string,
  blockKey: string,
  file: File | Blob,
  filename?: string
): Promise<UploadedFormFileResult> {
  const resolvedName =
    filename || (file instanceof File && file.name ? file.name : 'upload');
  const contentType = file.type || 'application/octet-stream';

  const presignRes = await fetch(`/api/forms/${formId}/uploads/presign`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      blockKey,
      filename: resolvedName,
      contentType,
      size: file.size,
    }),
  });

  const presignData = (await presignRes.json().catch(() => null)) as {
    mode?: string;
    uploadUrl?: string;
    key?: string;
    error?: string;
  } | null;

  if (!presignRes.ok) {
    throw new Error(presignData?.error || 'Could not prepare upload');
  }

  if (presignData?.mode !== 'r2') {
    return { mode: 'inline' };
  }

  if (presignData.uploadUrl && presignData.key) {
    try {
      const putRes = await fetch(presignData.uploadUrl, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: file,
      });
      if (putRes.ok) {
        return {
          mode: 'r2',
          key: presignData.key,
          name: resolvedName,
          size: file.size,
          type: contentType,
        };
      }
    } catch {
      // Cross-origin PUT to R2 blocked (e.g. missing CORS policy); fall back to same-origin upload
    }
  }

  const formData = new FormData();
  formData.append('blockKey', blockKey);
  formData.append('file', file, resolvedName);

  const directRes = await fetch(`/api/forms/${formId}/uploads/direct`, {
    method: 'POST',
    body: formData,
  });

  const directData = (await directRes.json().catch(() => null)) as {
    mode?: string;
    key?: string;
    error?: string;
  } | null;

  if (!directRes.ok) {
    throw new Error(
      directData?.error || `Cloud upload failed (HTTP ${directRes.status})`
    );
  }

  if (directData?.mode === 'r2' && directData.key) {
    return {
      mode: 'r2',
      key: directData.key,
      name: resolvedName,
      size: file.size,
      type: contentType,
    };
  }

  return { mode: 'inline' };
}
