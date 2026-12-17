export interface UploadedAssetResult {
  key: string;
  publicUrl: string;
}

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

  const presignRes = await fetch('/api/uploads/presign', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      formId,
      kind,
      filename: file.name,
      contentType,
      size: file.size,
    }),
  });

  const presignData = (await presignRes.json().catch(() => null)) as {
    configured?: boolean;
    uploadUrl?: string;
    key?: string;
    publicUrl?: string;
    error?: string;
  } | null;

  if (presignRes.status === 501) {
    throw new Error('Configure R2 env vars to upload images directly');
  }

  if (
    !presignRes.ok ||
    !presignData?.uploadUrl ||
    !presignData.key ||
    !presignData.publicUrl
  ) {
    throw new Error(presignData?.error || 'Could not prepare image upload');
  }

  const putRes = await fetch(presignData.uploadUrl, {
    method: 'PUT',
    headers: { 'Content-Type': contentType },
    body: file,
  });

  if (!putRes.ok) {
    throw new Error(`Cloud upload failed (HTTP ${putRes.status})`);
  }

  return {
    key: presignData.key,
    publicUrl: presignData.publicUrl,
  };
}
