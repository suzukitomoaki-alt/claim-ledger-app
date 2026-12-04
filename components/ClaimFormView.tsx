'use client';

import React, { useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FolderOpen,
  HardDriveUpload,
  Loader2,
  Save,
  Send,
  X,
} from 'lucide-react';
import {
  CLAIM_LIMITS,
  ClaimReport,
  ClaimReportInput,
  ClaimStatus,
  CURRENT_FISCAL_TERM,
  extractDriveFolderId,
  isValidDriveViewUrl,
  MAX_FISCAL_TERM,
  MIN_FISCAL_TERM,
  RECEPTION_CHANNEL_LABELS,
  ReceptionChannel,
  RECORD_TYPE_LABELS,
  RecordType,
  sanitizeClaimInput,
  SPECIFIC_ITEM_LIST,
  SpecificItemKey,
  STATUS_LABELS,
} from '@/lib/claim-schema';
import { primeDriveMediaCache } from '@/lib/drive-media';
import { DEFAULT_DRIVE_FOLDER_ID } from '@/lib/firebase';
import {
  DriveAttachment,
  isDriveImageFile,
  isDrivePdfFile,
} from './DriveAttachment';

interface ClaimFormViewProps {
  initialReport?: ClaimReport | null;
  defaultFiscalTerm?: number;
  defaultReceiverName?: string;
  defaultDriveFolderId?: string;
  driveAccessToken?: string | null;
  driveAuthError?: string | null;
  userEmail?: string;
  onRefreshDriveToken?: (forceConsent?: boolean) => Promise<string | null>;
  onClearDriveToken?: () => void;
  onSubmit: (
    data: ClaimReportInput,
    targetStatus?: ClaimStatus,
  ) => Promise<void>;
  onCancel: () => void;
}

