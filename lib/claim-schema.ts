import { Timestamp } from 'firebase/firestore';

export const CURRENT_FISCAL_TERM = 65;
export const MIN_FISCAL_TERM = 50;
export const MAX_FISCAL_TERM = 70;

export type RecordType = 'mistake' | 'claim';
export type ReceptionChannel = 'email' | 'phone' | 'direct' | 'letter';

export type SpecificItemKey =
  | 'accident'
  | 'theft'
  | 'rain_leak'
  | 'cracking'
  | 'water_leak'
  | 'condensation'
  | 'mold'
  | 'fittings'
  | 'construction_defect'
  | 'electrical_trouble'
  | 'plumbing_trouble'
  | 'hvac_trouble'
  | 'indoor_sound'
  | 'noise_vibration'
  | 'abnormal_sound'
  | 'neighbor_damage'
  | 'neighbor_consideration'
  | 'design_issue'
  | 'privacy_claim'
  | 'response_delay'
  | 'customer_service'
  | 'budget_increase'
  | 'communication_lack'
  | 'other';

export type ClaimStatus =
  | 'draft'
  | 'submitted'
  | 'investigating'
  | 'resolved'
  | 'closed';

export type ClaimActionType =
  | 'created'
  | 'updated'
  | 'progress_updated'
  | 'status_changed'
  | 'comment'
  | 'attachment_added';

export interface ClaimReport {
  id: string;
  reportNumber: string;
  fiscalTerm: number;
  authorId: string;
  authorName: string;
  recordType: RecordType;
  title: string;
  occurredAt: string;
  receivedAt: string;
  receiverName: string;
  receptionChannel: ReceptionChannel;
  customerName: string;
  siteName: string;
  claimantName: string;
  specificItems: SpecificItemKey[];
  specificItemOther: string;
  description: string;
  rootCause: string;
  responseStatus: string;
  initialResponseTime: string;
  projectNumber: string;
  handoverPeriod: string;
  contractStaff: string;
  constructionStaff: string;
  companyLossAmount: number;
  status: ClaimStatus;
  attachmentExternalIds: string[];
  attachmentFileNames: string[];
  attachmentMimeTypes: string[];
  driveFolderId: string;
  driveFileUrls: string[];
  driveFileNames: string[];
  createdAt: Timestamp | null;
  updatedAt: Timestamp | null;
}

export interface ClaimActivity {
  id: string;
  reportId: string;
  reportAuthorId: string;
  authorId: string;
  authorName: string;
  actionType: ClaimActionType;
  note: string;
  createdAt: Timestamp | null;
}

export interface ClaimReportInput {
  fiscalTerm: number;
  recordType: RecordType;
  title: string;
  occurredAt: string;
  receivedAt: string;
  receiverName: string;
  receptionChannel: ReceptionChannel;
  customerName: string;
  siteName: string;
  claimantName: string;
  specificItems: SpecificItemKey[];
  specificItemOther: string;
  description: string;
  rootCause: string;
  responseStatus: string;
  initialResponseTime: string;
  projectNumber: string;
  handoverPeriod: string;
  contractStaff: string;
  constructionStaff: string;
  companyLossAmount: number;
  status: ClaimStatus;
  attachmentExternalIds: string[];
  attachmentFileNames: string[];
  attachmentMimeTypes: string[];
  driveFolderId: string;
  driveFileUrls: string[];
  driveFileNames: string[];
}

export const CLAIM_LIMITS = {
  MAX_ATTACHMENTS: 10,
  MAX_ATTACHMENT_FILE_NAME_LENGTH: 200,
  MAX_ATTACHMENT_MIME_LENGTH: 120,
  REPORT_NUMBER_PATTERN: /^(CLM|MCL)-[0-9]{8}-[A-Z0-9]{4,8}$/,
  EXTERNAL_ID_PATTERN: /^[A-Za-z0-9_-]{8,128}$/,
  DRIVE_FOLDER_ID_MAX: 128,
  DRIVE_FOLDER_ID_PATTERN: /^([A-Za-z0-9_-]{5,128})?$/,
  DRIVE_URL_MIN: 25,
  DRIVE_URL_MAX: 500,
  DRIVE_URL_PATTERN: /^https:\/\/(drive|docs)\.google\.com\/.*$/,
  DATETIME_PATTERN: /^[0-9]{4}-[0-9]{2}-[0-9]{2}(T[0-9]{2}:[0-9]{2})?$/,
  TITLE_MAX: 160,
  RECEIVER_NAME_MAX: 100,
  CUSTOMER_NAME_MAX: 120,
  SITE_NAME_MAX: 160,
  CLAIMANT_NAME_MAX: 100,
  SPECIFIC_ITEM_OTHER_MAX: 200,
  AUTHOR_NAME_MAX: 100,
  DESCRIPTION_MAX: 4000,
  ROOT_CAUSE_MAX: 3000,
  RESPONSE_STATUS_MAX: 3000,
  INITIAL_RESPONSE_TIME_MAX: 64,
  PROJECT_NUMBER_MAX: 64,
  HANDOVER_PERIOD_MAX: 64,
  CONTRACT_STAFF_MAX: 100,
  CONSTRUCTION_STAFF_MAX: 100,
  COMPANY_LOSS_MAX: 10000000000,
  NOTE_MAX: 1500,
} as const;

