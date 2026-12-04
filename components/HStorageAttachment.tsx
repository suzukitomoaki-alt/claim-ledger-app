'use client';

import React, { useState } from 'react';
import {
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  ImageOff,
  Maximize2,
} from 'lucide-react';

interface HStorageAttachmentProps {
  externalId: string;
  fileName: string;
  mimeType: string;
  onPreview?: (externalId: string, fileName: string, mimeType: string) => void;
}

export function isImageAttachment(mimeType: string, fileName: string): boolean {
  if (mimeType.toLowerCase().startsWith('image/')) return true;
  return /\.(png|jpe?g|webp|gif|avif|svg)$/i.test(fileName);
}

export function isPdfAttachment(mimeType: string, fileName: string): boolean {
  if (mimeType.toLowerCase() === 'application/pdf') return true;
  return /\.pdf$/i.test(fileName);
}

export function HStorageAttachment({
  externalId,
  fileName,
  mimeType,
  onPreview,
}: HStorageAttachmentProps) {
  const [status, setStatus] = useState<'loading' | 'loaded' | 'error'>('loading');

  const previewUrl = `/api/hstorage/download?externalId=${encodeURIComponent(externalId)}`;
  const downloadUrl = `/api/hstorage/download?externalId=${encodeURIComponent(externalId)}&download=1`;

  const isImage = isImageAttachment(mimeType, fileName);
  const isPdf = isPdfAttachment(mimeType, fileName);
  const isSheet = /\.(xlsx?|csv)$/i.test(fileName);

  return (
    <div className="border border-slate-200 rounded-lg bg-white overflow-hidden flex flex-col">
      <div className="relative bg-slate-100 overflow-hidden aspect-[4/3]">
        {isImage ? (
          status !== 'error' ? (
            <>
              {status === 'loading' && (
                <div className="absolute inset-0 bg-slate-100 flex items-center justify-center">
                  <span className="text-xs text-slate-400">読み込み中...</span>
                </div>
              )}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={previewUrl}
                alt={`${fileName}（添付資料 ${externalId}）`}
                referrerPolicy="no-referrer"
                onLoad={() => setStatus('loaded')}
                onError={() => setStatus('error')}
                onClick={() => onPreview?.(externalId, fileName, mimeType)}
                className={`w-full h-full object-cover transition-opacity duration-150 ${
                  status === 'loaded' ? 'opacity-100' : 'opacity-0'
                } ${onPreview ? 'cursor-zoom-in' : ''}`}
              />
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-slate-50">
              <ImageOff className="w-6 h-6 text-slate-400 mb-2" />
              <p className="text-xs font-medium text-slate-700 truncate max-w-full">
                {fileName}
              </p>
              <p className="text-[11px] text-slate-500 mt-1">
                画像を取得できませんでした
              </p>
            </div>
          )
        ) : (
          <div
            onClick={() => {
              if (isPdf && onPreview) {
                onPreview(externalId, fileName, mimeType);
              }
            }}
            className={`w-full h-full flex flex-col items-center justify-center p-5 text-center bg-slate-50 ${
              isPdf && onPreview ? 'cursor-pointer hover:bg-slate-100 transition-colors' : ''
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
        )}

        {onPreview && ((isImage && status === 'loaded') || isPdf) && (
          <button
            type="button"
            onClick={() => onPreview(externalId, fileName, mimeType)}
            aria-label={`${fileName}をプレビュー`}
            className="print:hidden absolute top-2 right-2 inline-flex items-center gap-1 px-2 py-1 bg-white/95 hover:bg-white text-slate-700 border border-slate-200 rounded-md text-[11px] font-medium transition-colors cursor-pointer"
          >
            {isImage ? (
              <Maximize2 className="w-3.5 h-3.5" />
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>プレビュー</span>
              </>
            )}
          </button>
        )}
      </div>

      <div className="px-3 py-2.5 border-t border-slate-200 bg-white flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p
            className="text-xs font-medium text-slate-900 truncate"
            title={fileName}
          >
            {fileName}
          </p>
          <p
            className="text-[11px] font-mono text-slate-500 truncate tabular-nums mt-0.5"
            title={`externalId: ${externalId}`}
          >
            ID: {externalId}
          </p>
        </div>
        <a
          href={downloadUrl}
          download={fileName}
          className="print:hidden inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:text-slate-900 hover:bg-slate-100 border border-slate-200 rounded-md transition-colors shrink-0 whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>保存</span>
        </a>
      </div>
    </div>
  );
}