function getNowDateTimeLocal(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const mi = String(now.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}T${hh}:${mi}`;
}

function normalizeDateTimeLocal(value: string | undefined): string {
  if (!value) return '';
  if (/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(value)) {
    return `${value}T09:00`;
  }
  return value;
}

const INITIAL_RESPONSE_PRESETS = ['15分以内', '30分', '1時間', '2時間', '当日中'];
const MAX_DRIVE_CLIENT_BYTES = 25 * 1024 * 1024;

async function readJsonSafely<T>(response: Response): Promise<{
  okJson: boolean;
  data: T | null;
  isHtml: boolean;
}> {
  const rawText = await response.text().catch(() => '');
  const trimmed = rawText.trim();
  const lower = trimmed.toLowerCase();
  const isHtml =
    lower.startsWith('<!doctype') ||
    lower.startsWith('<html') ||
    lower.startsWith('<');
  if (!trimmed || isHtml) {
    return { okJson: false, data: null, isHtml };
  }
  try {
    return { okJson: true, data: JSON.parse(trimmed) as T, isHtml: false };
  } catch {
    return { okJson: false, data: null, isHtml: false };
  }
}

function buildUnexpectedResponseMessage(
  status: number,
  isHtml: boolean,
  targetLabel: string,
): string {
  if (status === 413) {
    return `${targetLabel}のファイルサイズがサーバーの上限を超えています。より小さいファイルでお試しください。`;
  }
  if (status === 401 || status === 403) {
    return `${targetLabel}の認証またはアクセス権限が無効です。ページを再読み込みしてログインし直してください。`;
  }
  if (isHtml) {
    return `${targetLabel}の応答がJSON形式ではありません（HTMLエラーページ HTTP ${status} が返されました）。ページを再読み込みして再度お試しください。`;
  }
  return `${targetLabel}から予期しない応答が返されました (HTTP ${status})。`;
}

function formatFetchErrorMessage(err: unknown, contextLabel: string): string {
  if (err instanceof TypeError) {
    return `${contextLabel}中に通信エラーが発生しました（ネットワーク接続・認証状態・サーバー応答を確認し、ページを再読み込みして再度お試しください）。`;
  }
  if (err instanceof Error) {
    const msg = err.message.trim();
    if (
      msg === 'Failed to fetch' ||
      msg.toLowerCase().includes('failed to fetch') ||
      msg.toLowerCase().includes('networkerror')
    ) {
      return `${contextLabel}中に通信エラーが発生しました（ネットワーク接続またはサーバーとの一時的な切断の可能性があります）。ページを再読み込みして再度お試しください。`;
    }
    return msg;
  }
  return `${contextLabel}に失敗しました。`;
}

function formatFormSubmissionError(err: unknown): string {
  if (!(err instanceof Error)) {
    return '台帳データの保存中にエラーが発生しました。';
  }
  const msg = err.message.trim();
  try {
    const parsed = JSON.parse(msg) as {
      error?: string;
      operationType?: string;
      path?: string | null;
    };
    if (parsed && typeof parsed === 'object' && parsed.error) {
      if (parsed.error.includes('Missing or insufficient permissions')) {
        return 'Firestoreへの保存権限がありません。ログイン状態・認証済みメール・セキュリティルールを確認してください。';
      }
      if (parsed.error.includes('client is offline')) {
        return 'Firestoreに接続できません（オフライン状態です）。ネットワークまたはFirebase設定を確認してください。';
      }
      return `Firestore保存エラー (${parsed.operationType || 'write'}): ${parsed.error}`;
    }
  } catch {
    // Not JSON
  }
  return msg || '台帳データの保存中にエラーが発生しました。';
}

class DriveDirectNetworkError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DriveDirectNetworkError';
  }
}

async function uploadDirectToGoogleDrive(
  file: File,
  folderId: string,
  accessToken: string,
): Promise<{
  fileId: string;
  viewUrl: string;
  fileName: string;
  mimeType: string;
  folderId: string;
}> {
  const safeFileName = (file.name || 'attachment')
    .replace(/[\r\n"]/g, '_')
    .trim()
    .slice(0, 200);
  const mimeType =
    (file.type || 'application/octet-stream')
      .replace(/[\r\n]/g, '')
      .trim()
      .slice(0, 120) || 'application/octet-stream';

  const boundary = `drive_direct_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const metadataJson = JSON.stringify({
    name: safeFileName,
    parents: [folderId],
  });
  const preamble = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${metadataJson}\r\n--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`;
  const epilogue = `\r\n--${boundary}--`;
  const multipartBlob = new Blob([preamble, file, epilogue], {
    type: `multipart/related; boundary=${boundary}`,
  });

  let driveRes: Response;
  try {
    driveRes = await fetch(
      'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true&fields=id,name,mimeType,webViewLink',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
        },
        body: multipartBlob,
      },
    );
  } catch (networkErr) {
    throw new DriveDirectNetworkError(
      networkErr instanceof Error ? networkErr.message : 'Failed to fetch',
    );
  }

  const parsed = await readJsonSafely<{
    id?: string;
    name?: string;
    mimeType?: string;
    webViewLink?: string;
    error?: { message?: string };
  }>(driveRes);

  if (driveRes.status === 401) {
    const authErr = new Error(
      'Googleドライブの認証有効期限が切れました。再度「Sign in with Google」を実行してください。',
    ) as Error & { code?: string };
    authErr.code = 'DRIVE_TOKEN_EXPIRED';
    throw authErr;
  }

  if (driveRes.status === 404) {
    throw new Error(
      '指定されたGoogleドライブのフォルダIDが見つからないか、アップロード権限がありません。',
    );
  }

  if (!driveRes.ok || !parsed.okJson || !parsed.data?.id) {
    const rawMsg = parsed.data?.error?.message || '';
    if (
      rawMsg.includes('has not been used in project') ||
      rawMsg.includes('drive.googleapis.com')
    ) {
      const projectMatch = rawMsg.match(/project[=\s]+([0-9A-Za-z_-]+)/i);
      const projectIdOrNum = projectMatch?.[1] || '';
      const enableUrl = projectIdOrNum
        ? `https://console.developers.google.com/apis/api/drive.googleapis.com/overview?project=${encodeURIComponent(projectIdOrNum)}`
        : 'https://console.developers.google.com/apis/api/drive.googleapis.com/overview';
      throw new Error(
        `Google Cloud プロジェクト${projectIdOrNum ? `（${projectIdOrNum}）` : ''}で Google Drive API がまだ有効化されていません。次のURLを開いて「有効にする」をクリックし、1〜2分ほど待ってから再度お試しください： ${enableUrl}`,
      );
    }

    const apiMessage =
      rawMsg ||
      buildUnexpectedResponseMessage(
        driveRes.status,
        parsed.isHtml,
        'Googleドライブアップロード',
      );
    throw new Error(apiMessage);
  }

  const rawWebView =
    typeof parsed.data.webViewLink === 'string'
      ? parsed.data.webViewLink.trim()
      : '';
  const viewUrl = isValidDriveViewUrl(rawWebView)
    ? rawWebView
    : `https://drive.google.com/file/d/${encodeURIComponent(parsed.data.id)}/view`;

  return {
    fileId: parsed.data.id,
    viewUrl,
    fileName: parsed.data.name || safeFileName,
    mimeType: parsed.data.mimeType || mimeType,
    folderId,
  };
}

