/**
 * HStorageの署名付きアップロード／ダウンロード関数
 *
 * - React、Expressなどのフレームワークには依存しません。
 * - 現在のGoogle AI Studioアプリで動作確認した次の処理を抽出しています。
 *   1. AES-GCM認証ヘッダー生成
 *   2. POST /upload/v1/presigned
 *   3. presigned_urlへの画像PUT
 *   4. GET /file/info?external_id=...
 *   5. 署名付きURLからのダウンロード
 *
 * 重要:
 * HSTORAGE_API_KEY、HSTORAGE_SECRET_KEY、HSTORAGE_EMAILをReactの
 * クライアントコードやNEXT_PUBLIC_*環境変数へ入れないでください。
 * このファイルは、サーバー処理（Next.js Route Handler等）だけで実行します。
 */

const DEFAULT_API_BASE_URL = 'https://api.hstorage.io';

export type HStorageCredentials = {
  apiKey: string;
  secretKey: string;
  email: string;
};

export type HStorageEnvironment = {
  HSTORAGE_API_KEY?: string;
  HSTORAGE_SECRET_KEY?: string;
  HSTORAGE_EMAIL?: string;
};

export type HStoragePresignedUpload = {
  presigned_url?: string;
  external_id?: string;
  file_name?: string;
  share_url?: string;
  direct_url?: string;
  sseKey?: string;
  sseMD5?: string;
  sse_key?: string;
  sse_md5?: string;
};

export type HStorageFileInfo = {
  download_url?: string;
  url?: string;
  file_name?: string;
  original_file_name?: string;
};

export type HStorageUploadResult = {
  provider: 'hstorage.io';
  externalId: string;
  fileName: string;
  shareUrl: string | null;
  directUrl: string | null;
  message: string;
};

export type HStorageDownload = {
  externalId: string;
  fileName: string;
  contentType: string;
  blob: Blob;
};

export type HStorageClientOptions = {
  apiBaseUrl?: string;
  fetchImplementation?: typeof fetch;
};

export class HStorageError extends Error {
  readonly code: string;
  readonly status?: number;

  constructor(code: string, message: string, status?: number) {
    super(message);
    this.name = 'HStorageError';
    this.code = code;
    this.status = status;
  }
}

function cleanCredential(value: string | undefined): string {
  return (value || '').trim();
}

/**
 * サーバー側のprocess.envなどから認証情報を読み取ります。
 * 値が不足している場合は例外にします。
 */
export function getHStorageCredentials(
  environment: HStorageEnvironment,
): HStorageCredentials {
  const apiKey = cleanCredential(environment.HSTORAGE_API_KEY);
  const secretKey = cleanCredential(environment.HSTORAGE_SECRET_KEY);
  const email = cleanCredential(environment.HSTORAGE_EMAIL);

  if (!apiKey || !secretKey || !email) {
    throw new HStorageError(
      'HSTORAGE_NOT_CONFIGURED',
      'HSTORAGE_API_KEY、HSTORAGE_SECRET_KEY、HSTORAGE_EMAILをSecretsに設定してください。',
    );
  }

  return { apiKey, secretKey, email };
}

export function isHStorageConfigured(
  environment: HStorageEnvironment,
): boolean {
  return Boolean(
    cleanCredential(environment.HSTORAGE_API_KEY) &&
      cleanCredential(environment.HSTORAGE_SECRET_KEY) &&
      cleanCredential(environment.HSTORAGE_EMAIL),
  );
}

