'use client';

import React, { useMemo } from 'react';
import {
  ExternalLink,
  FileText,
  Paperclip,
  Plus,
  Search,
} from 'lucide-react';
import {
  ClaimReport,
  ClaimStatus,
  CURRENT_FISCAL_TERM,
  formatCurrencyJPY,
  formatDateTimeDisplay,
  formatSpecificItemsSummary,
  isValidDriveViewUrl,
  RECEPTION_CHANNEL_LABELS,
  RECORD_TYPE_LABELS,
  RecordType,
  SPECIFIC_ITEM_LIST,
  SpecificItemKey,
  STATUS_LABELS,
} from '@/lib/claim-schema';

interface ClaimListViewProps {
  reports: ClaimReport[];
  loading: boolean;
  selectedTerm: number | 'all';
  availableTerms: number[];
  onTermChange: (term: number | 'all') => void;
  searchQuery: string;
  onSearchChange: (value: string) => void;
  statusFilter: ClaimStatus | 'all';
  onStatusFilterChange: (status: ClaimStatus | 'all') => void;
  recordTypeFilter: RecordType | 'all';
  onRecordTypeFilterChange: (type: RecordType | 'all') => void;
  specificItemFilter: SpecificItemKey | 'all';
  onSpecificItemFilterChange: (item: SpecificItemKey | 'all') => void;
  onSelectReport: (reportId: string) => void;
  onCreateNew: () => void;
}

const STATUS_TABS: Array<{ key: ClaimStatus | 'all'; label: string }> = [
  { key: 'all', label: 'すべて' },
  { key: 'draft', label: '下書き' },
  { key: 'submitted', label: '受付済' },
  { key: 'investigating', label: '調査・対応中' },
  { key: 'resolved', label: '完了' },
  { key: 'closed', label: 'クローズ' },
];

const RECORD_TYPE_TABS: Array<{ key: RecordType | 'all'; label: string }> = [
  { key: 'all', label: '全区分' },
  { key: 'mistake', label: 'ミス' },
  { key: 'claim', label: 'クレーム' },
];

function getRecordTypeTextClass(recordType: RecordType): string {
  return recordType === 'claim'
    ? 'text-red-700 font-semibold'
    : 'text-amber-700 font-semibold';
}

function getStatusTextClass(status: ClaimStatus): string {
  switch (status) {
    case 'draft':
      return 'text-slate-500';
    case 'submitted':
      return 'text-blue-700 font-medium';
    case 'investigating':
      return 'text-amber-700 font-medium';
    case 'resolved':
      return 'text-emerald-700 font-medium';
    case 'closed':
      return 'text-slate-600';
  }
}