export function ClaimFormView({
  initialReport,
  defaultFiscalTerm = CURRENT_FISCAL_TERM,
  defaultReceiverName = '',
  defaultDriveFolderId = '',
  driveAccessToken = null,
  driveAuthError = null,
  userEmail = '',
  onRefreshDriveToken,
  onClearDriveToken,
  onSubmit,
  onCancel,
}: ClaimFormViewProps) {
  const isEditing = Boolean(initialReport);
  const driveFileInputRef = useRef<HTMLInputElement | null>(null);
  const formErrorRef = useRef<HTMLDivElement | null>(null);

  const [fiscalTerm, setFiscalTerm] = useState<number>(
    initialReport?.fiscalTerm || defaultFiscalTerm,
  );
  const [recordType, setRecordType] = useState<RecordType>(
    initialReport?.recordType || 'claim',
  );
  const [occurredAt, setOccurredAt] = useState(
    normalizeDateTimeLocal(initialReport?.occurredAt) || getNowDateTimeLocal(),
  );
  const [receivedAt, setReceivedAt] = useState(
    normalizeDateTimeLocal(initialReport?.receivedAt) || getNowDateTimeLocal(),
  );
  const [receiverName, setReceiverName] = useState(
    initialReport?.receiverName || defaultReceiverName,
  );
  const [receptionChannel, setReceptionChannel] = useState<ReceptionChannel>(
    initialReport?.receptionChannel || 'phone',
  );

  const [customerName, setCustomerName] = useState(
    initialReport?.customerName || '',
  );
  const [siteName, setSiteName] = useState(initialReport?.siteName || '');
  const [claimantName, setClaimantName] = useState(
    initialReport?.claimantName || '',
  );

  const [title, setTitle] = useState(initialReport?.title || '');
  const [specificItems, setSpecificItems] = useState<SpecificItemKey[]>(
    initialReport?.specificItems || [],
  );
  const [specificItemOther, setSpecificItemOther] = useState(
    initialReport?.specificItemOther || '',
  );
  const [description, setDescription] = useState(
    initialReport?.description || '',
  );

  const [projectNumber, setProjectNumber] = useState(
    initialReport?.projectNumber || '',
  );
  const [handoverPeriod, setHandoverPeriod] = useState(
    initialReport?.handoverPeriod || '',
  );
  const [contractStaff, setContractStaff] = useState(
    initialReport?.contractStaff || '',
  );
  const [constructionStaff, setConstructionStaff] = useState(
    initialReport?.constructionStaff || '',
  );
  const [companyLossInput, setCompanyLossInput] = useState<string>(
    initialReport ? String(initialReport.companyLossAmount) : '0',
  );
  const [initialResponseTime, setInitialResponseTime] = useState(
    initialReport?.initialResponseTime || '',
  );

  const [rootCause, setRootCause] = useState(initialReport?.rootCause || '');
  const [responseStatus, setResponseStatus] = useState(
    initialReport?.responseStatus || '',
  );
  const [status, setStatus] = useState<ClaimStatus>(
    initialReport?.status || 'submitted',
  );

  const legacyAttachmentExternalIds = initialReport?.attachmentExternalIds || [];
  const legacyAttachmentFileNames = initialReport?.attachmentFileNames || [];
  const legacyAttachmentMimeTypes = initialReport?.attachmentMimeTypes || [];

  const [driveFolderId, setDriveFolderId] = useState<string>(
    initialReport?.driveFolderId ||
      DEFAULT_DRIVE_FOLDER_ID ||
      defaultDriveFolderId ||
      '',
  );
  const [driveFiles, setDriveFiles] = useState<
    Array<{
      url: string;
      fileName: string;
      mimeType?: string;
      localPreviewUrl?: string;
    }>
  >(() =>
    (initialReport?.driveFileUrls || []).map((url, idx) => ({
      url,
      fileName:
        initialReport?.driveFileNames[idx] || `drive_file_${idx + 1}`,
    })),
  );
  const [previewAttachment, setPreviewAttachment] = useState<{
    driveUrl: string;
    fileName: string;
    mimeType: string;
    src: string;
  } | null>(null);

  const [uploadingDriveCount, setUploadingDriveCount] = useState(0);
  const [driveUploadError, setDriveUploadError] = useState<string | null>(null);
  const [authorizingDrive, setAuthorizingDrive] = useState(false);
  const [formErrors, setFormErrors] = useState<string[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [driveDragActive, setDriveDragActive] = useState(false);

  const remainingDriveSlots = CLAIM_LIMITS.MAX_ATTACHMENTS - driveFiles.length;

  const groupedSpecificItems = React.useMemo(() => {
    const groups: Record<string, typeof SPECIFIC_ITEM_LIST> = {};
    for (const item of SPECIFIC_ITEM_LIST) {
      if (!groups[item.group]) {
        groups[item.group] = [];
      }
      groups[item.group].push(item);
    }
    return Object.entries(groups);
  }, []);

  const termOptions = React.useMemo(() => {
    const list: number[] = [];
    for (let t = MAX_FISCAL_TERM; t >= MIN_FISCAL_TERM; t -= 1) {
      list.push(t);
    }
    if (!list.includes(fiscalTerm)) {
      list.push(fiscalTerm);
      list.sort((a, b) => b - a);
    }
    return list;
  }, [fiscalTerm]);

  function toggleSpecificItem(key: SpecificItemKey) {
    setSpecificItems((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function handleAuthorizeDrive(
    forceConsent = false,
  ): Promise<string | null> {
    if (!onRefreshDriveToken) return null;
    setDriveUploadError(null);
    setAuthorizingDrive(true);
    try {
      return await onRefreshDriveToken(forceConsent);
    } finally {
      setAuthorizingDrive(false);
    }
  }

  async function uploadSingleFileWithToken(
    file: File,
    normalizedFolderId: string,
    token: string,
  ): Promise<{
    fileId: string;
    viewUrl: string;
    fileName: string;
    mimeType: string;
    folderId: string;
  }> {
    try {
      return await uploadDirectToGoogleDrive(file, normalizedFolderId, token);
    } catch (directErr) {
      if (!(directErr instanceof DriveDirectNetworkError)) {
        throw directErr;
      }

      const formData = new FormData();
      formData.append('file', file);
      formData.append('folderId', normalizedFolderId);

      const response = await fetch('/api/drive/upload', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
        },
        body: formData,
      });
      const parsed = await readJsonSafely<{
        fileId?: string;
        viewUrl?: string;
        fileName?: string;
        mimeType?: string;
        folderId?: string;
        code?: string;
        error?: string;
      }>(response);

      if (!parsed.okJson || !parsed.data) {
        throw new Error(
          buildUnexpectedResponseMessage(
            response.status,
            parsed.isHtml,
            'Googleドライブアップロード',
          ),
        );
      }

      const payload = parsed.data;
      if (response.status === 401 || payload.code === 'DRIVE_TOKEN_EXPIRED') {
        const authErr = new Error(
          payload.error ||
            'Googleドライブの認証有効期限が切れました。再度認証を確認してください。',
        ) as Error & { code?: string };
        authErr.code = 'DRIVE_TOKEN_EXPIRED';
        throw authErr;
      }

      if (!response.ok || !payload.viewUrl) {
        throw new Error(
          payload.error ||
            `${file.name} のGoogleドライブへのアップロードに失敗しました。`,
        );
      }

      const fallbackIdMatch = payload.viewUrl.match(/\/d\/([A-Za-z0-9_-]{5,128})/);
      return {
        fileId: payload.fileId || fallbackIdMatch?.[1] || '',
        viewUrl: payload.viewUrl,
        fileName: payload.fileName || file.name,
        mimeType: payload.mimeType || file.type || 'application/octet-stream',
        folderId: payload.folderId || normalizedFolderId,
      };
    }
  }

  async function handleDriveFilesSelected(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setDriveUploadError(null);

    const normalizedFolderId = extractDriveFolderId(driveFolderId);
    if (!/^[A-Za-z0-9_-]{5,128}$/.test(normalizedFolderId)) {
      setDriveUploadError(
        '先にアップロード先の Googleドライブ フォルダID（またはフォルダURL）を入力してください。',
      );
      if (driveFileInputRef.current) {
        driveFileInputRef.current.value = '';
      }
      return;
    }

    let token = driveAccessToken;
    if (!token && onRefreshDriveToken) {
      token = await handleAuthorizeDrive(false);
    }
    if (!token) {
      setDriveUploadError(
        'Googleドライブへアップロードするため、Googleアカウントの承認ポップアップを許可して再度お試しください。',
      );
      if (driveFileInputRef.current) {
        driveFileInputRef.current.value = '';
      }
      return;
    }

    const selected = Array.from(fileList);
    if (selected.length > remainingDriveSlots) {
      setDriveUploadError(
        `Googleドライブ添付は最大${CLAIM_LIMITS.MAX_ATTACHMENTS}件まで登録できます（残り${remainingDriveSlots}件）。`,
      );
    }

    const targets = selected.slice(0, remainingDriveSlots);
    if (targets.length === 0) return;

    setUploadingDriveCount((c) => c + targets.length);

    for (const file of targets) {
      try {
        if (file.size === 0) {
          throw new Error(
            `${file.name} は空のファイルのためアップロードできません。`,
          );
        }
        if (file.size > MAX_DRIVE_CLIENT_BYTES) {
          throw new Error(
            `${file.name} のサイズが上限（25MB）を超えています。25MB以下のファイルを選択してください。`,
          );
        }

        let uploaded: {
          fileId: string;
          viewUrl: string;
          fileName: string;
          mimeType: string;
          folderId: string;
        };

        try {
          uploaded = await uploadSingleFileWithToken(
            file,
            normalizedFolderId,
            token,
          );
        } catch (err) {
          const errCode =
            err && typeof err === 'object' && 'code' in err
              ? String((err as { code?: unknown }).code)
              : '';
          const msg = err instanceof Error ? err.message : '';
          const needsRefresh =
            errCode === 'DRIVE_TOKEN_EXPIRED' ||
            msg.includes('insufficient') ||
            msg.includes('Request had insufficient authentication scopes');

          if (needsRefresh && onRefreshDriveToken) {
            onClearDriveToken?.();
            const refreshed = await handleAuthorizeDrive(true);
            if (!refreshed) {
              throw err;
            }
            token = refreshed;
            uploaded = await uploadSingleFileWithToken(
              file,
              normalizedFolderId,
              token,
            );
          } else {
            throw err;
          }
        }

        if (uploaded.folderId) {
          setDriveFolderId(uploaded.folderId);
        }

        let localPreviewUrl: string | undefined;
        if (uploaded.fileId) {
          const cached = primeDriveMediaCache(
            uploaded.fileId,
            file,
            uploaded.mimeType,
          );
          localPreviewUrl = cached.objectUrl;
        }

        const safeUrl = isValidDriveViewUrl(uploaded.viewUrl.trim())
          ? uploaded.viewUrl.trim()
          : uploaded.fileId
            ? `https://drive.google.com/file/d/${encodeURIComponent(uploaded.fileId)}/view`
            : '';
        const safeName = (uploaded.fileName || file.name || 'attachment')
          .trim()
          .slice(0, CLAIM_LIMITS.MAX_ATTACHMENT_FILE_NAME_LENGTH);

        if (safeUrl && isValidDriveViewUrl(safeUrl)) {
          setDriveFiles((prev) => {
            if (prev.length >= CLAIM_LIMITS.MAX_ATTACHMENTS) return prev;
            return [
              ...prev,
              {
                url: safeUrl,
                fileName: safeName,
                mimeType: uploaded.mimeType || file.type || '',
                localPreviewUrl,
              },
            ];
          });
        }
      } catch (err) {
        setDriveUploadError(
          formatFetchErrorMessage(err, 'Googleドライブへのアップロード'),
        );
      } finally {
        setUploadingDriveCount((c) => Math.max(0, c - 1));
      }
    }

    if (driveFileInputRef.current) {
      driveFileInputRef.current.value = '';
    }
  }

  function handleRemoveDriveFile(index: number) {
    setDriveFiles((prev) => prev.filter((_, idx) => idx !== index));
  }

  function scrollToFormErrors() {
    window.setTimeout(() => {
      formErrorRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }, 30);
  }

  async function handleSave(overrideStatus?: ClaimStatus) {
    setFormErrors([]);
    const chosenStatus = overrideStatus || status;
    const numericLoss = Number(companyLossInput.replace(/,/g, '').trim() || '0');

    const rawInput: ClaimReportInput = {
      fiscalTerm,
      recordType,
      title,
      occurredAt,
      receivedAt,
      receiverName,
      receptionChannel,
      customerName,
      siteName,
      claimantName,
      specificItems,
      specificItemOther,
      description,
      rootCause,
      responseStatus,
      initialResponseTime,
      projectNumber,
      handoverPeriod,
      contractStaff,
      constructionStaff,
      companyLossAmount: Number.isNaN(numericLoss) ? 0 : numericLoss,
      status: chosenStatus,
      attachmentExternalIds: legacyAttachmentExternalIds,
      attachmentFileNames: legacyAttachmentFileNames,
      attachmentMimeTypes: legacyAttachmentMimeTypes,
      driveFolderId: extractDriveFolderId(driveFolderId),
      driveFileUrls: driveFiles.map((d) => d.url),
      driveFileNames: driveFiles.map((d) => d.fileName),
    };

    const sanitized = sanitizeClaimInput(rawInput);
    if (!sanitized.valid) {
      setFormErrors(sanitized.errors);
      scrollToFormErrors();
      return;
    }

    setSubmitting(true);
    try {
      await onSubmit(sanitized.data, chosenStatus);
    } catch (err) {
      setFormErrors([formatFormSubmissionError(err)]);
      scrollToFormErrors();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onCancel}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer whitespace-nowrap"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>戻る</span>
        </button>
        {initialReport && (
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {initialReport.reportNumber}
          </span>
        )}
      </div>

      {formErrors.length > 0 && (
        <div
          ref={formErrorRef}
          role="alert"
          className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800 space-y-1"
        >
          <div className="flex items-center gap-2 font-semibold">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>入力内容または保存処理を確認してください</span>
          </div>
          <ul className="list-disc list-inside text-xs space-y-0.5 pl-1">
            {formErrors.map((err, idx) => (
              <li key={idx}>{err}</li>
            ))}
          </ul>
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSave();
        }}
        className="space-y-6"
      >
        {/* 01. 期・区分・日時・受付情報 */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              01. 期・区分・日時・受付情報
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              対象期（現在 第{CURRENT_FISCAL_TERM}期）、ミス／クレーム区分、発生・受付日時および受付窓口を記録します
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="ledger-fiscal-term"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                対象期 <span className="text-red-600">*</span>
              </label>
              <select
                id="ledger-fiscal-term"
                value={fiscalTerm}
                onChange={(e) => setFiscalTerm(Number(e.target.value))}
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none tabular-nums"
              >
                {termOptions.map((term) => (
                  <option key={term} value={term}>
                    第{term}期{term === CURRENT_FISCAL_TERM ? '（現在）' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 mb-1.5">
                区分 <span className="text-red-600">*</span>
              </span>
              <div className="grid grid-cols-2 gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg">
                {(['mistake', 'claim'] as RecordType[]).map((typeKey) => {
                  const active = recordType === typeKey;
                  return (
                    <button
                      key={typeKey}
                      type="button"
                      onClick={() => setRecordType(typeKey)}
                      className={`py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                        active
                          ? typeKey === 'claim'
                            ? 'bg-white text-red-700 shadow-sm'
                            : 'bg-white text-amber-700 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {RECORD_TYPE_LABELS[typeKey]}
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <label
                htmlFor="ledger-reception-channel"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                受付区分 <span className="text-red-600">*</span>
              </label>
              <select
                id="ledger-reception-channel"
                value={receptionChannel}
                onChange={(e) =>
                  setReceptionChannel(e.target.value as ReceptionChannel)
                }
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                {Object.entries(RECEPTION_CHANNEL_LABELS).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="ledger-occurred-at"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                発生日時 <span className="text-red-600">*</span>
              </label>
              <input
                id="ledger-occurred-at"
                type="datetime-local"
                required
                value={occurredAt}
                onChange={(e) => setOccurredAt(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-received-at"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                受付日時
              </label>
              <input
                id="ledger-received-at"
                type="datetime-local"
                value={receivedAt}
                onChange={(e) => setReceivedAt(e.target.value)}
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-receiver-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                受付者 <span className="text-red-600">*</span>
              </label>
              <input
                id="ledger-receiver-name"
                type="text"
                required
                maxLength={CLAIM_LIMITS.RECEIVER_NAME_MAX}
                value={receiverName}
                onChange={(e) => setReceiverName(e.target.value)}
                placeholder="例：鈴木 智章"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* 02. 顧客・現場・申出者 */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              02. 顧客・現場・申出者
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              顧客名または取引先名、現場名、申出者を登録します
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="ledger-customer-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                顧客名 / 取引先名 <span className="text-red-600">*</span>
              </label>
              <input
                id="ledger-customer-name"
                type="text"
                required
                maxLength={CLAIM_LIMITS.CUSTOMER_NAME_MAX}
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                placeholder="例：株式会社〇〇建設"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-site-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                現場名 <span className="text-red-600">*</span>
              </label>
              <input
                id="ledger-site-name"
                type="text"
                required
                maxLength={CLAIM_LIMITS.SITE_NAME_MAX}
                value={siteName}
                onChange={(e) => setSiteName(e.target.value)}
                placeholder="例：〇〇マンション新築工事（A棟）"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-claimant-name"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                申出者
              </label>
              <input
                id="ledger-claimant-name"
                type="text"
                maxLength={CLAIM_LIMITS.CLAIMANT_NAME_MAX}
                value={claimantName}
                onChange={(e) => setClaimantName(e.target.value)}
                placeholder="例：オーナー山田様 / 所長 佐藤"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
        </section>

        {/* 03. 特定項目・発生内容 */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              03. 特定項目・発生内容
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              該当する特定項目（複数選択可）と具体的な内容を記述してください
            </p>
          </div>

          <div className="space-y-5">
            <div>
              <label
                htmlFor="ledger-title"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                件名（台帳見出し） <span className="text-red-600">*</span>
              </label>
              <input
                id="ledger-title"
                type="text"
                required
                maxLength={CLAIM_LIMITS.TITLE_MAX}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="例：3階バルコニー掃き出し窓サッシ周りの雨漏り"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-slate-700">
                  特定項目 <span className="text-red-600">*</span>
                  <span className="text-slate-400 font-normal ml-2">
                    （複数選択可 · 選択中 {specificItems.length}件）
                  </span>
                </span>
              </div>

              <div className="border border-slate-200 rounded-lg divide-y divide-slate-200 bg-slate-50/40">
                {groupedSpecificItems.map(([groupName, items]) => (
                  <div key={groupName} className="p-3.5">
                    <p className="text-[11px] font-semibold text-slate-500 mb-2.5">
                      {groupName}
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {items.map((item) => {
                        const checked = specificItems.includes(item.key);
                        return (
                          <label
                            key={item.key}
                            className={`flex items-center gap-2 px-2.5 py-2 rounded-md border text-xs transition-colors cursor-pointer ${
                              checked
                                ? 'bg-blue-50 border-blue-600 text-blue-900 font-medium'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleSpecificItem(item.key)}
                              className="rounded border-slate-300 text-blue-600 focus:ring-blue-600"
                            />
                            <span className="truncate">{item.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>

              {specificItems.includes('other') && (
                <div className="mt-3">
                  <label
                    htmlFor="ledger-specific-other"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    特定項目「その他」の詳細 <span className="text-red-600">*</span>
                  </label>
                  <input
                    id="ledger-specific-other"
                    type="text"
                    required
                    maxLength={CLAIM_LIMITS.SPECIFIC_ITEM_OTHER_MAX}
                    value={specificItemOther}
                    onChange={(e) => setSpecificItemOther(e.target.value)}
                    placeholder="その他の項目内容を具体的に記入してください"
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
                  />
                </div>
              )}
            </div>

            <div>
              <label
                htmlFor="ledger-description"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                内容 <span className="text-red-600">*</span>
              </label>
              <textarea
                id="ledger-description"
                required
                rows={4}
                maxLength={CLAIM_LIMITS.DESCRIPTION_MAX}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="発生箇所、事象の詳細、申出の経緯やご要望などを具体的に記述してください。"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none leading-relaxed"
              />
            </div>
          </div>
        </section>

        {/* 04. 概要・初動対応 */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-3">
            <h2 className="text-base font-semibold text-slate-900">
              04. 概要・初動対応
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              工事番号、引渡時期、契約・工事担当者、自社損失金額および初動対応時間を記録します
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="ledger-project-number"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                工事番号
              </label>
              <input
                id="ledger-project-number"
                type="text"
                maxLength={CLAIM_LIMITS.PROJECT_NUMBER_MAX}
                value={projectNumber}
                onChange={(e) => setProjectNumber(e.target.value)}
                placeholder="例：K-65-0142"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-handover-period"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                引渡時期
              </label>
              <input
                id="ledger-handover-period"
                type="text"
                maxLength={CLAIM_LIMITS.HANDOVER_PERIOD_MAX}
                value={handoverPeriod}
                onChange={(e) => setHandoverPeriod(e.target.value)}
                placeholder="例：2026年9月 / 施工中"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-company-loss"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                自社損失金額（円）
              </label>
              <input
                id="ledger-company-loss"
                type="number"
                min={0}
                max={CLAIM_LIMITS.COMPANY_LOSS_MAX}
                step={1}
                value={companyLossInput}
                onChange={(e) => setCompanyLossInput(e.target.value)}
                placeholder="0"
                className="w-full px-3 py-2 text-sm font-mono tabular-nums bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none text-right"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-contract-staff"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                契約時担当者
              </label>
              <input
                id="ledger-contract-staff"
                type="text"
                maxLength={CLAIM_LIMITS.CONTRACT_STAFF_MAX}
                value={contractStaff}
                onChange={(e) => setContractStaff(e.target.value)}
                placeholder="例：高橋 一郎"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-construction-staff"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                工事担当者
              </label>
              <input
                id="ledger-construction-staff"
                type="text"
                maxLength={CLAIM_LIMITS.CONSTRUCTION_STAFF_MAX}
                value={constructionStaff}
                onChange={(e) => setConstructionStaff(e.target.value)}
                placeholder="例：田中 健太"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-initial-response"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                初動対応時間
              </label>
              <input
                id="ledger-initial-response"
                type="text"
                maxLength={CLAIM_LIMITS.INITIAL_RESPONSE_TIME_MAX}
                value={initialResponseTime}
                onChange={(e) => setInitialResponseTime(e.target.value)}
                placeholder="例：30分 / 受付後2時間"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <div className="flex flex-wrap gap-1.5 mt-1.5">
                {INITIAL_RESPONSE_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setInitialResponseTime(preset)}
                    className="px-2 py-0.5 text-[11px] text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded transition-colors cursor-pointer"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* 05. 原因追及・対応状況・添付資料 */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="border-b border-slate-200 pb-3 flex flex-wrap items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                05. 原因追及・対応状況・添付資料
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                原因追及や現在の対応進捗、現場写真・PDF資料（最大{CLAIM_LIMITS.MAX_ATTACHMENTS}件）を登録します
              </p>
            </div>
            {isEditing && (
              <div className="w-48">
                <label
                  htmlFor="ledger-status"
                  className="block text-[11px] font-medium text-slate-600 mb-1"
                >
                  ステータス
                </label>
                <select
                  id="ledger-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ClaimStatus)}
                  className="w-full px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
                >
                  {Object.entries(STATUS_LABELS).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div>
              <label
                htmlFor="ledger-root-cause"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                原因追及
              </label>
              <textarea
                id="ledger-root-cause"
                rows={3}
                maxLength={CLAIM_LIMITS.ROOT_CAUSE_MAX}
                value={rootCause}
                onChange={(e) => setRootCause(e.target.value)}
                placeholder="施工手順・材料・設計・伝達事項などにおける原因の調査内容（詳細画面から随時更新できます）"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none leading-relaxed"
              />
            </div>

            <div>
              <label
                htmlFor="ledger-response-status"
                className="block text-xs font-medium text-slate-700 mb-1.5"
              >
                対応状況・是正処置
              </label>
              <textarea
                id="ledger-response-status"
                rows={3}
                maxLength={CLAIM_LIMITS.RESPONSE_STATUS_MAX}
                value={responseStatus}
                onChange={(e) => setResponseStatus(e.target.value)}
                placeholder="現在の対応状況、是正手配、お客様への報告状況、再発防止策（詳細画面から随時更新できます）"
                className="w-full px-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none leading-relaxed"
              />
            </div>

            {/* Google Drive Folder Upload */}
            <div className="pt-3 border-t border-slate-200 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-medium text-slate-800">
                    Googleドライブ 保存（画像・PDF・資料）
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    指定のGoogleドライブフォルダIDへファイルを直接保存し、取得した表示URLを台帳レコードに記録して一覧からすぐ開けるようにします
                  </p>
                </div>
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {driveFiles.length} / {CLAIM_LIMITS.MAX_ATTACHMENTS} 件
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                <div className="md:col-span-2">
                  <label
                    htmlFor="ledger-drive-folder-id"
                    className="block text-xs font-medium text-slate-700 mb-1.5"
                  >
                    アップロード先 Googleドライブ フォルダID（またはフォルダURL）
                  </label>
                  <div className="relative">
                    <FolderOpen className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="ledger-drive-folder-id"
                      type="text"
                      maxLength={300}
                      value={driveFolderId}
                      onChange={(e) => setDriveFolderId(e.target.value)}
                      placeholder="例：1AbCdEfGhIjKlMnOpQrStUvWxYz または https://drive.google.com/drive/folders/..."
                      className="w-full pl-9 pr-3 py-2 text-xs font-mono bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <div
                    title={userEmail ? `連携アカウント: ${userEmail}` : undefined}
                    className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg h-[38px] whitespace-nowrap"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0" />
                    <span>Googleドライブ連携済み</span>
                  </div>
                </div>
              </div>

              {(driveUploadError || driveAuthError) && (
                <div
                  role="alert"
                  className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800 flex flex-wrap items-center justify-between gap-2"
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{driveUploadError || driveAuthError}</span>
                  </div>
                  <button
                    type="button"
                    disabled={authorizingDrive}
                    onClick={() => void handleAuthorizeDrive(true)}
                    className="px-2.5 py-1 text-xs font-medium text-red-800 bg-white border border-red-300 rounded-md hover:bg-red-100 disabled:opacity-50 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
                  >
                    {authorizingDrive ? '確認中...' : 'Googleドライブ認証を再確認'}
                  </button>
                </div>
              )}

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  if (remainingDriveSlots > 0) setDriveDragActive(true);
                }}
                onDragLeave={() => setDriveDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDriveDragActive(false);
                  if (remainingDriveSlots > 0) {
                    void handleDriveFilesSelected(e.dataTransfer.files);
                  }
                }}
                className={`border border-dashed rounded-xl p-6 text-center transition-colors ${
                  driveDragActive
                    ? 'border-blue-600 bg-blue-50/50'
                    : 'border-slate-300 bg-slate-50/60'
                } ${remainingDriveSlots === 0 ? 'opacity-60' : ''}`}
              >
                <input
                  ref={driveFileInputRef}
                  type="file"
                  accept="image/*,.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt"
                  multiple
                  disabled={
                    remainingDriveSlots === 0 ||
                    uploadingDriveCount > 0 ||
                    authorizingDrive
                  }
                  onChange={(e) =>
                    void handleDriveFilesSelected(e.target.files)
                  }
                  className="hidden"
                  id="ledger-drive-upload"
                />
                <div className="flex flex-col items-center">
                  {uploadingDriveCount > 0 || authorizingDrive ? (
                    <Loader2 className="w-6 h-6 text-blue-600 animate-spin mb-2" />
                  ) : (
                    <HardDriveUpload className="w-6 h-6 text-slate-400 mb-2" />
                  )}
                  <p className="text-sm font-medium text-slate-800">
                    {authorizingDrive
                      ? 'Googleドライブ連携を認証中...'
                      : uploadingDriveCount > 0
                        ? `Googleドライブへ保存中（残り ${uploadingDriveCount} 件）...`
                        : remainingDriveSlots > 0
                          ? '画像・PDFなどの資料をドラッグ＆ドロップ、または選択してDriveへ保存'
                          : `Googleドライブ添付の上限（${CLAIM_LIMITS.MAX_ATTACHMENTS}件）に達しました`}
                  </p>
                  <p className="text-xs text-slate-500 mt-1">
                    画像（PNG/JPEG/WebP/GIF）・PDF・Office資料（最大 25MB / 1ファイル・HStorageには保存されません）
                  </p>
                  <label
                    htmlFor="ledger-drive-upload"
                    className={`mt-4 inline-flex items-center gap-2 px-4 py-2 text-xs font-medium rounded-lg border transition-colors ${
                      remainingDriveSlots > 0 &&
                      uploadingDriveCount === 0 &&
                      !authorizingDrive
                        ? 'bg-blue-700 border-blue-700 text-white hover:bg-blue-800 cursor-pointer'
                        : 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                    }`}
                  >
                    <HardDriveUpload className="w-3.5 h-3.5" />
                    <span>ファイルを選択してDriveへ保存</span>
                  </label>
                </div>
              </div>

              {driveFiles.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4 pt-1">
                  {driveFiles.map((item, idx) => (
                    <DriveAttachment
                      key={`${item.url}-${idx}`}
                      driveUrl={item.url}
                      fileName={item.fileName}
                      driveAccessToken={driveAccessToken}
                      localPreviewUrl={item.localPreviewUrl || null}
                      mimeTypeHint={item.mimeType || ''}
                      onRefreshDriveToken={onRefreshDriveToken}
                      onClearDriveToken={onClearDriveToken}
                      onPreview={(payload) => setPreviewAttachment(payload)}
                      onRemove={() => handleRemoveDriveFile(idx)}
                    />
                  ))}
                </div>
              )}
            </div>
          </div>
        </section>

        {formErrors.length > 0 && (
          <div
            role="alert"
            className="p-4 bg-red-50 border border-red-200 rounded-xl text-sm text-red-800 space-y-1"
          >
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>入力内容または保存処理を確認してください</span>
            </div>
            <ul className="list-disc list-inside text-xs space-y-0.5 pl-1">
              {formErrors.map((err, idx) => (
                <li key={idx}>{err}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-wrap items-center justify-end gap-3 pt-2 pb-8">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            キャンセル
          </button>

          {!isEditing ? (
            <>
              <button
                type="button"
                disabled={submitting || uploadingDriveCount > 0}
                onClick={() => void handleSave('draft')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                <Save className="w-4 h-4" />
                <span>下書き保存</span>
              </button>
              <button
                type="button"
                disabled={submitting || uploadingDriveCount > 0}
                onClick={() => void handleSave('submitted')}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
              >
                {submitting ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Send className="w-4 h-4" />
                )}
                <span>台帳に登録</span>
              </button>
            </>
          ) : (
            <button
              type="submit"
              disabled={submitting || uploadingDriveCount > 0}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 disabled:opacity-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              {submitting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Save className="w-4 h-4" />
              )}
              <span>変更を保存</span>
            </button>
          )}
        </div>
      </form>

      {previewAttachment && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={previewAttachment.fileName}
          onClick={() => setPreviewAttachment(null)}
          className="fixed inset-0 z-50 bg-slate-950/80 flex items-center justify-center p-4"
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
                  {previewAttachment.driveUrl}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {isValidDriveViewUrl(previewAttachment.driveUrl) && (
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
              {isDriveImageFile(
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
              ) : isDrivePdfFile(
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
                  このファイル形式はプレビューに対応していません。保存または「Driveで開く」をご利用ください。
                </p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