export const RECORD_TYPE_LABELS: Record<RecordType, string> = {
  mistake: 'ミス',
  claim: 'クレーム',
};

export const RECEPTION_CHANNEL_LABELS: Record<ReceptionChannel, string> = {
  email: 'メール',
  phone: '電話',
  direct: '直接',
  letter: '手紙',
};

export const SPECIFIC_ITEM_LIST: Array<{
  key: SpecificItemKey;
  label: string;
  group: string;
}> = [
  { key: 'accident', label: '事故', group: '安全・保安' },
  { key: 'theft', label: '盗難', group: '安全・保安' },
  { key: 'rain_leak', label: '雨漏', group: '建物・施工品質' },
  { key: 'cracking', label: 'ヒビ割れ', group: '建物・施工品質' },
  { key: 'water_leak', label: '漏水', group: '建物・施工品質' },
  { key: 'condensation', label: '結露', group: '建物・施工品質' },
  { key: 'mold', label: 'カビの発生', group: '建物・施工品質' },
  { key: 'fittings', label: '建具', group: '建物・施工品質' },
  { key: 'construction_defect', label: '施工不良', group: '建物・施工品質' },
  { key: 'electrical_trouble', label: '電気設備トラブル', group: '設備トラブル' },
  { key: 'plumbing_trouble', label: '給排水トラブル', group: '設備トラブル' },
  { key: 'hvac_trouble', label: '空調トラブル', group: '設備トラブル' },
  { key: 'indoor_sound', label: '室内音問題', group: '音・振動・近隣' },
  { key: 'noise_vibration', label: '騒音・振動', group: '音・振動・近隣' },
  { key: 'abnormal_sound', label: '異音発生', group: '音・振動・近隣' },
  { key: 'neighbor_damage', label: '近隣破損', group: '音・振動・近隣' },
  { key: 'neighbor_consideration', label: '近隣への配慮不足', group: '音・振動・近隣' },
  { key: 'design_issue', label: '設計に起因する対応', group: '設計・管理・業務' },
  { key: 'privacy_claim', label: '個人情報によるクレーム', group: '設計・管理・業務' },
  { key: 'response_delay', label: 'クレーム対応遅延', group: '設計・管理・業務' },
  { key: 'customer_service', label: '顧客対応', group: '設計・管理・業務' },
  { key: 'budget_increase', label: '実行予算増額', group: '設計・管理・業務' },
  { key: 'communication_lack', label: '関係者意思疎通不足', group: '設計・管理・業務' },
  { key: 'other', label: 'その他', group: 'その他' },
];

export const SPECIFIC_ITEM_LABELS: Record<SpecificItemKey, string> =
  Object.fromEntries(
    SPECIFIC_ITEM_LIST.map((item) => [item.key, item.label]),
  ) as Record<SpecificItemKey, string>;

export const STATUS_LABELS: Record<ClaimStatus, string> = {
  draft: '下書き',
  submitted: '受付済',
  investigating: '調査・対応中',
  resolved: '完了',
  closed: 'クローズ',
};

export const ACTION_TYPE_LABELS: Record<ClaimActionType, string> = {
  created: '台帳登録',
  updated: '内容編集',
  progress_updated: '原因追及・対応状況更新',
  status_changed: 'ステータス変更',
  comment: '経過メモ追記',
  attachment_added: '添付資料追加',
};

export function generateReportNumber(date = new Date()): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 6; i += 1) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `MCL-${yyyy}${mm}${dd}-${suffix}`;
}

export function formatDateTimeDisplay(value: string): string {
  if (!value) return '—';
  return value.replace('T', ' ');
}

