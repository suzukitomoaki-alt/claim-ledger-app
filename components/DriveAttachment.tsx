'use client';

import React, { useEffect, useState } from 'react';
import {
  Download,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  ImageOff,
  Loader2,
  Maximize2,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { extractDriveFileId, isValidDriveViewUrl } from '@/lib/claim-schema';
import {
  DriveMediaEntry,
  DriveMediaError,
  fetchDriveMedia,
  getCachedDriveMedia,
} from '@/lib/drive-media';

interface DriveAttachmentProps {
  driveUrl: string;
  fileName: string;
  driveAccessToken?: string | null;
  localPreviewUrl?: string | null;
  mimeTypeHint?: string;
  onRefreshDriveToken?: (forceConsent?: boolean) => Promise<string | null>;
  onClearDriveToken?: () => void;
  onPreview?: (payload: {
    driveUrl: string;
    fileName: string;
    mimeType: string;
    src: string;
  }) => void;
  onRemove?: () => void;
}

export function isDriveImageFile(mimeType: string, fileName: string): boolean {
  if (mimeType.toLowerCase().startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|avif|svg|bmp|heic|heif)$/i.test(fileName);
}

export function isDrivePdfFile(mimeType: string, fileName: string): boolean {
  if (mimeType.toLowerCase() === 'application/pdf') return true;
  return /\.pdf$/i.test(fileName);
}

function isKnownDocumentFile(mimeType: string, fileName: string): boolean {
  if (isDrivePdfFile(mimeType, fileName)) return true;
  return /\.(xlsx?|csv|docx?|pptx?|txt)$/i.test(fileName);
}

export function DriveAttachment({
  driveUrl,
  fileName,
  driveAccessToken = null,
  localPreviewUrl = null,
  mimeTypeHint = '',
  onRefreshDriveToken,
  onClearDriveToken,
  onPreview,
  onRemove,
}: DriveAttachmentProps) {
  const fileId = extractDriveFileId(driveUrl);
  const cachedEntry = fileId ? getCachedDriveMedia(fileId) : null;

  const [fetchedEntry, setFetchedEntry] = useState<
    (DriveMediaEntry & { fileId: string }) | null
  >(null);
  const [mediaErrorState, setMediaErrorState] = useState<{
    fileId: string;
    token: string;
    message: string;
  } | null>(null);
  const [authorizing, setAuthorizing] = useState(false);
  const [passiveThumbState, setPassiveThumbState] = useState<{
    fileId: string;
    status: 'loading' | 'loaded' | 'error';
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (localPreviewUrl || !fileId || !driveAccessToken) {
      return;
    }
    if (getCachedDriveMedia(fileId)) {
      return;
    }

    fetchDriveMedia(fileId, driveAccessToken)
      .then((entry) => {
        if (!cancelled) {
          setMediaErrorState(null);
          setFetchedEntry({ fileId, ...entry });
        }
      })
      .catch((err) => {
        if (cancelled) return;
        if (err instanceof DriveMediaError && err.code === 'DRIVE_TOKEN_EXPIRED') {
          onClearDriveToken?.();
        }
        setMediaErrorState({
          fileId,
          token: driveAccessToken,
          message:
            err instanceof Error
              ? err.message
              : 'Googleドライブからファイルを読み込めませんでした。',
        });
      });

    return () => {
      cancelled = true;
    };
  }, [fileId, driveAccessToken, localPreviewUrl, onClearDriveToken]);

  const activeEntry =
    localPreviewUrl
      ? {
          objectUrl: localPreviewUrl,
          mimeType: mimeTypeHint || 'application/octet-stream',
        }
      : cachedEntry ||
        (fetchedEntry && fetchedEntry.fileId === fileId ? fetchedEntry : null);

  const mediaError =
    mediaErrorState &&
    mediaErrorState.fileId === fileId &&
    (!driveAccessToken || mediaErrorState.token === driveAccessToken)
      ? mediaErrorState.message
      : null;

  const loadingMedia = Boolean(
    !activeEntry &&
      fileId &&
      driveAccessToken &&
      !mediaError,
  );

  const effectiveMime = activeEntry?.mimeType || mimeTypeHint || '';
  const isImage = isDriveImageFile(effectiveMime, fileName);
  const isPdf = isDrivePdfFile(effectiveMime, fileName);
  const isSheet = /\.(xlsx?|csv)$/i.test(fileName);
  const isUnknownDoc = !isImage && !isKnownDocumentFile(effectiveMime, fileName);

  const passiveThumbUrl =
    !activeEntry &&
    !driveAccessToken &&
    fileId &&
    (isImage || isUnknownDoc)
      ? `https://drive.google.com/thumbnail?id=${encodeURIComponent(fileId)}&sz=w1200`
      : null;

  const currentThumbStatus =
    passiveThumbState && passiveThumbState.fileId === fileId
      ? passiveThumbState.status
      : 'loading';

  const resolvedSrc =
    activeEntry?.objectUrl ||
    (passiveThumbUrl && currentThumbStatus === 'loaded'
      ? passiveThumbUrl
      : null);

  const resolvedPreviewMime = activeEntry?.mimeType || mimeTypeHint || (isImage ? 'image/jpeg' : '');

  async function handleAuthorizeAndLoad() {
    if (!onRefreshDriveToken) return;
    setMediaErrorState(null);
    setAuthorizing(true);
    try {
      let token = await onRefreshDriveToken(false);
      if (!token) {
        token = await onRefreshDriveToken(true);
      }
      if (token && fileId) {
        const entry = await fetchDriveMedia(fileId, token);
        setFetchedEntry({ fileId, ...entry });
      }
    } catch (err) {
      setMediaErrorState({
        fileId: fileId || '',
        token: driveAccessToken || '',
        message:
          err instanceof Error
            ? err.message
            : 'Googleドライブからの読み込みに失敗しました。',
      });
    } finally {
      setAuthorizing(false);
    }
  }

  return (
    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden flex flex-col">
      <div className="relative bg-slate-100 overflow-hidden aspect-[4/3]">
        {/* Case 1: Authenticated / local / cached media available */}
        {activeEntry ? (
          isImage || isUnknownDoc ? (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={activeEntry.objectUrl}
                alt={`${fileName}（Googleドライブ添付）`}
                referrerPolicy="no-referrer"
                onClick={() =>
                  onPreview?.({
                    driveUrl,
                    fileName,
                    mimeType: resolvedPreviewMime || 'image/jpeg',
                    src: activeEntry.objectUrl,
                  })
                }
                className={`w-full h-full object-cover ${
                  onPreview ? 'cursor-zoom-in' : ''
                }`}
              />
            </>
          ) : (
            <div
              onClick={() => {
                if (isPdf && onPreview) {
                  onPreview({
                    driveUrl,
                    fileName,
                    mimeType: 'application/pdf',
                    src: activeEntry.objectUrl,
                  });
                }
              }}
              className={`w-full h-full flex flex-col items-center justify-center p-5 text-center bg-slate-50 ${
                isPdf && onPreview
                  ? 'cursor-pointer hover:bg-slate-100 transition-colors'
                  : ''
              }`}
            >
              {isSheet ? (
                <FileSpreadsheet className="w-9 h-9 text-emerald-700 mb-2.5" />
              ) : (
                <FileText
                  className={`w-9 h-9 mb-2.5 ${
                    isPdf ? 'text-red-700' : 'text-blue-700'
                  }`}
                />
              )}
              <p className="text-xs font-medium text-slate-800 line-clamp-2 max-w-full">
                {fileName}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                {isPdf ? 'PDF書類' : isSheet ? '表計算・CSV資料' : '添付ドキュメント'}
              </p>
            </div>
          )
        ) : loadingMedia || authorizing ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 bg-slate-50">
            <Loader2 className="w-5 h-5 text-blue-600 animate-spin mb-2" />
            <span className="text-xs text-slate-500">
              Googleドライブから読み込み中...
            </span>
          </div>
        ) : passiveThumbUrl && currentThumbStatus !== 'error' ? (
          <>
            {currentThumbStatus === 'loading' && (
              <div className="absolute inset-0 bg-slate-100 flex items-center justify-center">
                <span className="text-xs text-slate-400">読み込み中...</span>
              </div>
            )}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={passiveThumbUrl}
              alt={`${fileName}（Googleドライブ添付）`}
              referrerPolicy="no-referrer"
              onLoad={() =>
                fileId &&
                setPassiveThumbState({ fileId, status: 'loaded' })
              }
              onError={() =>
                fileId &&
                setPassiveThumbState({ fileId, status: 'error' })
              }
              onClick={() => {
                if (onPreview && currentThumbStatus === 'loaded') {
                  onPreview({
                    driveUrl,
                    fileName,
                    mimeType: 'image/jpeg',
                    src: passiveThumbUrl,
                  });
                }
              }}
              className={`w-full h-full object-cover transition-opacity duration-150 ${
                currentThumbStatus === 'loaded' ? 'opacity-100' : 'opacity-0'
              } ${onPreview && currentThumbStatus === 'loaded' ? 'cursor-zoom-in' : ''}`}
            />
          </>
        ) : isImage || isUnknownDoc ? (
          <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-slate-50">
            <ImageOff className="w-6 h-6 text-slate-400 mb-2" />
            <p className="text-xs font-medium text-slate-700 truncate max-w-full">
              {fileName}
            </p>
            <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
              {mediaError || 'Googleドライブから写真を読み込むには認証が必要です'}
            </p>
            {onRefreshDriveToken && (
              <button
                type="button"
                onClick={() => void handleAuthorizeAndLoad()}
                className="print:hidden mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>写真を表示する</span>
              </button>
            )}
          </div>
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center p-5 text-center bg-slate-50">
            {isSheet ? (
              <FileSpreadsheet className="w-9 h-9 text-emerald-700 mb-2.5" />
            ) : (
              <FileText
                className={`w-9 h-9 mb-2.5 ${
                  isPdf ? 'text-red-700' : 'text-blue-700'
                }`}
              />
            )}
            <p className="text-xs font-medium text-slate-800 line-clamp-2 max-w-full">
              {fileName}
            </p>
            <p className="text-[11px] text-slate-500 mt-1">
              {isPdf ? 'PDF書類' : isSheet ? '表計算・CSV資料' : '添付ドキュメント'}
            </p>
            {isPdf && onRefreshDriveToken && (
              <button
                type="button"
                onClick={() => void handleAuthorizeAndLoad()}
                className="print:hidden mt-2.5 inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-white border border-blue-200 rounded-md hover:bg-blue-50 transition-colors cursor-pointer"
              >
                <Eye className="w-3 h-3" />
                <span>プレビューを読み込む</span>
              </button>
            )}
          </div>
        )}

        {onPreview &&
          resolvedSrc &&
          (isImage || isUnknownDoc || isPdf) && (
            <button
              type="button"
              onClick={() =>
                onPreview({
                  driveUrl,
                  fileName,
                  mimeType:
                    resolvedPreviewMime ||
                    (isPdf ? 'application/pdf' : 'image/jpeg'),
                  src: resolvedSrc,
                })
              }
              aria-label={`${fileName}をプレビュー`}
              className="print:hidden absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 bg-white/95 hover:bg-white text-slate-700 border border-slate-200 rounded-md text-[11px] font-medium transition-colors cursor-pointer"
            >
              {isPdf ? (
                <>
                  <Eye className="w-3.5 h-3.5" />
                  <span>プレビュー</span>
                </>
              ) : (
                <Maximize2 className="w-3.5 h-3.5" />
              )}
            </button>
          )}
      </div>

      <div className="px-3 py-2.5 border-t border-slate-200 bg-white flex items-center justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p
            className="text-xs font-medium text-slate-900 truncate"
            title={fileName}
          >
            {fileName}
          </p>
          <p className="text-[11px] text-emerald-700 truncate mt-0.5">
            Googleドライブ保存済
          </p>
        </div>

        <div className="print:hidden flex items-center gap-1.5 shrink-0">
          {activeEntry && (
            <a
              href={activeEntry.objectUrl}
              download={fileName}
              title="ファイルを保存"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              <span>保存</span>
            </a>
          )}
          {isValidDriveViewUrl(driveUrl) && (
            <a
              href={driveUrl}
              target="_blank"
              rel="noopener noreferrer"
              title="Googleドライブで開く"
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-blue-700 bg-white hover:bg-blue-50 border border-slate-200 rounded-md transition-colors whitespace-nowrap"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>Drive</span>
            </a>
          )}
          {onRemove && (
            <button
              type="button"
              onClick={onRemove}
              aria-label={`${fileName}を外す`}
              className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-red-700 bg-white hover:bg-red-50 border border-slate-200 rounded-md transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>外す</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
