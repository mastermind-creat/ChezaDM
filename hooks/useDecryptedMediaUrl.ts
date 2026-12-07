import { useEffect, useState } from 'react';
import { decryptMediaToBlobUrl } from '../utils/e2ee';

export function useDecryptedMediaUrl(params: {
  url?: string;
  e2eeKey?: string;
  e2eeIv?: string;
  mimeType?: string;
  authToken?: string | null;
}): { resolvedUrl: string; isDecrypting: boolean; error: boolean } {
  const { url, e2eeKey, e2eeIv, mimeType, authToken } = params;
  const isEncrypted = Boolean(url && e2eeKey && e2eeIv);
  const [resolvedUrl, setResolvedUrl] = useState<string>(() => (isEncrypted ? '' : url || ''));
  const [isDecrypting, setIsDecrypting] = useState<boolean>(isEncrypted);
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    if (!url) {
      setResolvedUrl('');
      setIsDecrypting(false);
      setError(false);
      return;
    }
    if (!e2eeKey || !e2eeIv) {
      setResolvedUrl(url);
      setIsDecrypting(false);
      setError(false);
      return;
    }

    let cancelled = false;
    setIsDecrypting(true);
    setError(false);
    decryptMediaToBlobUrl({
      url,
      fileKeyB64: e2eeKey,
      fileIvB64: e2eeIv,
      mimeType: mimeType || 'application/octet-stream',
      authToken,
    })
      .then((blobUrl) => {
        if (!cancelled) {
          setResolvedUrl(blobUrl);
          setIsDecrypting(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setResolvedUrl('');
          setIsDecrypting(false);
          setError(true);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [url, e2eeKey, e2eeIv, mimeType, authToken]);

  return { resolvedUrl, isDecrypting, error };
}

export async function downloadMaybeEncryptedFile(params: {
  url: string;
  fileName: string;
  e2eeKey?: string;
  e2eeIv?: string;
  mimeType?: string;
  authToken?: string | null;
}): Promise<void> {
  const { url, fileName, e2eeKey, e2eeIv, mimeType, authToken } = params;
  let href = url;
  if (e2eeKey && e2eeIv) {
    href = await decryptMediaToBlobUrl({
      url,
      fileKeyB64: e2eeKey,
      fileIvB64: e2eeIv,
      mimeType: mimeType || 'application/octet-stream',
      authToken,
    });
  }
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName || 'download';
  a.rel = 'noopener noreferrer';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