export function ClaimListView({
  reports,
  loading,
  selectedTerm,
  availableTerms,
  onTermChange,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  recordTypeFilter,
  onRecordTypeFilterChange,
  specificItemFilter,
  onSpecificItemFilterChange,
  onSelectReport,
  onCreateNew,
}: ClaimListViewProps) {
  const termReports = useMemo(() => {
    if (selectedTerm === 'all') return reports;
    return reports.filter((r) => r.fiscalTerm === selectedTerm);
  }, [reports, selectedTerm]);

  const stats = useMemo(() => {
    const total = termReports.length;
    const mistakeCount = termReports.filter(
      (r) => r.recordType === 'mistake',
    ).length;
    const claimCount = termReports.filter(
      (r) => r.recordType === 'claim',
    ).length;
    const active = termReports.filter(
      (r) => r.status === 'submitted' || r.status === 'investigating',
    ).length;
    const totalLoss = termReports.reduce(
      (sum, r) => sum + (Number.isFinite(r.companyLossAmount) ? r.companyLossAmount : 0),
      0,
    );
    return { total, mistakeCount, claimCount, active, totalLoss };
  }, [termReports]);

  const filteredReports = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return termReports.filter((report) => {
      if (statusFilter !== 'all' && report.status !== statusFilter) {
        return false;
      }
      if (recordTypeFilter !== 'all' && report.recordType !== recordTypeFilter) {
        return false;
      }
      if (
        specificItemFilter !== 'all' &&
        !report.specificItems.includes(specificItemFilter)
      ) {
        return false;
      }
      if (!query) return true;
      const searchable = [
        report.reportNumber,
        `第${report.fiscalTerm}期`,
        report.title,
        report.customerName,
        report.siteName,
        report.claimantName,
        report.receiverName,
        report.projectNumber,
        report.contractStaff,
        report.constructionStaff,
        report.description,
        report.rootCause,
        report.responseStatus,
        ...report.driveFileNames,
        formatSpecificItemsSummary(report.specificItems, report.specificItemOther),
      ]
        .join(' ')
        .toLowerCase();
      return searchable.includes(query);
    });
  }, [
    termReports,
    searchQuery,
    statusFilter,
    recordTypeFilter,
    specificItemFilter,
  ]);

  const termLabel =
    selectedTerm === 'all'
      ? '全期アーカイブ'
      : selectedTerm === CURRENT_FISCAL_TERM
        ? `第${selectedTerm}期（今期）`
        : `第${selectedTerm}期`;

  return (
    <div className="space-y-6">
      {/* Term Header & Quick Switcher */}
      <section className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold text-slate-900 tracking-tight">
            {termLabel} 台帳一覧
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            現在は第{CURRENT_FISCAL_TERM}期です。過去の期を選択して履歴を閲覧できます。
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <label
            htmlFor="ledger-term-select"
            className="text-xs font-medium text-slate-600 whitespace-nowrap"
          >
            表示する期:
          </label>
          <select
            id="ledger-term-select"
            value={selectedTerm === 'all' ? 'all' : String(selectedTerm)}
            onChange={(e) => {
              const val = e.target.value;
              onTermChange(val === 'all' ? 'all' : Number(val));
            }}
            className="px-3 py-1.5 text-sm font-medium bg-white border border-slate-200 rounded-lg text-slate-900 focus:border-blue-600 focus:outline-none tabular-nums"
          >
            {availableTerms.map((term) => (
              <option key={term} value={String(term)}>
                第{term}期{term === CURRENT_FISCAL_TERM ? '（現在）' : ''}
              </option>
            ))}
            <option value="all">すべての期</option>
          </select>
        </div>
      </section>

      {/* 4-column Summary Metrics Strip */}
      <section
        aria-label="台帳統計サマリー"
        className="grid grid-cols-2 lg:grid-cols-4 border border-slate-200 rounded-xl bg-white divide-y lg:divide-y-0 lg:divide-x divide-slate-200"
      >
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">登録件数</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {loading ? '—' : `${stats.total}件`}
          </p>
          <p className="mt-1 text-xs text-slate-500">{termLabel}</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">ミス / クレーム内訳</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 tabular-nums">
            {loading ? '—' : `${stats.mistakeCount} / ${stats.claimCount}`}
          </p>
          <p className="mt-1 text-xs text-slate-500">ミス件数 / クレーム件数</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">未完了（対応中）</p>
          <p className="mt-2 text-2xl font-semibold text-blue-700 tabular-nums">
            {loading ? '—' : `${stats.active}件`}
          </p>
          <p className="mt-1 text-xs text-slate-500">受付済・調査・対応中</p>
        </div>
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">自社損失金額合計</p>
          <p className="mt-2 text-2xl font-semibold text-slate-900 font-mono tabular-nums">
            {loading ? '—' : formatCurrencyJPY(stats.totalLoss)}
          </p>
          <p className="mt-1 text-xs text-slate-500">対象期の累計損失額</p>
        </div>
      </section>

      {/* Filter & Search Toolbar */}
      <section className="space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <div
              role="tablist"
              aria-label="ステータス絞り込み"
              className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
            >
              {STATUS_TABS.map((tab) => {
                const isActive = statusFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onStatusFilterChange(tab.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tablist"
              aria-label="区分絞り込み"
              className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg border border-slate-200"
            >
              {RECORD_TYPE_TABS.map((tab) => {
                const isActive = recordTypeFilter === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => onRecordTypeFilterChange(tab.key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <select
              aria-label="特定項目で絞り込み"
              value={specificItemFilter}
              onChange={(e) =>
                onSpecificItemFilterChange(
                  e.target.value as SpecificItemKey | 'all',
                )
              }
              className="px-3 py-2 text-xs font-medium bg-white border border-slate-200 rounded-lg text-slate-700 focus:border-blue-600 focus:outline-none"
            >
              <option value="all">特定項目: すべて</option>
              {SPECIFIC_ITEM_LIST.map((item) => (
                <option key={item.key} value={item.key}>
                  {item.label}
                </option>
              ))}
            </select>

            <div className="relative w-full sm:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="管理番号・顧客・現場・工事番号・内容で検索"
                aria-label="台帳を検索"
                className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Data Grid */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <div className="divide-y divide-slate-200">
            <div className="px-5 py-3 bg-slate-50 text-xs font-medium text-slate-500">
              台帳データを読み込み中...
            </div>
            {[0, 1, 2, 3].map((idx) => (
              <div
                key={idx}
                className="px-5 py-4 flex items-center justify-between gap-4"
              >
                <div className="h-4 w-28 bg-slate-100 rounded" />
                <div className="h-4 w-56 bg-slate-100 rounded" />
                <div className="h-4 w-32 bg-slate-100 rounded" />
                <div className="h-4 w-20 bg-slate-100 rounded" />
              </div>
            ))}
          </div>
        ) : filteredReports.length === 0 ? (
          <div className="px-6 py-16 text-center max-w-md mx-auto">
            <FileText className="w-8 h-8 text-slate-300 mx-auto mb-3" />
            <h2 className="text-base font-semibold text-slate-900">
              {termReports.length === 0
                ? `${termLabel}の登録データはありません`
                : '条件に一致する記録がありません'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-500 leading-relaxed">
              {termReports.length === 0
                ? '新規登録から現場名・特定項目・工事番号・自社損失金額・添付資料などを入力して台帳へ記録できます。'
                : '検索キーワードや期・ステータス・特定項目の絞り込み条件を変更してください。'}
            </p>
            {termReports.length === 0 && (
              <button
                type="button"
                onClick={onCreateNew}
                className="mt-5 inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>新規レコードを登録</span>
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                  <th className="py-3 px-4 whitespace-nowrap">管理番号 / 期</th>
                  <th className="py-3 px-4">区分 / 件名 / 現場名</th>
                  <th className="py-3 px-4">顧客名 / 申出者 / 特定項目</th>
                  <th className="py-3 px-4 whitespace-nowrap">受付情報 / 初動</th>
                  <th className="py-3 px-4 whitespace-nowrap">工事番号 / 損失額</th>
                  <th className="py-3 px-4 whitespace-nowrap">ステータス</th>
                  <th className="py-3 px-4 text-right whitespace-nowrap">
                    発生日時 / 資料
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {filteredReports.map((report) => {
                  const specificSummary = formatSpecificItemsSummary(
                    report.specificItems,
                    report.specificItemOther,
                  );
                  return (
                    <tr
                      key={report.id}
                      onClick={() => onSelectReport(report.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onSelectReport(report.id);
                        }
                      }}
                      tabIndex={0}
                      className="hover:bg-slate-50 transition-colors cursor-pointer focus-visible:bg-slate-50"
                    >
                      <td className="py-3 px-4 whitespace-nowrap align-top">
                        <p className="font-mono text-xs text-slate-700 tabular-nums">
                          {report.reportNumber}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          第{report.fiscalTerm}期
                        </p>
                      </td>
                      <td className="py-3 px-4 max-w-xs align-top">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-xs shrink-0 ${getRecordTypeTextClass(
                              report.recordType,
                            )}`}
                          >
                            {RECORD_TYPE_LABELS[report.recordType]}
                          </span>
                          <span className="text-slate-300" aria-hidden="true">
                            ·
                          </span>
                          <p className="font-medium text-slate-900 truncate">
                            {report.title}
                          </p>
                        </div>
                        <p className="text-xs text-slate-500 truncate mt-0.5">
                          現場: {report.siteName || '—'}
                        </p>
                      </td>
                      <td className="py-3 px-4 max-w-xs align-top">
                        <p className="text-slate-800 truncate">
                          {report.customerName}
                          {report.claimantName && (
                            <span className="text-xs text-slate-500">
                              {' '}
                              （申出: {report.claimantName}）
                            </span>
                          )}
                        </p>
                        <p
                          className="text-xs text-slate-500 truncate mt-0.5"
                          title={specificSummary}
                        >
                          {specificSummary}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap align-top">
                        <p className="text-xs text-slate-700">
                          {RECEPTION_CHANNEL_LABELS[report.receptionChannel]}
                          <span aria-hidden="true"> · </span>
                          {report.receiverName || '—'}
                        </p>
                        <p className="text-xs text-slate-500 tabular-nums mt-0.5">
                          初動: {report.initialResponseTime || '—'}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap align-top">
                        <p className="text-xs font-mono text-slate-700 tabular-nums">
                          {report.projectNumber || '工事番号未設定'}
                        </p>
                        <p className="text-xs font-mono text-slate-900 tabular-nums mt-0.5">
                          {formatCurrencyJPY(report.companyLossAmount)}
                        </p>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap align-top">
                        <span
                          className={`text-xs ${getStatusTextClass(report.status)}`}
                        >
                          {STATUS_LABELS[report.status]}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap align-top">
                        <p className="font-mono text-xs text-slate-700 tabular-nums">
                          {formatDateTimeDisplay(report.occurredAt)}
                        </p>
                        <div className="mt-0.5 flex flex-col items-end gap-1">
                          <span className="inline-flex items-center gap-1 text-xs font-mono text-slate-500 tabular-nums">
                            <Paperclip className="w-3 h-3 text-slate-400" />
                            {report.attachmentExternalIds.length +
                              report.driveFileUrls.length}
                            件
                          </span>
                          {report.driveFileUrls
                            .slice(0, 2)
                            .map((driveUrl, idx) =>
                              isValidDriveViewUrl(driveUrl) ? (
                                <a
                                  key={`${driveUrl}-${idx}`}
                                  href={driveUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  onClick={(e) => e.stopPropagation()}
                                  title={
                                    report.driveFileNames[idx] ||
                                    'Googleドライブで開く'
                                  }
                                  className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:text-blue-900 hover:underline max-w-[160px]"
                                >
                                  <ExternalLink className="w-3 h-3 shrink-0" />
                                  <span className="truncate">
                                    {report.driveFileNames[idx] || 'Driveを開く'}
                                  </span>
                                </a>
                              ) : null,
                            )}
                          {report.driveFileUrls.length > 2 && (
                            <span className="text-[11px] text-slate-400 tabular-nums">
                              他 {report.driveFileUrls.length - 2}件のDrive資料
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
