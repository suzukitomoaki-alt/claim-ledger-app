import crypto from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const MAX_DRIVE_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB
const FOLDER_ID_PATTERN = /^[A-Za-z0-9_-]{5,128}$/;

function extractFolderId(rawInput: string): string {
  const trimmed = rawInput.trim();
  if (!trimmed) return '';
  if (trimmed.includes('drive.google.com')) {
    const folderMatch = trimmed.match(/\/folders\/([A-Za-z0-9_-]{5,128})/);
    if (folderMatch?.[1]) {
      return folderMatch[1];
    }
    try {
      const parsed = new URL(trimmed);
      const idParam = parsed.searchParams.get('id');
      if (idParam && FOLDER_ID_PATTERN.test(idParam)) {
        return idParam;
      }
    } catch {
      // Fall through
    }
  }
  return trimmed;
}

export async function POST(req: NextRequest) {
  try {
    const authHeader = req.headers.get('authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json(
        {
          code: 'DRIVE_AUTH_REQUIRED',
          error:
            'Googleドライブのアクセストークンがありません。「Sign in with Google」で認証してからアップロードしてください。',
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

    const formData = await req.formData();
    const fileEntry = formData.get('file');
    const folderInput = String(formData.get('folderId') || '');
    const folderId = extractFolderId(folderInput);

    if (!FOLDER_ID_PATTERN.test(folderId)) {
      return NextResponse.json(
        {
          code: 'INVALID_FOLDER_ID',
          error:
            '有効な Googleドライブ フォルダID（またはフォルダURL）を指定してください。',
        },
        { status: 400 },
      );
    }

    if (!(fileEntry instanceof File) || fileEntry.size <= 0) {
      return NextResponse.json(
        {
          code: 'FILE_REQUIRED',
          error: 'アップロードするファイルを選択してください。',
        },
        { status: 400 },
      );
    }

    if (fileEntry.size > MAX_DRIVE_UPLOAD_BYTES) {
      return NextResponse.json(
        {
          code: 'FILE_TOO_LARGE',
          error: 'Googleドライブへのアップロード上限（25MB）を超えています。',
        },
        { status: 413 },
      );
    }

    const safeFileName = (fileEntry.name || 'attachment')
      .replace(/[\r\n"]/g, '_')
      .trim()
      .slice(0, 200);
    const mimeType =
      (fileEntry.type || 'application/octet-stream')
        .replace(/[\r\n]/g, '')
        .trim()
        .slice(0, 120) || 'application/octet-stream';

    const boundary = `drive_boundary_${crypto.randomUUID().replace(/-/g, '')}`;
    const metadataJson = JSON.stringify({
      name: safeFileName,
      parents: [folderId],
    });

    const preamble = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`,
      'utf-8',
    );
    const fileBytes = Buffer.from(await fileEntry.arrayBuffer());
    const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf-8');
    const multipartBody = Buffer.concat([preamble, fileBytes, epilogue]);

    const driveRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': `multipart/related; boundary=${boundary}`,
        },
        body: multipartBody,
        cache: 'no-store',
      },
    );

    interface DriveUploadApiResponse {
      id?: string;
      name?: string;
      mimeType?: string;
      webViewLink?: string;
      error?: { code?: number; message?: string };
    }

    const responseText = await driveRes.text();
    let parsed: DriveUploadApiResponse | null = null;

    try {
      parsed = JSON.parse(responseText) as DriveUploadApiResponse;
    } catch {
      parsed = null;
    }

    if (driveRes.status === 401) {
      return NextResponse.json(
        {
          code: 'DRIVE_TOKEN_EXPIRED',
          error:
            'Googleドライブの認証有効期限が切れました。再度Googleドライブ連携を承認してください。',
        },
        { status: 401 },
      );
    }

    if (driveRes.status === 404) {
      return NextResponse.json(
        {
          code: 'DRIVE_FOLDER_NOT_FOUND',
          error:
            '指定されたGoogleドライブのフォルダIDが見つからないか、アップロード権限がありません。',
        },
        { status: 404 },
      );
    }

    if (!driveRes.ok || !parsed?.id) {
      const rawMsg = parsed?.error?.message || '';
      if (
        rawMsg.includes('has not been used in project') ||
        rawMsg.includes('drive.googleapis.com')
      ) {
        const projectMatch = rawMsg.match(/project[=\s]+([0-9A-Za-z_-]+)/i);
        const projectIdOrNum = projectMatch?.[1] || '';
        const enableUrl = projectIdOrNum
          ? `https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=${encodeURIComponent(projectIdOrNum)}`
          : 'https://console.developers.google.com/apis/api/drive.googleapis.com/overview';
        return NextResponse.json(
          {
            code: 'DRIVE_API_DISABLED',
            error: `Google Cloud プロジェクト${projectIdOrNum ? `（${projectIdOrNum}）` : ''}で Google Drive API がまだ有効化されていません。次のURLを開いて「有効にする」をクリックし、1〜2分ほど待ってから再度お試しください： ${enableUrl}`,
          },
          { status: 403 },
        );
      }

      const apiMsg =
        rawMsg ||
        `Googleドライブへのアップロードに失敗しました (HTTP ${driveRes.status})。`;
      return NextResponse.json(
        {
          code: 'DRIVE_UPLOAD_FAILED',
          error: apiMsg,
        },
        { status: driveRes.status >= 400 ? driveRes.status : 502 },
      );
    }

    const rawWebView =
      typeof parsed.webViewLink === 'string' ? parsed.webViewLink.trim() : '';
    const viewUrl =
      rawWebView.length >= 25 &&
      rawWebView.length <= 500 &&
      /^https:\/\/(drive|docs)\.google\.com\/.*$/.test(rawWebView)
        ? rawWebView
        : `https://drive.google.com/file/d/${encodeURIComponent(parsed.id)}/view`;

    return NextResponse.json({
      provider: 'google-drive',
      fileId: parsed.id,
      fileName: parsed.name || safeFileName,
      mimeType: parsed.mimeType || mimeType,
      viewUrl,
      folderId,
    });
  } catch (error) {
    const rawMsg = error instanceof Error ? error.message : '';
    const friendlyMsg =
      rawMsg === 'fetch failed' || rawMsg.toLowerCase().includes('fetch failed')
        ? 'GoogleドライブAPIへの接続に失敗しました。時間をおいて再度お試しください。'
        : rawMsg || 'Googleドライブへのアップロード中にエラーが発生しました。';

    return NextResponse.json(
      {
        code: 'DRIVE_UPLOAD_ERROR',
        error: friendlyMsg,
      },
      { status: 500 },
    );
  }
}
