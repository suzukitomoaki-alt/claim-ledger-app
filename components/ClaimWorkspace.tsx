'use client';

import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  ClipboardList,
  FilePlus2,
  LogIn,
  LogOut,
  Menu,
  Plus,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  ClaimActivity,
  ClaimReport,
  ClaimReportInput,
  ClaimStatus,
  CURRENT_FISCAL_TERM,
  generateReportNumber,
  MAX_FISCAL_TERM,
  MIN_FISCAL_TERM,
  RecordType,
  SpecificItemKey,
  STATUS_LABELS,
} from '@/lib/claim-schema';
import {
  ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '@/lib/firebase';
import { ClaimDetailView } from './ClaimDetailView';
import { ClaimFormView } from './ClaimFormView';
import { ClaimListView } from './ClaimListView';
import { useFirebase } from './FirebaseProvider';

type WorkspaceView = 'list' | 'create' | 'detail' | 'edit';

const STATUS_KEYS: ClaimStatus[] = [
  'draft',
  'submitted',
  'investigating',
  'resolved',
  'closed',
];

function getTimeMillis(ts: Timestamp | null | undefined): number {
  if (!ts) return Date.now();
  try {
    return ts.toMillis();
  } catch {
    return 0;
  }
}

function mapDocToClaimReport(
  id: string,
  data: Record<string, unknown>,
): ClaimReport {
  const legacyImageIds = Array.isArray(data.imageExternalIds)
    ? data.imageExternalIds.map(String)
    : [];
  const legacyImageNames = Array.isArray(data.imageFileNames)
    ? data.imageFileNames.map(String)
    : [];

  const attachmentExternalIds = Array.isArray(data.attachmentExternalIds)
    ? data.attachmentExternalIds.map(String)
    : legacyImageIds;
  const attachmentFileNames = Array.isArray(data.attachmentFileNames)
    ? data.attachmentFileNames.map(String)
    : legacyImageNames;
  const attachmentMimeTypes = Array.isArray(data.attachmentMimeTypes)
    ? data.attachmentMimeTypes.map(String)
    : attachmentExternalIds.map(() => 'image/png');

  const specificItems = Array.isArray(data.specificItems)
    ? (data.specificItems.map(String) as SpecificItemKey[])
    : (['other'] as SpecificItemKey[]);

  return {
    id,
    reportNumber: String(data.reportNumber || ''),
    fiscalTerm:
      typeof data.fiscalTerm === 'number' && Number.isFinite(data.fiscalTerm)
        ? data.fiscalTerm
        : CURRENT_FISCAL_TERM,
    authorId: String(data.authorId || ''),
    authorName: String(data.authorName || ''),
    recordType: data.recordType === 'mistake' ? 'mistake' : 'claim',
    title: String(data.title || ''),
    occurredAt: String(data.occurredAt || ''),
    receivedAt: String(data.receivedAt || ''),
    receiverName: String(data.receiverName || data.authorName || ''),
    receptionChannel:
      data.receptionChannel === 'email' ||
      data.receptionChannel === 'phone' ||
      data.receptionChannel === 'direct' ||
      data.receptionChannel === 'letter'
        ? data.receptionChannel
        : 'phone',
    customerName: String(data.customerName || ''),
    siteName: String(data.siteName || data.productName || ''),
    claimantName: String(data.claimantName || ''),
    specificItems,
    specificItemOther: String(data.specificItemOther || ''),
    description: String(data.description || ''),
    rootCause: String(data.rootCause || ''),
    responseStatus: String(
      data.responseStatus ?? data.correctiveAction ?? '',
    ),
    initialResponseTime: String(data.initialResponseTime || ''),
    projectNumber: String(data.projectNumber ?? data.productCode ?? ''),
    handoverPeriod: String(data.handoverPeriod || ''),
    contractStaff: String(data.contractStaff || ''),
    constructionStaff: String(data.constructionStaff || ''),
    companyLossAmount:
      typeof data.companyLossAmount === 'number' &&
      Number.isFinite(data.companyLossAmount)
        ? data.companyLossAmount
        : 0,
    status:
      data.status === 'draft' ||
      data.status === 'submitted' ||
      data.status === 'investigating' ||
      data.status === 'resolved' ||
      data.status === 'closed'
        ? data.status
        : 'draft',
    attachmentExternalIds,
    attachmentFileNames,
    attachmentMimeTypes,
    driveFolderId: String(data.driveFolderId || ''),
    driveFileUrls: Array.isArray(data.driveFileUrls)
      ? data.driveFileUrls.map(String)
      : [],
    driveFileNames: Array.isArray(data.driveFileNames)
      ? data.driveFileNames.map(String)
      : [],
    createdAt: (data.createdAt as Timestamp) || null,
    updatedAt: (data.updatedAt as Timestamp) || null,
  };
}

export function ClaimWorkspace() {
  const {
    user,
    authReady,
    isAdmin,
    authError,
    driveAccessToken,
    signInWithGoogle,
    refreshDriveAccessToken,
    clearDriveAccessToken,
    signOut,
  } = useFirebase();

  const [view, setView] = useState<WorkspaceView>('list');
  const [reportsState, setReportsState] = useState<{
    uid: string | null;
    items: ClaimReport[];
  }>({ uid: null, items: [] });
  const [selectedReportId, setSelectedReportId] = useState<string | null>(null);
  const [activitiesState, setActivitiesState] = useState<{
    reportId: string | null;
    items: ClaimActivity[];
  }>({ reportId: null, items: [] });

  const [selectedTerm, setSelectedTerm] = useState<number | 'all'>(
    CURRENT_FISCAL_TERM,
  );
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<ClaimStatus | 'all'>('all');
  const [recordTypeFilter, setRecordTypeFilter] = useState<RecordType | 'all'>(
    'all',
  );
  const [specificItemFilter, setSpecificItemFilter] = useState<
    SpecificItemKey | 'all'
  >('all');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const activeUid =
    authReady && user && user.emailVerified ? user.uid : null;
  const reports = useMemo(
    () => (activeUid && reportsState.uid === activeUid ? reportsState.items : []),
    [activeUid, reportsState],
  );
  const loadingReports = Boolean(activeUid && reportsState.uid !== activeUid);
  const activities = useMemo(
    () =>
      selectedReportId && activitiesState.reportId === selectedReportId
        ? activitiesState.items
        : [],
    [selectedReportId, activitiesState],
  );

  // Subscribe to ClaimReports when authenticated & email verified
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) {
      return;
    }

    const isBootstrappedAdmin = user.email === ADMIN_EMAIL;
    const reportsCollection = collection(db, 'claims');
    const reportsQuery = isBootstrappedAdmin
      ? query(reportsCollection, limit(500))
      : query(
          reportsCollection,
          where('authorId', '==', user.uid),
          limit(500),
        );

    const unsubscribe = onSnapshot(
      reportsQuery,
      (snapshot) => {
        const items: ClaimReport[] = snapshot.docs.map((docSnap) =>
          mapDocToClaimReport(
            docSnap.id,
            docSnap.data() as Record<string, unknown>,
          ),
        );

        items.sort(
          (a, b) => getTimeMillis(b.createdAt) - getTimeMillis(a.createdAt),
        );
        setReportsState({ uid: user.uid, items });
      },
      (error) => {
        setReportsState({ uid: user.uid, items: [] });
        handleFirestoreError(error, OperationType.LIST, 'claims');
      },
    );

    return () => unsubscribe();
  }, [authReady, user]);

  const selectedReport = useMemo(
    () => reports.find((r) => r.id === selectedReportId) || null,
    [reports, selectedReportId],
  );

  // Subscribe to selected report's activities
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified || !selectedReportId) {
      return;
    }

    const activitiesPath = `claims/${selectedReportId}/activities`;
    const unsubscribe = onSnapshot(
      query(
        collection(db, 'claims', selectedReportId, 'activities'),
        limit(150),
      ),
      (snapshot) => {
        const items: ClaimActivity[] = snapshot.docs.map((docSnap) => {
          const data = docSnap.data();
          return {
            id: docSnap.id,
            reportId: String(data.reportId || ''),
            reportAuthorId: String(data.reportAuthorId || ''),
            authorId: String(data.authorId || ''),
            authorName: String(data.authorName || ''),
            actionType: data.actionType || 'comment',
            note: String(data.note || ''),
            createdAt: (data.createdAt as Timestamp) || null,
          };
        });
        items.sort(
          (a, b) => getTimeMillis(b.createdAt) - getTimeMillis(a.createdAt),
        );
        setActivitiesState({ reportId: selectedReportId, items });
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, activitiesPath);
      },
    );

    return () => unsubscribe();
  }, [authReady, user, selectedReportId]);

  const availableTerms = useMemo(() => {
    const termSet = new Set<number>();
    for (let t = CURRENT_FISCAL_TERM; t >= 60; t -= 1) {
      termSet.add(t);
    }
    for (const r of reports) {
      if (r.fiscalTerm >= 1 && r.fiscalTerm <= MAX_FISCAL_TERM) {
        termSet.add(r.fiscalTerm);
      }
    }
    if (
      typeof selectedTerm === 'number' &&
      selectedTerm >= MIN_FISCAL_TERM &&
      selectedTerm <= MAX_FISCAL_TERM
    ) {
      termSet.add(selectedTerm);
    }
    return Array.from(termSet).sort((a, b) => b - a);
  }, [reports, selectedTerm]);

  const termCounts = useMemo(() => {
    const counts: Record<number, number> = {};
    for (const r of reports) {
      counts[r.fiscalTerm] = (counts[r.fiscalTerm] || 0) + 1;
    }
    return counts;
  }, [reports]);

  const statusCounts = useMemo(() => {
    const targetReports =
      selectedTerm === 'all'
        ? reports
        : reports.filter((r) => r.fiscalTerm === selectedTerm);
    const counts: Record<ClaimStatus | 'all', number> = {
      all: targetReports.length,
      draft: 0,
      submitted: 0,
      investigating: 0,
      resolved: 0,
      closed: 0,
    };
    for (const r of targetReports) {
      if (r.status in counts) {
        counts[r.status] += 1;
      }
    }
    return counts;
  }, [reports, selectedTerm]);

  async function handleCreateReport(
    data: ClaimReportInput,
    targetStatus?: ClaimStatus,
  ) {
    if (!user) return;
    const newDocRef = doc(collection(db, 'claims'));
    const reportPath = `claims/${newDocRef.id}`;
    const finalStatus: ClaimStatus =
      targetStatus === 'draft' ? 'draft' : 'submitted';
    const reportNumber = generateReportNumber();
    const authorName = (
      user.displayName?.trim() ||
      user.email?.split('@')[0]?.trim() ||
      '担当者'
    ).slice(0, 100);

    try {
      await setDoc(newDocRef, {
        ...data,
        reportNumber,
        authorId: user.uid,
        authorName,
        status: finalStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'claims', newDocRef.id, 'activities'), {
        reportId: newDocRef.id,
        reportAuthorId: user.uid,
        authorId: user.uid,
        authorName,
        actionType: 'created',
        note:
          finalStatus === 'draft'
            ? `第${data.fiscalTerm}期 下書きレコード（${reportNumber}）を作成しました。`
            : `第${data.fiscalTerm}期 台帳レコード（${reportNumber}）を登録しました。`,
        createdAt: serverTimestamp(),
      });

      setSelectedTerm(data.fiscalTerm);
      setSelectedReportId(newDocRef.id);
      setView('detail');
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, reportPath);
    }
  }

  async function handleUpdateReport(data: ClaimReportInput) {
    if (!user || !selectedReport) return;
    const reportPath = `claims/${selectedReport.id}`;
    const actorName = (
      user.displayName?.trim() ||
      user.email?.split('@')[0]?.trim() ||
      '担当者'
    ).slice(0, 100);

    try {
      await updateDoc(doc(db, 'claims', selectedReport.id), {
        fiscalTerm: data.fiscalTerm,
        recordType: data.recordType,
        title: data.title,
        occurredAt: data.occurredAt,
        receivedAt: data.receivedAt,
        receiverName: data.receiverName,
        receptionChannel: data.receptionChannel,
        customerName: data.customerName,
        siteName: data.siteName,
        claimantName: data.claimantName,
        specificItems: data.specificItems,
        specificItemOther: data.specificItemOther,
        description: data.description,
        rootCause: data.rootCause,
        responseStatus: data.responseStatus,
        initialResponseTime: data.initialResponseTime,
        projectNumber: data.projectNumber,
        handoverPeriod: data.handoverPeriod,
        contractStaff: data.contractStaff,
        constructionStaff: data.constructionStaff,
        companyLossAmount: data.companyLossAmount,
        status: data.status,
        attachmentExternalIds: data.attachmentExternalIds,
        attachmentFileNames: data.attachmentFileNames,
        attachmentMimeTypes: data.attachmentMimeTypes,
        driveFolderId: data.driveFolderId,
        driveFileUrls: data.driveFileUrls,
        driveFileNames: data.driveFileNames,
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'claims', selectedReport.id, 'activities'), {
        reportId: selectedReport.id,
        reportAuthorId: selectedReport.authorId,
        authorId: user.uid,
        authorName: actorName,
        actionType: 'updated',
        note: '台帳の登録内容を編集しました。',
        createdAt: serverTimestamp(),
      });

      setSelectedTerm(data.fiscalTerm);
      setView('detail');
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, reportPath);
    }
  }

  async function handleProgressUpdate(payload: {
    rootCause: string;
    responseStatus: string;
    status: ClaimStatus;
    progressNote: string;
  }) {
    if (!user || !selectedReport) return;
    const reportPath = `claims/${selectedReport.id}`;
    const actorName = (
      user.displayName ||
      user.email?.split('@')[0] ||
      '担当者'
    )
      .trim()
      .slice(0, 100);

    try {
      await updateDoc(doc(db, 'claims', selectedReport.id), {
        rootCause: payload.rootCause,
        responseStatus: payload.responseStatus,
        status: payload.status,
        updatedAt: serverTimestamp(),
      });

      const statusNote =
        payload.status !== selectedReport.status
          ? `ステータスを「${STATUS_LABELS[selectedReport.status]}」→「${STATUS_LABELS[payload.status]}」へ変更`
          : '';
      const combinedNote = [
        payload.progressNote,
        statusNote,
        !payload.progressNote && !statusNote
          ? '原因追及・対応状況を更新しました。'
          : '',
      ]
        .filter(Boolean)
        .join(' / ');

      await addDoc(collection(db, 'claims', selectedReport.id, 'activities'), {
        reportId: selectedReport.id,
        reportAuthorId: selectedReport.authorId,
        authorId: user.uid,
        authorName: actorName,
        actionType: 'progress_updated',
        note: combinedNote.slice(0, 1500),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, reportPath);
    }
  }

  async function handleStatusChange(nextStatus: ClaimStatus) {
    if (!user || !selectedReport) return;
    const reportPath = `claims/${selectedReport.id}`;
    const actorName = (
      user.displayName ||
      user.email?.split('@')[0] ||
      '担当者'
    )
      .trim()
      .slice(0, 100);

    try {
      await updateDoc(doc(db, 'claims', selectedReport.id), {
        status: nextStatus,
        updatedAt: serverTimestamp(),
      });

      await addDoc(collection(db, 'claims', selectedReport.id, 'activities'), {
        reportId: selectedReport.id,
        reportAuthorId: selectedReport.authorId,
        authorId: user.uid,
        authorName: actorName,
        actionType: 'status_changed',
        note: `ステータスを「${STATUS_LABELS[selectedReport.status]}」から「${STATUS_LABELS[nextStatus]}」に変更しました。`,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, reportPath);
    }
  }

  async function handleAddComment(note: string) {
    if (!user || !selectedReport) return;
    const activityPath = `claims/${selectedReport.id}/activities`;
    const actorName = (
      user.displayName ||
      user.email?.split('@')[0] ||
      '担当者'
    )
      .trim()
      .slice(0, 100);

    try {
      await addDoc(collection(db, 'claims', selectedReport.id, 'activities'), {
        reportId: selectedReport.id,
        reportAuthorId: selectedReport.authorId,
        authorId: user.uid,
        authorName: actorName,
        actionType: 'comment',
        note,
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, activityPath);
    }
  }

  async function handleDeleteReport() {
    if (!user || !selectedReport) return;
    const reportPath = `claims/${selectedReport.id}`;
    try {
      await deleteDoc(doc(db, 'claims', selectedReport.id));
      setSelectedReportId(null);
      setView('list');
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, reportPath);
    }
  }

  // Loading auth state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">認証状態を確認しています...</div>
      </div>
    );
  }

  // Unauthenticated or unverified-email gate
  if (!user || !user.emailVerified) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col justify-between">
        <header className="bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between gap-8">
          <span className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
            ミス・クレーム管理台帳
          </span>
          {user ? (
            <button
              type="button"
              onClick={() => void signOut()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>ログアウト</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void signInWithGoogle()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <LogIn className="w-3.5 h-3.5" />
              <span>Googleでログイン</span>
            </button>
          )}
        </header>

        <main className="flex-1 flex items-center justify-center p-6">
          <div className="w-full max-w-lg bg-white border border-slate-200 rounded-xl p-8 space-y-6">
            <div>
              <p className="text-xs font-medium text-blue-700">
                社内品質保証・現場管理台帳（第{CURRENT_FISCAL_TERM}期）
              </p>
              <h1 className="mt-2 text-2xl font-semibold text-slate-900 tracking-tight text-balance">
                ミス・クレームの記録と対応進捗の一元管理
              </h1>
              <p className="mt-3 text-sm text-slate-600 leading-relaxed">
                期別の管理、発生・受付日時、顧客・現場情報、特定項目、工事概要、自社損失金額、初動対応時間、原因追及および画像・PDF資料を社内台帳として一元管理できます。
              </p>
            </div>

            <div className="border-t border-slate-200 pt-5 space-y-2.5 text-xs text-slate-600">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-slate-700 shrink-0" />
                <span>
                  Googleログインと同時にFirestore台帳とGoogleドライブ連携が有効になります
                </span>
              </div>
              <div className="flex items-center gap-2">
                <ClipboardList className="w-4 h-4 text-slate-700 shrink-0" />
                <span>
                  第{CURRENT_FISCAL_TERM}期および過去の期を切り替えて検索・閲覧・進捗更新が可能です
                </span>
              </div>
            </div>

            {user && !user.emailVerified && (
              <div
                role="alert"
                className="p-3 bg-amber-50 border border-amber-200 rounded-lg text-xs text-amber-900 leading-relaxed"
              >
                ログイン中のアカウント（{user.email || 'メール未設定'}）はメールアドレスの確認が完了していません。確認済みのGoogleアカウントでログインしてください。
              </div>
            )}

            {authError && (
              <div
                role="alert"
                className="p-3 bg-red-50 border border-red-200 rounded-lg text-xs text-red-800"
              >
                {authError}
              </div>
            )}

            {user ? (
              <button
                type="button"
                onClick={() => void signOut()}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>別のアカウントでログインする</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                className="w-full inline-flex items-center justify-center gap-3 px-4 py-2.5 text-sm font-medium text-slate-800 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 shadow-xs transition-colors cursor-pointer"
              >
                <svg
                  className="w-4 h-4 shrink-0"
                  viewBox="0 0 48 48"
                  aria-hidden="true"
                >
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>Sign in with Google（Googleで開始）</span>
              </button>
            )}
          </div>
        </main>

        <footer className="px-6 py-4 text-center text-xs text-slate-400">
          ミス・クレーム管理台帳
        </footer>
      </div>
    );
  }

  const termPrefix =
    selectedTerm === 'all' ? '全期' : `第${selectedTerm}期`;
  const breadcrumbLabel =
    view === 'list'
      ? `${termPrefix} · 台帳一覧`
      : view === 'create'
        ? `${termPrefix} · 新規登録`
        : view === 'edit'
          ? `編集 · ${selectedReport?.reportNumber || ''}`
          : `詳細 · ${selectedReport?.reportNumber || ''}`;

  const sidebarContent = (
    <div className="flex flex-col h-full bg-white border-r border-slate-200">
      <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
        <span className="text-base font-semibold tracking-tight text-slate-900 whitespace-nowrap">
          ミス・クレーム管理台帳
        </span>
        <button
          type="button"
          onClick={() => setMobileMenuOpen(false)}
          className="lg:hidden p-1 text-slate-500 hover:text-slate-900 cursor-pointer"
          aria-label="メニューを閉じる"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <nav className="flex-1 px-3 py-4 space-y-6 overflow-y-auto">
        <div className="space-y-1">
          <button
            type="button"
            onClick={() => {
              setView('list');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              view === 'list' || view === 'detail'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <ClipboardList className="w-4 h-4 shrink-0" />
            <span>台帳一覧</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSelectedReportId(null);
              setView('create');
              setMobileMenuOpen(false);
            }}
            className={`w-full flex items-center gap-2.5 px-3 py-2 text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              view === 'create'
                ? 'bg-slate-100 text-slate-900'
                : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
            }`}
          >
            <FilePlus2 className="w-4 h-4 shrink-0" />
            <span>新規登録</span>
          </button>
        </div>

        {/* 期別アーカイブ */}
        <div className="pt-4 border-t border-slate-200">
          <p className="px-3 mb-2 text-xs font-medium text-slate-400">
            期別アーカイブ
          </p>
          <div className="space-y-0.5">
            {availableTerms.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => {
                  setSelectedTerm(term);
                  setView('list');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                  selectedTerm === term && view === 'list'
                    ? 'bg-slate-100 text-slate-900 font-medium'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span className="tabular-nums">
                  第{term}期{term === CURRENT_FISCAL_TERM ? '（今期）' : ''}
                </span>
                <span className="font-mono tabular-nums text-slate-500">
                  {termCounts[term] || 0}
                </span>
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setSelectedTerm('all');
                setView('list');
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                selectedTerm === 'all' && view === 'list'
                  ? 'bg-slate-100 text-slate-900 font-medium'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>すべての期</span>
              <span className="font-mono tabular-nums text-slate-500">
                {reports.length}
              </span>
            </button>
          </div>
        </div>

        {/* ステータス別 */}
        <div className="pt-4 border-t border-slate-200">
          <p className="px-3 mb-2 text-xs font-medium text-slate-400">
            ステータス別（{termPrefix}）
          </p>
          <div className="space-y-0.5">
            <button
              type="button"
              onClick={() => {
                setStatusFilter('all');
                setView('list');
                setMobileMenuOpen(false);
              }}
              className={`w-full flex items-center justify-between px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                statusFilter === 'all' && view === 'list'
                  ? 'bg-slate-100 text-slate-900 font-medium'
                  : 'text-slate-600 hover:bg-slate-50'
              }`}
            >
              <span>すべて</span>
              <span className="font-mono tabular-nums text-slate-500">
                {statusCounts.all}
              </span>
            </button>
            {STATUS_KEYS.map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => {
                  setStatusFilter(key);
                  setView('list');
                  setMobileMenuOpen(false);
                }}
                className={`w-full flex items-center justify-between px-3 py-1.5 text-xs rounded-md transition-colors cursor-pointer ${
                  statusFilter === key && view === 'list'
                    ? 'bg-slate-100 text-slate-900 font-medium'
                    : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <span>{STATUS_LABELS[key]}</span>
                <span className="font-mono tabular-nums text-slate-500">
                  {statusCounts[key]}
                </span>
              </button>
            ))}
          </div>
        </div>
      </nav>

      <div className="p-4 border-t border-slate-200 space-y-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-900 truncate">
            {user.displayName || '担当者'}
            <span className="text-slate-400 font-normal">
              {' '}
              · {isAdmin ? '管理者' : '一般'}
            </span>
          </p>
          <p className="text-[11px] text-slate-500 truncate mt-0.5">
            {user.email}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void signOut()}
          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" />
          <span>ログアウト</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="print:hidden hidden lg:block w-64 shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="print:hidden fixed inset-0 z-40 lg:hidden flex">
          <div
            onClick={() => setMobileMenuOpen(false)}
            className="fixed inset-0 bg-slate-950/40"
          />
          <aside className="relative z-50 w-64 max-w-[80vw] h-full">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb / 1 Primary CTA */}
        <header className="print:hidden bg-white border-b border-slate-200 px-6 py-3.5 flex items-center justify-between gap-8 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 border border-slate-200 rounded-lg cursor-pointer"
              aria-label="メニューを開く"
            >
              <Menu className="w-4 h-4" />
            </button>
            <span className="text-sm font-medium text-slate-900 truncate">
              ミス・クレーム管理台帳 <span className="text-slate-400 mx-1">/</span>{' '}
              <span className="text-slate-600 font-normal">
                {breadcrumbLabel}
              </span>
            </span>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => {
                setSelectedReportId(null);
                setView('create');
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>新規登録</span>
            </button>
          </div>
        </header>

        <main className="flex-1 p-6 lg:p-8 print:p-0">
          {view === 'list' && (
            <ClaimListView
              reports={reports}
              loading={loadingReports}
              selectedTerm={selectedTerm}
              availableTerms={availableTerms}
              onTermChange={setSelectedTerm}
              searchQuery={searchQuery}
              onSearchChange={setSearchQuery}
              statusFilter={statusFilter}
              onStatusFilterChange={setStatusFilter}
              recordTypeFilter={recordTypeFilter}
              onRecordTypeFilterChange={setRecordTypeFilter}
              specificItemFilter={specificItemFilter}
              onSpecificItemFilterChange={setSpecificItemFilter}
              onSelectReport={(reportId) => {
                setSelectedReportId(reportId);
                setView('detail');
              }}
              onCreateNew={() => {
                setSelectedReportId(null);
                setView('create');
              }}
            />
          )}

          {view === 'create' && (
            <ClaimFormView
              defaultFiscalTerm={
                selectedTerm === 'all' ? CURRENT_FISCAL_TERM : selectedTerm
              }
              defaultReceiverName={
                user.displayName?.trim() ||
                user.email?.split('@')[0]?.trim() ||
                ''
              }
              defaultDriveFolderId={
                reports.find((r) => Boolean(r.driveFolderId))?.driveFolderId ||
                ''
              }
              driveAccessToken={driveAccessToken}
              driveAuthError={authError}
              userEmail={user.email || ''}
              onRefreshDriveToken={refreshDriveAccessToken}
              onClearDriveToken={clearDriveAccessToken}
              onSubmit={handleCreateReport}
              onCancel={() => setView('list')}
            />
          )}

          {view === 'edit' && selectedReport && (
            <ClaimFormView
              initialReport={selectedReport}
              driveAccessToken={driveAccessToken}
              driveAuthError={authError}
              userEmail={user.email || ''}
              onRefreshDriveToken={refreshDriveAccessToken}
              onClearDriveToken={clearDriveAccessToken}
              onSubmit={handleUpdateReport}
              onCancel={() => setView('detail')}
            />
          )}

          {view === 'detail' && selectedReport && (
            <ClaimDetailView
              report={selectedReport}
              activities={activities}
              isAdmin={isAdmin}
              currentUid={user.uid}
              driveAccessToken={driveAccessToken}
              onRefreshDriveToken={refreshDriveAccessToken}
              onClearDriveToken={clearDriveAccessToken}
              onBack={() => setView('list')}
              onEdit={() => setView('edit')}
              onStatusChange={handleStatusChange}
              onProgressUpdate={handleProgressUpdate}
              onAddComment={handleAddComment}
              onDelete={handleDeleteReport}
            />
          )}

          {(view === 'detail' || view === 'edit') && !selectedReport && (
            <div className="bg-white border border-slate-200 rounded-xl p-8 text-center max-w-md mx-auto">
              <p className="text-sm text-slate-600">
                指定された台帳レコードが見つかりませんでした。
              </p>
              <button
                type="button"
                onClick={() => setView('list')}
                className="mt-4 px-4 py-2 text-xs font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
              >
                一覧へ戻る
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