export function formatCurrencyJPY(amount: number): string {
  if (!Number.isFinite(amount)) return '¥0';
  return new Intl.NumberFormat('ja-JP', {
    style: 'currency',
    currency: 'JPY',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function extractDriveFolderId(rawInput: string): string {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) return '';
  if (trimmed.includes('drive.google.com')) {
    const folderMatch = trimmed.match(/\/folders\/([A-Za-z0-9_-]{5,128})/);
    if (folderMatch?.[1]) {
      return folderMatch[1];
    }
    try {
      const parsed = new URL(trimmed);
      const idParam = parsed.searchParams.get('id');
      if (idParam && /^[A-Za-z0-9_-]{5,128}$/.test(idParam)) {
        return idParam;
      }
    } catch {
      // Fall through
    }
  }
  return trimmed;
}

export function extractDriveFileId(rawUrl: string): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  const pathMatch = trimmed.match(/\/d\/([A-Za-z0-9_-]{5,128})/);
  if (pathMatch?.[1]) {
    return pathMatch[1];
  }
  try {
    const parsed = new URL(trimmed);
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[A-Za-z0-9_-]{5,128}$/.test(idParam)) {
      return idParam;
    }
  } catch {
    // Fall through
  }
  return null;
}

export function isValidDriveViewUrl(rawUrl: string): boolean {
  const trimmed = (rawUrl || '').trim();
  return (
    trimmed.length >= CLAIM_LIMITS.DRIVE_URL_MIN &&
    trimmed.length <= CLAIM_LIMITS.DRIVE_URL_MAX &&
    CLAIM_LIMITS.DRIVE_URL_PATTERN.test(trimmed)
  );
}

export function formatSpecificItemsSummary(
  items: SpecificItemKey[],
  otherText: string,
): string {
  if (!items || items.length === 0) return '—';
  return items
    .map((key) => {
      if (key === 'other' && otherText.trim()) {
        return `その他（${otherText.trim()}）`;
      }
      return SPECIFIC_ITEM_LABELS[key] || key;
    })
    .join('、');
}

function normalizeClaimDateTime(raw: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '';
  const match = trimmed.match(/^([0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2})/);
  if (match?.[1]) return match[1];
  return trimmed;
}

