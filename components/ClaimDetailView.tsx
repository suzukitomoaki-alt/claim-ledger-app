'use client';

import React, { useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FolderOpen,
  Loader2,
  Lock,
  MessageSquarePlus,
  Printer,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import {
  ACTION_TYPE_LABELS,
  CLAIM_LIMITS,
  ClaimActivity,
  ClaimReport,
  ClaimStatus,
  formatCurrencyJPY,
  formatDateTimeDisplay,
  formatSpecificItemsSummary,
  isValidDriveViewUrl,
  RECEPTION_CHANNEL_LABELS,
  RECORD_TYPE_LABELS,
  STATUS_LABELS,
} from '@/lib/claim-schema';
import {
  DriveAttachment,
  isDriveImageFile,
  isDrivePdfFile,
} from './DriveAttachment';
import {
  HStorageAttachment,
  isImageAttachment,
  isPdfAttachment,
} from './HStorageAttachment';

interface ClaimDetailViewProps {
  report: ClaimReport;
  activities: ClaimActivity[];
  isAdmin: boolean;
  currentUid: string;
  driveAccessToken?: string | null;
  onRefreshDriveToken?: (forceConsent?: boolean) => Promise<string | null>;
  onClearDriveToken?: () => void;
  onBack: () => void;
  onEdit: () => void;
  onStatusChange: (nextStatus: ClaimStatus) => Promise<void>;
  onProgressUpdate: (payload: {
    rootCause: string;
    responseStatus: string;
    status: ClaimStatus;
    progressNote: string;
  }) => Promise<void>;
  onAddComment: (note: string) => Promise<void>;
  onDelete: () => Promise<void>;
}

function formatTimestamp(ts: ClaimReport['createdAt']): string {
  if (!ts) return '—';
  try {
    const date = ts.toDate();
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const mi = String(date.getMinutes()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return '—';
  }
}

export function ClaimDetailView({
  report,
  activities,
  isAdmin,
  currentUid,
  driveAccessToken = null,
  onRefreshDriveToken,
  onClearDriveToken,
  onBack,
  onEdit,
  onStatusChange,
  onProgressUpdate,
  onAddComment,
  onDelete,
}: ClaimDetailViewProps) {
  const [commentText, setCommentText] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);
  const [updatingStatus, setUpdatingStatus] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Quick Progress Update state keyed by report snapshot so external changes sync automatically
  const reportSyncKey = `${report.id}:${report.status}:${report.rootCause}:${report.responseStatus}`;
  const [progressDraftState, setProgressDraftState] = useState<{
    syncKey: string;
    rootCause: string;
    responseStatus: string;
    status: ClaimStatus;
  } | null>(null);
  const rootCauseDraft =
    progressDraftState?.syncKey === reportSyncKey
      ? progressDraftState.rootCause
      : report.rootCause;
  const responseStatusDraft =
    progressDraftState?.syncKey === reportSyncKey
      ? progressDraftState.responseStatus
      : report.responseStatus;
  const statusDraft =
    progressDraftState?.syncKey === reportSyncKey
      ? progressDraftState.status
      : report.status;

  function updateProgressDraft(patch: {
    rootCause?: string;
    responseStatus?: string;
    status?: ClaimStatus;
  }) {
    setProgressDraftState({
      syncKey: reportSyncKey,
      rootCause: patch.rootCause ?? rootCauseDraft,
      responseStatus: patch.responseStatus ?? responseStatusDraft,
      status: patch.status ?? statusDraft,
    });
  }

  const [progressNote, setProgressNote] = useState('');
  const [savingProgress, setSavingProgress] = useState(false);
  const [progressFeedback, setProgressFeedback] = useState<string | null>(null);

  const [previewAttachment, setPreviewAttachment] = useState<{
    fileName: string;
    mimeType: string;
    src: string;
    subtitle: string;
    driveUrl?: string;
  } | null>(null);

  const isClosed = report.status === 'closed';
  const canEdit = isAdmin || (report.authorId === currentUid && !isClosed);
  const canDelete = isAdmin || report.authorId === currentUid;

  const availableTransitions: Array<{ status: ClaimStatus; label: string }> =
    [];
  if (canEdit) {
    if (report.status === 'draft') {
      availableTransitions.push({ status: 'submitted', label: '受付済にする' });
    }
    if (report.status === 'submitted') {
      availableTransitions.push({
        status: 'investigating',
        label: '調査・対応開始',
      });
    }
    if (report.status === 'submitted' || report.status === 'investigating') {
      availableTransitions.push({ status: 'resolved', label: '完了にする' });
    }
    if (report.status === 'resolved') {
      availableTransitions.push({ status: 'closed', label: 'クローズする' });
    }
  }
  if (isAdmin && isClosed) {
    availableTransitions.push({
      status: 'investigating',
      label: '再オープン（調査・対応中）',
    });
  }

  async function handleTransition(nextStatus: ClaimStatus) {
    setUpdatingStatus(true);
    try {
      await onStatusChange(nextStatus);
    } finally {
      setUpdatingStatus(false);
    }
  }

  async function handleSaveProgress(e: React.FormEvent) {
    e.preventDefault();
    setProgressFeedback(null);
    setSavingProgress(true);
    try {
      await onProgressUpdate({
        rootCause: rootCauseDraft.trim().slice(0, CLAIM_LIMITS.ROOT_CAUSE_MAX),
        responseStatus: responseStatusDraft
          .trim()
          .slice(0, CLAIM_LIMITS.RESPONSE_STATUS_MAX),
        status: statusDraft,
        progressNote: progressNote.trim().slice(0, CLAIM_LIMITS.NOTE_MAX),
      });
      setProgressNote('');
      setProgressFeedback('原因追及・対応状況を更新しました。');
    } finally {
      setSavingProgress(false);
    }
  }

  async function handleCommentSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = commentText.trim().slice(0, CLAIM_LIMITS.NOTE_MAX);
    if (!trimmed) return;
    setSubmittingComment(true);
    try {
      await onAddComment(trimmed);
      setCommentText('');
    } finally {
      setSubmittingComment(false);
    }
  }

  async function handleConfirmDelete() {
    setDeleting(true);
    try {
      await onDelete();
    } finally {
      setDeleting(false);
    }
  }

  const specificItemsSummary = formatSpecificItemsSummary(
    report.specificItems,
    report.specificItemOther,
  );

  return (
    <div className="max-w-5xl space-y-6">
      {/* Top Toolbar */}
      <div className="print:hidden flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>台帳一覧へ戻る</span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {availableTransitions.map((item) => (
            <button
              key={item.status}
              type="button"
              disabled={updatingStatus}
              onClick={() => void handleTransition(item.status)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{item.label}</span>
            </button>
          ))}

          {canEdit && (
            <button
              type="button"
              onClick={onEdit}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>全項目を編集</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>印刷 / PDF</span>
          </button>

          {canDelete && !confirmingDelete && (
            <button
              type="button"
              onClick={() => setConfirmingDelete(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-red-700 bg-white border border-slate-200 rounded-lg hover:bg-red-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>削除</span>
            </button>
          )}

          {canDelete && confirmingDelete && (
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-red-50 border border-red-200 rounded-lg">
              <span className="text-xs text-red-800">台帳から削除しますか？</span>
              <button
                type="button"
                disabled={deleting}
                onClick={() => void handleConfirmDelete()}
                className="px-2 py-0.5 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800 disabled:opacity-50 cursor-pointer"
              >
                {deleting ? '削除中...' : '確定'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmingDelete(false)}
                className="px-2 py-0.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                取消
              </button>
            </div>
          )}
        </div>
      </div>

      {isClosed && !isAdmin && (
        <div className="print:hidden flex items-center gap-2 px-4 py-3 bg-slate-100 border border-slate-200 rounded-xl text-xs text-slate-700">
          <Lock className="w-4 h-4 text-slate-500 shrink-0" />
          <span>
            このレコードはクローズ済みのため編集がロックされています（変更が必要な場合は管理者へ連絡してください）。
          </span>
        </div>
      )}

      {/* Formal Ledger Sheet */}
      <article className="bg-white border border-slate-200 rounded-xl overflow-hidden print:border-slate-300">
        {/* Document Header */}
        <header className="px-6 py-6 border-b border-slate-200">
          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span className="font-mono text-slate-800 font-medium tabular-nums">
              {report.reportNumber}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-medium text-slate-700 tabular-nums">
              第{report.fiscalTerm}期
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                report.recordType === 'claim'
                  ? 'text-red-700 font-semibold'
                  : 'text-amber-700 font-semibold'
              }
            >
              区分: {RECORD_TYPE_LABELS[report.recordType]}
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-900 font-medium">
              状態: {STATUS_LABELS[report.status]}
            </span>
            <span aria-hidden="true">·</span>
            <span>登録者 {report.authorName}</span>
          </div>

          <h1 className="mt-3 text-xl font-semibold text-slate-900 leading-snug text-balance">
            {report.title}
          </h1>
        </header>

        {/* Reception & Parties Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 border-b border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 bg-slate-50/50">
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">発生日時</p>
            <p className="mt-1 text-sm font-mono text-slate-900 tabular-nums">
              {formatDateTimeDisplay(report.occurredAt)}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">受付日時</p>
            <p className="mt-1 text-sm font-mono text-slate-900 tabular-nums">
              {formatDateTimeDisplay(report.receivedAt)}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">受付者 / 受付区分</p>
            <p className="mt-1 text-sm font-medium text-slate-900">
              {report.receiverName || '—'}
              <span className="text-slate-400 font-normal"> · </span>
              <span className="font-normal text-slate-700">
                {RECEPTION_CHANNEL_LABELS[report.receptionChannel]}
              </span>
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">初動対応時間</p>
            <p className="mt-1 text-sm font-medium text-slate-900 tabular-nums">
              {report.initialResponseTime || '—'}
            </p>
          </div>
        </div>

        {/* Customer / Site / Claimant */}
        <div className="grid grid-cols-1 sm:grid-cols-3 border-b border-slate-200 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">顧客名 / 取引先名</p>
            <p className="mt-1 text-sm font-medium text-slate-900">
              {report.customerName}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">現場名</p>
            <p className="mt-1 text-sm font-medium text-slate-900">
              {report.siteName || '—'}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">申出者</p>
            <p className="mt-1 text-sm font-medium text-slate-900">
              {report.claimantName || '—'}
            </p>
          </div>
        </div>

        {/* Construction Summary (概要) */}
        <div className="grid grid-cols-2 lg:grid-cols-5 border-b border-slate-200 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 bg-slate-50/50">
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">工事番号</p>
            <p className="mt-1 text-sm font-mono text-slate-900 tabular-nums">
              {report.projectNumber || '—'}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">引渡時期</p>
            <p className="mt-1 text-sm text-slate-900">
              {report.handoverPeriod || '—'}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">契約時担当者</p>
            <p className="mt-1 text-sm text-slate-900">
              {report.contractStaff || '—'}
            </p>
          </div>
          <div className="px-6 py-4">
            <p className="text-xs text-slate-500">工事担当者</p>
            <p className="mt-1 text-sm text-slate-900">
              {report.constructionStaff || '—'}
            </p>
          </div>
          <div className="px-6 py-4 col-span-2 lg:col-span-1">
            <p className="text-xs text-slate-500">自社損失金額</p>
            <p className="mt-1 text-sm font-mono font-semibold text-slate-900 tabular-nums">
              {formatCurrencyJPY(report.companyLossAmount)}
            </p>
          </div>
        </div>

        {/* Report Body Sections */}
        <div className="divide-y divide-slate-200">
          <section className="px-6 py-5">
            <h2 className="text-xs font-semibold text-slate-500 mb-2">
              特定項目
            </h2>
            <p className="text-sm font-medium text-slate-900 leading-relaxed">
              {specificItemsSummary}
            </p>
          </section>

          <section className="px-6 py-5">
            <h2 className="text-xs font-semibold text-slate-500 mb-2">
              内容
            </h2>
            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
              {report.description}
            </p>
          </section>

          <section className="px-6 py-5">
            <h2 className="text-xs font-semibold text-slate-500 mb-2">
              原因追及
            </h2>
            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
              {report.rootCause || '未記入（調査中）'}
            </p>
          </section>

          <section className="px-6 py-5">
            <h2 className="text-xs font-semibold text-slate-500 mb-2">
              対応状況・是正処置
            </h2>
            <p className="text-sm text-slate-800 leading-relaxed whitespace-pre-wrap">
              {report.responseStatus || '未記入'}
            </p>
          </section>

          {/* Attached Files */}
          <section className="px-6 py-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-semibold text-slate-500">
                添付資料（Googleドライブ）
              </h2>
              <span className="text-xs font-mono text-slate-500 tabular-nums">
                {report.driveFileUrls.length +
                  report.attachmentExternalIds.length}
                件
              </span>
            </div>

            {report.driveFileUrls.length > 0 && (
              <div className="space-y-3">
                {report.driveFolderId && (
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span className="font-medium text-slate-700">
                      Googleドライブ 保存資料
                    </span>
                    <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500">
                      <FolderOpen className="w-3.5 h-3.5 text-slate-400" />
                      フォルダID: {report.driveFolderId}
                    </span>
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {report.driveFileUrls.map((driveUrl, idx) => (
                    <DriveAttachment
                      key={`${driveUrl}-${idx}`}
                      driveUrl={driveUrl}
                      fileName={
                        report.driveFileNames[idx] ||
                        `Googleドライブ資料 ${idx + 1}`
                      }
                      driveAccessToken={driveAccessToken}
                      onRefreshDriveToken={onRefreshDriveToken}
                      onClearDriveToken={onClearDriveToken}
                      onPreview={(payload) =>
                        setPreviewAttachment({
                          fileName: payload.fileName,
                          mimeType: payload.mimeType,
                          src: payload.src,
                          subtitle: payload.driveUrl,
                          driveUrl: payload.driveUrl,
                        })
                      }
                    />
                  ))}
                </div>
              </div>
            )}

            {report.attachmentExternalIds.length > 0 && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {report.attachmentExternalIds.map((externalId, idx) => (
                  <HStorageAttachment
                    key={`${externalId}-${idx}`}
                    externalId={externalId}
                    fileName={
                      report.attachmentFileNames[idx] ||
                      `attachment_${idx + 1}`
                    }
                    mimeType={
                      report.attachmentMimeTypes[idx] ||
                      'application/octet-stream'
                    }
                    onPreview={(id, name, mime) =>
                      setPreviewAttachment({
                        fileName: name,
                        mimeType: mime,
                        src: `/api/hstorage/download?externalId=${encodeURIComponent(id)}`,
                        subtitle: `externalId: ${id}`,
                      })
                    }
                  />
                ))}
              </div>
            )}

            {report.driveFileUrls.length === 0 &&
              report.attachmentExternalIds.length === 0 && (
                <p className="text-sm text-slate-500">
                  添付された資料はありません。
                </p>
              )}
          </section>
        </div>

        {/* Footer Timestamps */}
        <footer className="px-6 py-3.5 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 font-mono tabular-nums">
          <span>登録日時: {formatTimestamp(report.createdAt)}</span>
          <span>最終更新: {formatTimestamp(report.updatedAt)}</span>
        </footer>
      </article>

      {/* Quick Progress Update Panel (原因追及及び対応状況の随時更新) */}
      {canEdit && (
        <section className="print:hidden bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                原因追及及び対応状況の随時更新
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                最新の調査結果・対応進捗・ステータスをここで直接更新し、履歴へ記録できます
              </p>
            </div>
            {progressFeedback && (
              <span className="text-xs font-medium text-emerald-700">
                {progressFeedback}
              </span>
            )}
          </div>

          <form onSubmit={handleSaveProgress} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="quick-root-cause"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  原因追及
                </label>
                <textarea
                  id="quick-root-cause"
                  rows={3}
                  maxLength={CLAIM_LIMITS.ROOT_CAUSE_MAX}
                  value={rootCauseDraft}
                  onChange={(e) =>
                    updateProgressDraft({ rootCause: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none leading-relaxed"
                />
              </div>
              <div>
                <label
                  htmlFor="quick-response-status"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  対応状況・是正処置
                </label>
                <textarea
                  id="quick-response-status"
                  rows={3}
                  maxLength={CLAIM_LIMITS.RESPONSE_STATUS_MAX}
                  value={responseStatusDraft}
                  onChange={(e) =>
                    updateProgressDraft({ responseStatus: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none leading-relaxed"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
              <div>
                <label
                  htmlFor="quick-status"
                  className="block text-xs font-medium text-slate-700 mb-1.5"
                >
                  現在のステータス
                </label>
                <select
                  id="quick-status"
                  value={statusDraft}
                  onChange={(e) =>
                    updateProgressDraft({
                      status: e.target.value as ClaimStatus,
                    })
                  }
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {Object.entries(STATUS_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2 flex flex-col sm:flex-row gap-2.5">
                <div className="flex-1">
                  <label
                    htmlFor="quick-progress-note"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    進捗ログメモ（任意）
                  </label>
                  <input
                    id="quick-progress-note"
                    type="text"
                    maxLength={CLAIM_LIMITS.NOTE_MAX}
                    value={progressNote}
                    onChange={(e) => setProgressNote(e.target.value)}
                    placeholder="例：12/4 現地確認完了、来週火曜に補修工事予定"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={savingProgress}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0 self-end h-[38px]"
                >
                  {savingProgress ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="w-3.5 h-3.5" />
                  )}
                  <span>進捗を更新</span>
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Activity Timeline & Comment Input */}
      <section className="print:hidden bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between border-b border-slate-200 pb-3">
          <h2 className="text-sm font-semibold text-slate-900">
            対応履歴・経過メモ
          </h2>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {activities.length}件
          </span>
        </div>

        <form
          onSubmit={handleCommentSubmit}
          className="flex flex-col sm:flex-row gap-2.5"
        >
          <input
            type="text"
            maxLength={CLAIM_LIMITS.NOTE_MAX}
            value={commentText}
            onChange={(e) => setCommentText(e.target.value)}
            placeholder="経過メモや関係者間の連絡事項を追記..."
            aria-label="経過メモ"
            className="flex-1 px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
          />
          <button
            type="submit"
            disabled={submittingComment || !commentText.trim()}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <MessageSquarePlus className="w-3.5 h-3.5" />
            <span>追記する</span>
          </button>
        </form>

        {activities.length === 0 ? (
          <p className="text-xs text-slate-500">まだ履歴はありません。</p>
        ) : (
          <ul className="divide-y divide-slate-200">
            {activities.map((activity) => (
              <li key={activity.id} className="py-3 flex flex-col gap-1">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-medium text-slate-800">
                    {activity.authorName}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{ACTION_TYPE_LABELS[activity.actionType]}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {formatTimestamp(activity.createdAt)}
                  </span>
                </div>
                <p className="text-sm text-slate-700 whitespace-pre-wrap">
                  {activity.note}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Lightbox / PDF Preview Modal */}
      {previewAttachment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewAttachment.fileName}
          onClick={() => setPreviewAttachment(null)}
          className="print:hidden fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-w-5xl w-full bg-white rounded-xl overflow-hidden border border-slate-200"
          >
            <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 truncate">
                  {previewAttachment.fileName}
                </p>
                <p className="text-xs font-mono text-slate-500 truncate">
                  {previewAttachment.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {previewAttachment.driveUrl &&
                  isValidDriveViewUrl(previewAttachment.driveUrl) && (
                    <a
                      href={previewAttachment.driveUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-blue-700 bg-white border border-slate-200 rounded-lg hover:bg-blue-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      <span>Driveで開く</span>
                    </a>
                  )}
                <button
                  type="button"
                  onClick={() => setPreviewAttachment(null)}
                  aria-label="閉じる"
                  className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="bg-slate-100 flex items-center justify-center h-[75vh] overflow-auto p-4">
              {isImageAttachment(
                previewAttachment.mimeType,
                previewAttachment.fileName,
              ) ||
              isDriveImageFile(
                previewAttachment.mimeType,
                previewAttachment.fileName,
              ) ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={previewAttachment.src}
                  alt={previewAttachment.fileName}
                  referrerPolicy="no-referrer"
                  className="max-h-[70vh] w-auto object-contain rounded"
                />
              ) : isPdfAttachment(
                  previewAttachment.mimeType,
                  previewAttachment.fileName,
                ) ||
                isDrivePdfFile(
                  previewAttachment.mimeType,
                  previewAttachment.fileName,
                ) ? (
                <iframe
                  title={previewAttachment.fileName}
                  src={previewAttachment.src}
                  className="w-full h-full bg-white rounded border border-slate-200"
                />
              ) : (
                <p className="text-sm text-slate-600">
                  このファイル形式はプレビューに対応していません。保存ボタンからダウンロードしてください。
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
