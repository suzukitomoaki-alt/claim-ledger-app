import { NextResponse } from 'next/server';
import {
  getHStorageCredentials,
  HStorageError,
  uploadFileToHStorage,
  uploadImageFileToHStorage,
} from '@/lib/hstorage-integration';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024; // 20 MB

const ALLOWED_EXTENSIONS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.svg',
  '.pdf',
  '.doc',
  '.docx',
  '.xls',
  '.xlsx',
  '.ppt',
  '.pptx',
  '.csv',
  '.txt',
]);

const ALLOWED_MIME_PREFIXES = ['image/'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
]);

function inferMimeType(file: File): string {
  if (file.type && file.type.trim()) {
    return file.type.trim().toLowerCase();
  }
  const lowerName = file.name.toLowerCase();
  if (lowerName.endsWith('.pdf')) return 'application/pdf';
  if (lowerName.endsWith('.png')) return 'image/png';
  if (lowerName.endsWith('.jpg') || lowerName.endsWith('.jpeg')) {
    return 'image/jpeg';
  }
  if (lowerName.endsWith('.webp')) return 'image/webp';
  if (lowerName.endsWith('.gif')) return 'image/gif';
  if (lowerName.endsWith('.csv')) return 'text/csv';
  if (lowerName.endsWith('.txt')) return 'text/plain';
  return 'application/octet-stream';
}

export async function POST(request: Request) {
  try {
    const credentials = getHStorageCredentials({
      HSTORAGE_API_KEY: process.env.HSTORAGE_API_KEY,
      HSTORAGE_SECRET_KEY: process.env.HSTORAGE_SECRET_KEY,
      HSTORAGE_EMAIL: process.env.HSTORAGE_EMAIL,
    });
    const formData = await request.formData();
    const file = formData.get('file');

    if (!(file instanceof File)) {
      return NextResponse.json(
        {
          error: 'アップロードする資料ファイルが見つかりません。',
          code: 'FILE_MISSING',
        },
        { status: 400 },
      );
    }

    if (file.size === 0) {
      return NextResponse.json(
        {
          error: '空のファイルはアップロードできません。',
          code: 'EMPTY_FILE',
        },
        { status: 400 },
      );
    }

    if (file.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          error: 'ファイルサイズは20MB以下にしてください。',
          code: 'FILE_TOO_LARGE',
        },
        { status: 413 },
      );
    }

    const mimeType = inferMimeType(file);
    const dotIdx = file.name.lastIndexOf('.');
    const ext = dotIdx >= 0 ? file.name.slice(dotIdx).toLowerCase() : '';

    const isAllowedMime =
      ALLOWED_MIME_PREFIXES.some((prefix) => mimeType.startsWith(prefix)) ||
      ALLOWED_EXACT_MIMES.has(mimeType);
    const isAllowedExt = ALLOWED_EXTENSIONS.has(ext);

    if (!isAllowedMime && !isAllowedExt) {
      return NextResponse.json(
        {
          error:
            '画像（PNG/JPEG/WebP/GIF）またはPDF・Office資料（PDF/Word/Excel/CSV/TXT）のみアップロードできます。',
          code: 'UNSUPPORTED_FILE_TYPE',
        },
        { status: 400 },
      );
    }

    const isImage = mimeType.startsWith('image/');
    const result = isImage
      ? await uploadImageFileToHStorage(file, credentials, {
          fileName: file.name,
        })
      : await uploadFileToHStorage(file, credentials, {
          fileName: file.name,
        });

    // 期限付きURLではなくexternalIdとファイル名・MIMEタイプだけを返す
    return NextResponse.json({
      provider: result.provider,
      externalId: result.externalId,
      fileName: result.fileName,
      mimeType,
      message: result.message,
    });
  } catch (error) {
    if (error instanceof HStorageError) {
      const status =
        error.code === 'HSTORAGE_NOT_CONFIGURED'
          ? 503
          : error.status && error.status >= 400
            ? error.status
            : 400;
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        { status },
      );
    }

    const rawMsg = error instanceof Error ? error.message : '';
    const friendlyMsg =
      rawMsg === 'fetch failed' || rawMsg.toLowerCase().includes('fetch failed')
        ? 'HStorageサーバーへの接続に失敗しました。しばらく待ってから再度お試しください。'
        : rawMsg ||
          'HStorageへのファイルアップロード中に予期せぬエラーが発生しました。';

    return NextResponse.json(
      {
        error: friendlyMsg,
        code: 'UPLOAD_UNEXPECTED_ERROR',
      },
      { status: 500 },
    );
  }
}