function getCrypto(): Crypto {
  if (!globalThis.crypto?.subtle) {
    throw new HStorageError(
      'WEB_CRYPTO_UNAVAILABLE',
      'この実行環境ではWeb Crypto APIを使用できません。',
    );
  }
  return globalThis.crypto;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

function validateSecretKey(secretKeyBytes: Uint8Array): void {
  if (![16, 24, 32].includes(secretKeyBytes.byteLength)) {
    throw new HStorageError(
      'INVALID_SECRET_KEY_LENGTH',
      `HSTORAGE_SECRET_KEYはUTF-8換算で16、24、32バイトのいずれかである必要があります（現在${secretKeyBytes.byteLength}バイト）。`,
    );
  }
}

/**
 * HStorage公式CLIと同じ形式の認証ヘッダーを生成します。
 *
 * Web CryptoのAES-GCM暗号化結果はciphertext+authTagです。
 * 12バイトnonceを使用し、双方をhex文字列に変換します。
 */
export async function generateHStorageAuthHeaders(
  credentials: HStorageCredentials,
): Promise<Record<string, string>> {
  const webCrypto = getCrypto();
  const textEncoder = new TextEncoder();
  const secretKeyBytes = textEncoder.encode(credentials.secretKey);
  validateSecretKey(secretKeyBytes);

  const nonce = webCrypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await webCrypto.subtle.importKey(
    'raw',
    secretKeyBytes,
    { name: 'AES-GCM' },
    false,
    ['encrypt'],
  );
  const ciphertextWithAuthTag = await webCrypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: nonce,
      tagLength: 128,
    },
    cryptoKey,
    textEncoder.encode(credentials.apiKey),
  );

  return {
    accept: 'application/json',
    'content-type': 'application/json',
    'x-eu-api-key': bytesToHex(new Uint8Array(ciphertextWithAuthTag)),
    'x-eu-email': credentials.email,
    'x-eu-nonce': bytesToHex(nonce),
  };
}

function getFetch(options?: HStorageClientOptions): typeof fetch {
  const fetchFunction = options?.fetchImplementation || globalThis.fetch;
  if (!fetchFunction) {
    throw new HStorageError(
      'FETCH_UNAVAILABLE',
      'この実行環境ではfetchを使用できません。',
    );
  }
  return fetchFunction;
}

function getApiBaseUrl(options?: HStorageClientOptions): string {
  return (options?.apiBaseUrl || DEFAULT_API_BASE_URL).replace(/\/+$/, '');
}

