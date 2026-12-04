// In-memory cache for Google Drive media previews (never persisted to storage)

export interface DriveMediaEntry {
  objectUrl: string;
  mimeType: string;
}

const resolvedMediaMap = new Map<string, DriveMediaEntry>();
const pendingMediaMap = new Map<string, Promise<DriveMediaEntry>>();

export class DriveMediaError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'DriveMediaError';
    this.code = code;
  }
}

export function primeDriveMediaCache(
  fileId: string,
  blob: Blob,
  mimeTypeHint?: string,
): DriveMediaEntry {
  const existing = resolvedMediaMap.get(fileId);
  if (existing) {
    return existing;
  }
  const objectUrl = URL.createObjectURL(blob);
  const entry: DriveMediaEntry = {
    objectUrl,
    mimeType: blob.type || mimeTypeHint || 'application/octet-stream',
  };
  resolvedMediaMap.set(fileId, entry);
  return entry;
}

export function getCachedDriveMedia(fileId: string): DriveMediaEntry | null {
  return resolvedMediaMap.get(fileId) || null;
}

export function clearDriveMediaCache(): void {
  for (const entry of resolvedMediaMap.values()) {
    try {
      URL.revokeObjectURL(entry.objectUrl);
    } catch {
      // ignore
    }
  }
  resolvedMediaMap.clear();
  pendingMediaMap.clear();
}

export async function fetchDriveMedia(
  fileId: string,
  accessToken: string,
): Promise<DriveMediaEntry> {
  const existing = resolvedMediaMap.get(fileId);
  if (existing) {
    return existing;
  }

  const inflight = pendingMediaMap.get(fileId);
  if (inflight) {
    return inflight;
  }

  const promise = (async (): Promise<DriveMediaEntry> => {
    let response: Response | null = null;
    try {
      response = await fetch(
        `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      );
    } catch {
      // Fallback to server proxy when direct browser fetch fails
      response = await fetch(
        `/api/drive/download?fileId=${encodeURIComponent(fileId)}`,
        {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${accessToken}`,
          },
        },
      );
    }

    if (response.status === 401) {
      throw new DriveMediaError(
        'Googleドライブの認証有効期限が切れました。再認証してください。',
        'DRIVE_TOKEN_EXPIRED',
      );
    }

    if (response.status === 403) {
      let rawMessage = '';
      try {
        const text = await response.text();
        const json = JSON.parse(text) as { error?: { message?: string } | string };
        rawMessage =
          typeof json.error === 'string'
            ? json.error
            : json.error?.message || '';
      } catch {
        // ignore
      }
      if (
        rawMessage.includes('insufficient') ||
        rawMessage.includes('insufficient authentication scopes')
      ) {
        throw new DriveMediaError(
          'Googleドライブの閲覧権限（スコープ）が不足しています。認証を再確認してください。',
          'DRIVE_TOKEN_EXPIRED',
        );
      }
      throw new DriveMediaError(
        rawMessage || 'Googleドライブのファイル閲覧権限がありません。',
        'DRIVE_FORBIDDEN',
      );
    }

    if (response.status === 404) {
      throw new DriveMediaError(
        'Googleドライブ上にファイルが見つかりませんでした。',
        'DRIVE_NOT_FOUND',
      );
    }

    if (!response.ok) {
      throw new DriveMediaError(
        `Googleドライブからの画像取得に失敗しました (HTTP ${response.status})。`,
        'DRIVE_FETCH_FAILED',
      );
    }

    const blob = await response.blob();
    if (!blob || blob.size === 0) {
      throw new DriveMediaError(
        'ファイルの内容が空です。',
        'DRIVE_EMPTY_FILE',
      );
    }

    return primeDriveMediaCache(
      fileId,
      blob,
      response.headers.get('content-type') || undefined,
    );
  })().finally(() => {
    pendingMediaMap.delete(fileId);
  });

  pendingMediaMap.set(fileId, promise);
  return promise;
}