export function sanitizeClaimInput(raw: ClaimReportInput): {
  valid: boolean;
  errors: string[];
  data: ClaimReportInput;
} {
  const errors: string[] = [];

  const fiscalTerm = Number.isFinite(raw.fiscalTerm)
    ? Math.trunc(raw.fiscalTerm)
    : CURRENT_FISCAL_TERM;
  const title = raw.title.trim().slice(0, CLAIM_LIMITS.TITLE_MAX);
  const occurredAt = normalizeClaimDateTime(raw.occurredAt);
  const receivedAt = normalizeClaimDateTime(raw.receivedAt);
  const receiverName = raw.receiverName.trim().slice(0, CLAIM_LIMITS.RECEIVER_NAME_MAX);
  const customerName = raw.customerName.trim().slice(0, CLAIM_LIMITS.CUSTOMER_NAME_MAX);
  const siteName = raw.siteName.trim().slice(0, CLAIM_LIMITS.SITE_NAME_MAX);
  const claimantName = raw.claimantName.trim().slice(0, CLAIM_LIMITS.CLAIMANT_NAME_MAX);
  const specificItemOther = raw.specificItemOther
    .trim()
    .slice(0, CLAIM_LIMITS.SPECIFIC_ITEM_OTHER_MAX);
  const description = raw.description.trim().slice(0, CLAIM_LIMITS.DESCRIPTION_MAX);
  const rootCause = raw.rootCause.trim().slice(0, CLAIM_LIMITS.ROOT_CAUSE_MAX);
  const responseStatus = raw.responseStatus
    .trim()
    .slice(0, CLAIM_LIMITS.RESPONSE_STATUS_MAX);
  const initialResponseTime = raw.initialResponseTime
    .trim()
    .slice(0, CLAIM_LIMITS.INITIAL_RESPONSE_TIME_MAX);
  const projectNumber = raw.projectNumber.trim().slice(0, CLAIM_LIMITS.PROJECT_NUMBER_MAX);
  const handoverPeriod = raw.handoverPeriod
    .trim()
    .slice(0, CLAIM_LIMITS.HANDOVER_PERIOD_MAX);
  const contractStaff = raw.contractStaff.trim().slice(0, CLAIM_LIMITS.CONTRACT_STAFF_MAX);
  const constructionStaff = raw.constructionStaff
    .trim()
    .slice(0, CLAIM_LIMITS.CONSTRUCTION_STAFF_MAX);

  const parsedLoss = Number.isFinite(raw.companyLossAmount)
    ? Math.max(0, Math.min(CLAIM_LIMITS.COMPANY_LOSS_MAX, Math.trunc(raw.companyLossAmount)))
    : 0;

  const validKeySet = new Set<SpecificItemKey>(
    SPECIFIC_ITEM_LIST.map((item) => item.key),
  );
  const uniqueSpecificItems = Array.from(
    new Set(raw.specificItems.filter((k) => validKeySet.has(k))),
  );

  if (fiscalTerm < 1 || fiscalTerm > 200) {
    errors.push('期は 1 〜 200 の範囲で指定してください。');
  }
  if (!title) errors.push('件名を入力してください。');
  if (!CLAIM_LIMITS.DATETIME_PATTERN.test(occurredAt)) {
    errors.push('発生日時を入力してください。');
  }
  if (receivedAt && !CLAIM_LIMITS.DATETIME_PATTERN.test(receivedAt)) {
    errors.push('受付日時の形式が正しくありません。');
  }
  if (!receiverName) errors.push('受付者を入力してください。');
  if (!customerName) errors.push('顧客名 / 取引先名を入力してください。');
  if (!siteName) errors.push('現場名を入力してください。');
  if (uniqueSpecificItems.length === 0) {
    errors.push('特定項目を1つ以上選択してください。');
  }
  if (uniqueSpecificItems.includes('other') && !specificItemOther) {
    errors.push('特定項目で「その他」を選択した場合は具体的内容を記入してください。');
  }
  if (!description) errors.push('内容を入力してください。');

  const pairedAttachments: Array<{
    externalId: string;
    fileName: string;
    mimeType: string;
  }> = [];
  for (
    let i = 0;
    i < Math.min(raw.attachmentExternalIds.length, CLAIM_LIMITS.MAX_ATTACHMENTS);
    i += 1
  ) {
    const extId = (raw.attachmentExternalIds[i] || '').trim();
    const fName = (raw.attachmentFileNames[i] || `attachment_${i + 1}`)
      .trim()
      .slice(0, CLAIM_LIMITS.MAX_ATTACHMENT_FILE_NAME_LENGTH);
    const mime = (raw.attachmentMimeTypes[i] || 'application/octet-stream')
      .trim()
      .slice(0, CLAIM_LIMITS.MAX_ATTACHMENT_MIME_LENGTH);
    if (
      CLAIM_LIMITS.EXTERNAL_ID_PATTERN.test(extId) &&
      fName.length > 0 &&
      mime.length > 0
    ) {
      pairedAttachments.push({
        externalId: extId,
        fileName: fName,
        mimeType: mime,
      });
    }
  }

  const driveFolderId = extractDriveFolderId(raw.driveFolderId || '').slice(
    0,
    CLAIM_LIMITS.DRIVE_FOLDER_ID_MAX,
  );
  if (!CLAIM_LIMITS.DRIVE_FOLDER_ID_PATTERN.test(driveFolderId)) {
    errors.push('GoogleドライブのフォルダIDの形式が正しくありません。');
  }

  const pairedDriveFiles: Array<{ url: string; fileName: string }> = [];
  const rawDriveUrls = Array.isArray(raw.driveFileUrls) ? raw.driveFileUrls : [];
  const rawDriveNames = Array.isArray(raw.driveFileNames) ? raw.driveFileNames : [];
  for (
    let i = 0;
    i < Math.min(rawDriveUrls.length, CLAIM_LIMITS.MAX_ATTACHMENTS);
    i += 1
  ) {
    const url = (rawDriveUrls[i] || '').trim();
    const fileName = (rawDriveNames[i] || `drive_file_${i + 1}`)
      .trim()
      .slice(0, CLAIM_LIMITS.MAX_ATTACHMENT_FILE_NAME_LENGTH);
    if (isValidDriveViewUrl(url) && fileName.length > 0) {
      pairedDriveFiles.push({ url, fileName });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    data: {
      fiscalTerm,
      recordType: raw.recordType,
      title,
      occurredAt,
      receivedAt,
      receiverName,
      receptionChannel: raw.receptionChannel,
      customerName,
      siteName,
      claimantName,
      specificItems: uniqueSpecificItems,
      specificItemOther: uniqueSpecificItems.includes('other')
        ? specificItemOther
        : '',
      description,
      rootCause,
      responseStatus,
      initialResponseTime,
      projectNumber,
      handoverPeriod,
      contractStaff,
      constructionStaff,
      companyLossAmount: parsedLoss,
      status: raw.status,
      attachmentExternalIds: pairedAttachments.map((a) => a.externalId),
      attachmentFileNames: pairedAttachments.map((a) => a.fileName),
      attachmentMimeTypes: pairedAttachments.map((a) => a.mimeType),
      driveFolderId,
      driveFileUrls: pairedDriveFiles.map((d) => d.url),
      driveFileNames: pairedDriveFiles.map((d) => d.fileName),
    },
  };
}
