import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const FILE_ID_PATTERN = /^[A-Za-z0-9_-]{5,128}$/;

export async function GET(request: NextRequest) {
  try {
    const authHeader = request.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        {
          code: 'DRIVE_AUTH_REQUIRED',
          error: 'Googleドライブのアクセストークンがありません。',
        },
        { status: 401 },
      );
    }

    const accessToken = authHeader.slice('Bearer '.length).trim();
    if (!accessToken || accessToken.length > 4096) {
      return NextResponse.json(
        {
          code: 'DRIVE_TOKEN_INVALID',
          error: 'Googleドライブのアクセストークンが不正です。',
        },
        { status: 401 },
      );
    }

    const fileId = (request.nextUrl.searchParams.get('fileId') || '').trim();
    if (!FILE_ID_PATTERN.test(fileId)) {
      return NextResponse.json(
        {
          code: 'INVALID_FILE_ID',
          error: '有効な Googleドライブ ファイルID を指定してください。',
        },
        { status: 400 },
      );
    }

    const driveRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        cache: 'no-store',
      },
    );

    if (!driveRes.ok) {
      const errorText = await driveRes.text().catch(() => '');
      return NextResponse.json(
        {
          code:
            driveRes.status === 401
              ? 'DRIVE_TOKEN_EXPIRED'
              : 'DRIVE_DOWNLOAD_FAILED',
          error:
            errorText ||
            `Googleドライブからのファイル取得に失敗しました (HTTP ${driveRes.status})。`,
        },
        { status: driveRes.status >= 400 ? driveRes.status : 502 },
      );
    }

    const contentType =
      driveRes.headers.get('content-type') || 'application/octet-stream';
    const arrayBuffer = await driveRes.arrayBuffer();

    return new NextResponse(arrayBuffer, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'private, max-age=300',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return NextResponse.json(
      {
        code: 'DRIVE_DOWNLOAD_ERROR',
        error:
          error instanceof Error
            ? error.message
            : 'Googleドライブからのファイル取得中にエラーが発生しました。',
      },
      { status: 500 },
    );
  }
}
