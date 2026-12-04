import { NextRequest, NextResponse } from 'next/server';
import {
  getHStorageCredentials,
  getHStorageDownload,
  HStorageError,
} from '@/lib/hstorage-integration';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  try {
    const externalId = (
      request.nextUrl.searchParams.get('externalId') || ''
    ).trim();

    if (!externalId) {
      return NextResponse.json(
        {
          error: 'externalIdクエリパラメータが必要です。',
          code: 'EXTERNAL_ID_REQUIRED',
        },
        { status: 400 },
      );
    }

    const forceDownload =
      request.nextUrl.searchParams.get('download') === '1';

    const credentials = getHStorageCredentials({
      HSTORAGE_API_KEY: process.env.HSTORAGE_API_KEY,
      HSTORAGE_SECRET_KEY: process.env.HSTORAGE_SECRET_KEY,
      HSTORAGE_EMAIL: process.env.HSTORAGE_EMAIL,
    });
    const downloaded = await getHStorageDownload(externalId, credentials);
    const buffer = await downloaded.blob.arrayBuffer();

    const dispositionType = forceDownload ? 'attachment' : 'inline';
    const encodedName = encodeURIComponent(downloaded.fileName);

    return new NextResponse(buffer, {
      status: 200,
      headers: {
        'Content-Type': downloaded.contentType,
        'Content-Disposition': `${dispositionType}; filename*=UTF-8''${encodedName}`,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    if (error instanceof HStorageError) {
      const status =
        error.code === 'HSTORAGE_NOT_CONFIGURED'
          ? 503
          : error.code === 'INVALID_EXTERNAL_ID'
            ? 400
            : error.status && error.status >= 400
              ? error.status
              : 502;
      return NextResponse.json(
        {
          error: error.message,
          code: error.code,
        },
        { status },
      );
    }

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : 'HStorageからの画像ダウンロード中にエラーが発生しました。',
        code: 'DOWNLOAD_UNEXPECTED_ERROR',
      },
      { status: 500 },
    );
  }
}