function parseResponseBody(text: string): unknown {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function compactText(value: string): string {
  return value.replace(/\s+/g, ' ').trim().slice(0, 500);
}

function readErrorMessage(payload: unknown, fallback: string): string {
  if (typeof payload === 'string' && payload.trim()) {
    return compactText(payload);
  }

  if (payload && typeof payload === 'object') {
    const object = payload as Record<string, unknown>;
    for (const key of ['message', 'msg', 'error']) {
      if (typeof object[key] === 'string' && object[key].trim()) {
        return compactText(object[key]);
      }
    }

    if (object.error && typeof object.error === 'object') {
      const nestedError = object.error as Record<string, unknown>;
      if (
        typeof nestedError.message === 'string' &&
        nestedError.message.trim()
      ) {
        return compactText(nestedError.message);
      }
    }
  }

  return fallback;
}

function unwrapData<T>(payload: T | { data?: T }): T {
  if (payload && typeof payload === 'object' && 'data' in payload) {
    const wrapped = payload as { data?: T };
    if (wrapped.data) return wrapped.data;
  }
  return payload as T;
}

async function requestHStorage<T>(
  pathname: string,
  request: {
    method: 'GET' | 'POST';
    body?: unknown;
  },
  credentials: HStorageCredentials,
  options?: HStorageClientOptions,
): Promise<T> {
  const fetchFunction = getFetch(options);
  const response = await fetchFunction(`${getApiBaseUrl(options)}${pathname}`, {
    method: request.method,
    headers: await generateHStorageAuthHeaders(credentials),
    body:
      request.body === undefined ? undefined : JSON.stringify(request.body),
  });
  const payload = parseResponseBody(await response.text());

  if (!response.ok) {
    throw new HStorageError(
      'HSTORAGE_API_ERROR',
      `HStorage API ${response.status}: ${readErrorMessage(
        payload,
        response.statusText || 'Request failed.',
      )}`,
      response.status,
    );
  }

  return payload as T;
}

/**
 * HStorageからアップロード用の署名付きURLを取得します。
 */
export async function createHStoragePresignedUpload(
  fileName: string,
  credentials: HStorageCredentials,
  options?: HStorageClientOptions,
): Promise<HStoragePresignedUpload> {
  if (!fileName.trim()) {
    throw new HStorageError(
      'FILE_NAME_REQUIRED',
      'アップロードするファイル名が必要です。',
    );
  }

  const rawResult = await requestHStorage<
    HStoragePresignedUpload | { data?: HStoragePresignedUpload }
  >(
    '/upload/v1/presigned',
    {
      method: 'POST',
      body: {
        file_name: fileName,
        is_guest: false,
        is_encrypt: false,
      },
    },
    credentials,
    options,
  );
  const result = unwrapData<HStoragePresignedUpload>(rawResult);

  if (!result.presigned_url || !result.external_id) {
    throw new HStorageError(
      'INVALID_PRESIGNED_RESPONSE',
      'HStorageからpresigned_urlまたはexternal_idが返されませんでした。',
    );
  }

  return result;
}

/**
 * File/BlobをHStorageへアップロードします。
 *
 * この関数が成功を返すのはpresigned_urlへのPUTが成功した場合だけです。
 */
export async function uploadImageFileToHStorage(
  file: Blob & { name?: string },
  credentials: HStorageCredentials,
  options?: HStorageClientOptions & { fileName?: string },
): Promise<HStorageUploadResult> {
  const fileName = (options?.fileName || file.name || '').trim();
  if (!fileName) {
    throw new HStorageError(
      'FILE_NAME_REQUIRED',
      '画像のファイル名を指定してください。',
    );
  }
  if (file.type && !file.type.toLowerCase().startsWith('image/')) {
    throw new HStorageError(
      'IMAGE_REQUIRED',
      '画像ファイルだけアップロードできます。',
    );
  }

  const presigned = await createHStoragePresignedUpload(
    fileName,
    credentials,
    options,
  );
  const putHeaders: Record<string, string> = {
    'content-type': file.type || 'application/octet-stream',
  };
  const sseKey = presigned.sseKey || presigned.sse_key;
  const sseMd5 = presigned.sseMD5 || presigned.sse_md5;

  if (sseKey) {
    putHeaders['x-amz-server-side-encryption-customer-algorithm'] = 'AES256';
    putHeaders['x-amz-server-side-encryption-customer-key'] = sseKey;
    if (sseMd5) {
      putHeaders['x-amz-server-side-encryption-customer-key-md5'] = sseMd5;
    }
  }

  const putResponse = await getFetch(options)(presigned.presigned_url!, {
    method: 'PUT',
    headers: putHeaders,
    body: file,
  });

  if (!putResponse.ok) {
    const payload = parseResponseBody(
      await putResponse.text().catch(() => ''),
    );
    throw new HStorageError(
      'HSTORAGE_UPLOAD_FAILED',
      `署名付きURLへのPUTに失敗しました (${putResponse.status}): ${readErrorMessage(
        payload,
        putResponse.statusText || 'Request failed.',
      )}`,
      putResponse.status,
    );
  }

  return {
    provider: 'hstorage.io',
    externalId: presigned.external_id!,
    fileName: presigned.file_name || fileName,
    shareUrl: presigned.share_url || null,
    directUrl: presigned.direct_url || null,
    message: 'HStorageへのアップロードが完了しました。',
  };
}

/**
 * 画像・PDF等の資料ファイルをHStorageへアップロードします。
 */
export async function uploadFileToHStorage(
  file: Blob & { name?: string },
  credentials: HStorageCredentials,
  options?: HStorageClientOptions & { fileName?: string },
): Promise<HStorageUploadResult> {
  const fileName = (options?.fileName || file.name || '').trim();
  if (!fileName) {
    throw new HStorageError(
      'FILE_NAME_REQUIRED',
      'アップロードするファイル名を指定してください。',
    );
  }

  const presigned = await createHStoragePresignedUpload(
    fileName,
    credentials,
    options,
  );
  const putHeaders: Record<string, string> = {
    'content-type': file.type || 'application/octet-stream',
  };
  const sseKey = presigned.sseKey || presigned.sse_key;
  const sseMd5 = presigned.sseMD5 || presigned.sse_md5;

  if (sseKey) {
    putHeaders['x-amz-server-side-encryption-customer-algorithm'] = 'AES256';
    putHeaders['x-amz-server-side-encryption-customer-key'] = sseKey;
    if (sseMd5) {
      putHeaders['x-amz-server-side-encryption-customer-key-md5'] = sseMd5;
    }
  }

  const putResponse = await getFetch(options)(presigned.presigned_url!, {
    method: 'PUT',
    headers: putHeaders,
    body: file,
  });

  if (!putResponse.ok) {
    const payload = parseResponseBody(
      await putResponse.text().catch(() => ''),
    );
    throw new HStorageError(
      'HSTORAGE_UPLOAD_FAILED',
      `署名付きURLへのPUTに失敗しました (${putResponse.status}): ${readErrorMessage(
        payload,
        putResponse.statusText || 'Request failed.',
      )}`,
      putResponse.status,
    );
  }

  return {
    provider: 'hstorage.io',
    externalId: presigned.external_id!,
    fileName: presigned.file_name || fileName,
    shareUrl: presigned.share_url || null,
    directUrl: presigned.direct_url || null,
    message: 'HStorageへのアップロードが完了しました。',
  };
}

/**
 * external_idからHStorageのファイル情報を取得します。
 */
export async function getHStorageFileInfo(
  externalId: string,
  credentials: HStorageCredentials,
  options?: HStorageClientOptions,
): Promise<HStorageFileInfo> {
  if (!/^[A-Za-z0-9_-]{8,128}$/.test(externalId)) {
    throw new HStorageError(
      'INVALID_EXTERNAL_ID',
      'HStorageのexternal_idが不正です。',
    );
  }

  const rawResult = await requestHStorage<
    HStorageFileInfo | { data?: HStorageFileInfo }
  >(
    `/file/info?external_id=${encodeURIComponent(externalId)}`,
    { method: 'GET' },
    credentials,
    options,
  );
  return unwrapData<HStorageFileInfo>(rawResult);
}

/**
 * external_idから、その時点で有効な署名付きダウンロードURLを取得します。
 * このURLは期限付きなのでデータベースへ保存しないでください。
 */
export async function getHStorageSignedDownloadUrl(
  externalId: string,
  credentials: HStorageCredentials,
  options?: HStorageClientOptions,
): Promise<{
  url: string;
  fileInfo: HStorageFileInfo;
}> {
  const fileInfo = await getHStorageFileInfo(
    externalId,
    credentials,
    options,
  );
  const url =
    fileInfo.download_url ||
    (fileInfo.url
      ? `${fileInfo.url}${fileInfo.url.includes('?') ? '&' : '?'}download=true`
      : null);

  if (!url) {
    throw new HStorageError(
      'DOWNLOAD_URL_NOT_FOUND',
      'HStorageから署名付きダウンロードURLが返されませんでした。',
    );
  }

  return { url, fileInfo };
}

function inferContentType(
  responseContentType: string | null,
  fileInfo: HStorageFileInfo,
): string {
  const normalized =
    responseContentType?.split(';', 1)[0].trim().toLowerCase() || '';
  if (normalized && normalized !== 'application/octet-stream') {
    return responseContentType as string;
  }

  const fileName = fileInfo.original_file_name || fileInfo.file_name || '';
  const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase();
  const mimeTypes: Record<string, string> = {
    '.avif': 'image/avif',
    '.gif': 'image/gif',
    '.jpeg': 'image/jpeg',
    '.jpg': 'image/jpeg',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain; charset=utf-8',
    '.csv': 'text/csv; charset=utf-8',
    '.doc': 'application/msword',
    '.docx':
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.xls': 'application/vnd.ms-excel',
    '.xlsx':
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.ppt': 'application/vnd.ms-powerpoint',
    '.pptx':
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  };
  return mimeTypes[extension] || 'application/octet-stream';
}

/**
 * 最新の署名付きURLを取得し、ファイル本体をBlobとしてダウンロードします。
 */
export async function getHStorageDownload(
  externalId: string,
  credentials: HStorageCredentials,
  options?: HStorageClientOptions,
): Promise<HStorageDownload> {
  const { url, fileInfo } = await getHStorageSignedDownloadUrl(
    externalId,
    credentials,
    options,
  );
  const response = await getFetch(options)(url);

  if (!response.ok) {
    const payload = parseResponseBody(await response.text().catch(() => ''));
    throw new HStorageError(
      'HSTORAGE_DOWNLOAD_FAILED',
      `署名付きURLからのダウンロードに失敗しました (${response.status}): ${readErrorMessage(
        payload,
        response.statusText || 'Request failed.',
      )}`,
      response.status,
    );
  }

  const bytes = await response.arrayBuffer();
  const contentType = inferContentType(
    response.headers.get('content-type'),
    fileInfo,
  );
  return {
    externalId,
    fileName:
      fileInfo.original_file_name ||
      fileInfo.file_name ||
      `${externalId}.bin`,
    contentType,
    blob: new Blob([bytes], { type: contentType }),
  };
}
