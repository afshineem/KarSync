import React, { useState } from 'react';
import { db } from '../db/db';
import { useLanguage } from '../i18n/LanguageContext';
import { useProject } from '../context/ProjectContext';
import { pushPaymentsLive, recordPendingPaymentDeletion, rollbackPaymentSettlement } from '../services/realtimeSync';
import { formatAmount, roundCurrency, getCurrencySymbol } from '../utils/formatters';
import { 
  Receipt, 
  X, 
  User, 
  Calendar, 
  Trash2, 
  Printer, 
  Coins, 
  Banknote, 
  CheckCircle2, 
  FileText,
  Clock,
  Lock
} from 'lucide-react';
import {
  PrintPreviewModal,
  PrintDocument,
  PrintHeader,
  PrintMetaGrid,
  PrintSummaryStrip,
  PrintTable,
  PrintSignatures,
  PrintFooter
} from './print';

const COPY = {
  fa: {
    cannotDeleteApproved: 'اسناد مالی تایید نهایی شده به دلیل الزامات قانونی و مالیاتی غیرقابل حذف هستند. در صورت نیاز به تعدیل، از تب حسابداری اصلاحیه صادر نمایید.',
    printTitle: 'چاپ رسید پرداخت',
    defaultRole: 'پرسنل',
    allTime: 'کل دوره‌ها',
    manager: 'مدیر',
    approvedDocTooltip: (by) => `سند رسمی تایید نهایی شده (توسط: ${by}) - غیرقابل حذف`
  },
  ku: {
    cannotDeleteApproved: 'بەڵگەنامە دارایییە پەسەندکراوەکان بەهۆی یاساکانی باجەوە ناسڕدرێنەوە. لە ئەگەری پێویستی بە گۆڕانکاری، لە بەشی ژمێریاری چاکسازی دەربکەن.',
    printTitle: 'چاپکردنی وەسڵی پارەدان',
    defaultRole: 'کرێکار',
    allTime: 'تەواوی کاتەکان',
    manager: 'بەڕێوەبەر',
    approvedDocTooltip: (by) => `بەڵگەنامەی فەرمی پەسەندکراو (لەلایەن: ${by}) - ناسڕدرێتەوە`
  },
  en: {
    cannotDeleteApproved: 'Finalized financial documents cannot be deleted under tax regulations. If adjustments are needed, issue an amendment from the Accounting tab.',
    printTitle: 'Print Payment Receipt',
    defaultRole: 'Worker',
    allTime: 'All Time',
    manager: 'Manager',
    approvedDocTooltip: (by) => `Official finalized document (by: ${by}) - Locked`
  }
};

export function PaymentHistoryModal({ 
  isOpen, 
  onClose, 
  worker, 
  payments = [],
  month = null
}) {
  const { t, language } = useLanguage();
  const c = COPY[language] || COPY.fa;
  const { currentProject } = useProject();
  const currency = currentProject?.currency || 'IQD';
  const [filterMonthOnly, setFilterMonthOnly] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);

  if (!isOpen || !worker) return null;

  // Filter payments
  const displayedPayments = filterMonthOnly && month
    ? payments.filter((p) => p.workerId === worker.id && p.month === month)
    : payments.filter((p) => p.workerId === worker.id);

  // Sort descending by date
  displayedPayments.sort((a, b) => (b.date || '').localeCompare(a.date || ''));

  // Calculate totals
  const totalAdvances = roundCurrency(displayedPayments
    .filter((p) => p.type === 'advance')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0), currency);

  const totalSettlements = roundCurrency(displayedPayments
    .filter((p) => p.type === 'settlement')
    .reduce((sum, p) => sum + (Number(p.amount) || 0), 0), currency);

  const totalAllPaid = roundCurrency(totalAdvances + totalSettlements, currency);

  const handleDelete = async (paymentId) => {
    const target = displayedPayments.find((p) => p.id === paymentId);
    if (target && (target.status === 'approved' || target.approval_status === 'approved')) {
      alert(c.cannotDeleteApproved);
      return;
    }
    if (window.confirm(t('paymentDeleteConfirm'))) {
      recordPendingPaymentDeletion(paymentId);
      await rollbackPaymentSettlement(paymentId).catch(console.warn);
      await db.payments.delete(paymentId);
      pushPaymentsLive().catch(() => {});
    }
  };

  const handlePrint = () => {
    setIsPrintOpen(true);
  };

  return (
    <div 
      className="fixed inset-0 bg-slate-950/75 z-50 flex print: print:static print:bg-white animate-in fade-in duration-150 flex items-center justify-center p-0 sm:p-4 print:p-0"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div 
        className="bg-white dark:bg-slate-900 rounded-none sm:rounded-3xl border border-slate-200 dark:border-slate-800 max-w-2xl w-full p-5 sm:p-6 shadow-2xl animate-in zoom-in-95 duration-200 text-slate-900 dark:text-white print:border-none print:shadow-none print:p-4 print:text-black h-[100dvh] sm:h-auto sm:max-h-[85vh] flex-col overflow-y-auto"
        onClick={(e) => e.stopPropagation()}
      >
        
        {/* Modal Header */}
        <div className="flex items-center justify-between pb-3.5 border-b border-slate-100 dark:border-slate-800 print:pb-2">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center flex-shrink-0 print:hidden">
              <Receipt className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base sm:text-lg font-bold">
                {t('paymentHistory')}
              </h3>
              <p className="text-xs text-slate-400 print:text-slate-600">
                {worker.name} • {worker.role || c.defaultRole}
              </p>
            </div>
          </div>
          
          <div className="flex items-center gap-2 no-print">
            <button
              type="button"
              onClick={handlePrint}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold transition-all shadow-xs cursor-pointer"
              title={c.printTitle}
            >
              <Printer className="w-3.5 h-3.5" />
              <span>{t('printSettlementReceipt')}</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Official Header (Shown when printing) */}
        <div className="hidden print:block text-center py-4 border-b border-slate-300 mb-4">
          <h1 className="text-xl font-black">{t('appName')}</h1>
          <h2 className="text-sm font-bold text-slate-700 mt-1">{t('receiptTitle')}</h2>
          <div className="flex justify-between items-center text-xs text-slate-600 mt-3 px-4 font-mono">
            <span>{t('workerName')}: <strong>{worker.name}</strong> ({worker.role || c.defaultRole})</span>
            <span>{t('monthSelector')}: <strong>{month || c.allTime}</strong></span>
            <span>{t('reportGeneratedAt')}: <strong>{new Date().toISOString().split('T')[0]}</strong></span>
          </div>
        </div>

        {/* Filter Toggle on Screen */}
        {month && (
          <div className="flex items-center justify-between mt-3 text-xs no-print">
            <span className="text-slate-400">
              {displayedPayments.length} {t('paymentRecordsCount')}
            </span>
            <button
              type="button"
              onClick={() => setFilterMonthOnly(!filterMonthOnly)}
              className="text-sky-600 dark:text-sky-400 hover:underline font-bold"
            >
              {filterMonthOnly ? `${t('showingAllHistory')} (${payments.filter(p => p.workerId === worker.id).length})` : `${t('showingOnlyMonth')} (${month})`}
            </button>
          </div>
        )}

        {/* Summary Metric Chips */}
        <div className="grid grid-cols-3 gap-2.5 my-3.5">
          <div className="p-3 rounded-2xl bg-amber-50/70 dark:bg-amber-950/40 border border-amber-200/80 dark:border-amber-900/60 print:border print:border-slate-300">
            <span className="text-[11px] font-bold text-amber-800 dark:text-amber-300 block">
              {t('totalPaidAdvances')}
            </span>
            <span className="text-sm sm:text-base font-black text-amber-700 dark:text-amber-300 font-mono mt-1 block">
              {formatAmount(totalAdvances, currency)} <span className="text-[10px] font-normal">{getCurrencySymbol(currency, language)}</span>
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-emerald-50/70 dark:bg-emerald-950/40 border border-emerald-200/80 dark:border-emerald-900/60 print:border print:border-slate-300">
            <span className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300 block">
              {t('workerFinalSettlementTotal')}
            </span>
            <span className="text-sm sm:text-base font-black text-emerald-700 dark:text-emerald-300 font-mono mt-1 block">
              {formatAmount(totalSettlements, currency)} <span className="text-[10px] font-normal">{getCurrencySymbol(currency, language)}</span>
            </span>
          </div>

          <div className="p-3 rounded-2xl bg-sky-50/70 dark:bg-sky-950/40 border border-sky-200/80 dark:border-sky-900/60 print:border print:border-slate-300">
            <span className="text-[11px] font-bold text-sky-800 dark:text-sky-300 block">
              {t('totalPaidAll')}
            </span>
            <span className="text-sm sm:text-base font-black text-sky-700 dark:text-sky-300 font-mono mt-1 block">
              {formatAmount(totalAllPaid, currency)} <span className="text-[10px] font-normal">{getCurrencySymbol(currency, language)}</span>
            </span>
          </div>
        </div>

        {/* Ledger Table */}
        <div className="overflow-x-auto border border-slate-200 dark:border-slate-800 rounded-2xl max-h-[50vh] overflow-y-auto print:max-h-none print:border-slate-300">
          {displayedPayments.length === 0 ? (
            <div className="py-10 text-center text-slate-400 text-xs">
              {t('noPaymentsRecorded')}
            </div>
          ) : (
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-bold border-b border-slate-200 dark:border-slate-700 sticky top-0">
                <tr>
                  <th className="px-3 py-2.5 text-start">{t('dateTimeColumn')}</th>
                  <th className="px-3 py-2.5 text-center">{t('typeColumn')}</th>
                  <th className="px-3 py-2.5 text-end">{t('paymentAmount')}</th>
                  <th className="px-3 py-2.5 text-start">{t('referenceNumber')}</th>
                  <th className="px-3 py-2.5 text-start">{t('notesColumn')}</th>
                  <th className="px-3 py-2.5 text-center no-print">{t('actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-slate-300">
                {displayedPayments.map((p) => {
                  const paymentTime = p.time || (p.createdAt ? new Date(p.createdAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors">
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white font-mono whitespace-nowrap">
                        <div className="flex-col sm:flex-row sm:items-center gap-1 sm:gap-2">
                          <span>{p.date}</span>
                          {paymentTime && (
                            <span className="text-[10px] text-slate-400 dark:text-slate-500 font-normal">
                              {paymentTime}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-center whitespace-nowrap">
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          p.type === 'settlement'
                            ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300'
                            : 'bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300'
                        }`}>
                          {p.type === 'settlement' ? t('settlementType') : t('advanceType')}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-end font-extrabold text-slate-900 dark:text-white font-mono whitespace-nowrap">
                        {formatAmount(p.amount, currency)}
                      </td>
                      <td className="px-3 py-2.5 text-slate-500 dark:text-slate-400 font-mono">
                        {p.referenceNumber || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-300 max-w-xs truncate">
                        {p.notes || '-'}
                      </td>
                      <td className="px-3 py-2.5 text-center no-print whitespace-nowrap">
                        {p.status === 'approved' || p.approval_status === 'approved' ? (
                          <span 
                            className="inline-flex items-center gap-1 p-1 text-emerald-600 dark:text-emerald-400"
                            title={c.approvedDocTooltip(p.approvedBy || c.manager)}
                          >
                            <Lock className="w-3.5 h-3.5" />
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleDelete(p.id)}
                            className="p-1 hover:bg-rose-50 dark:hover:bg-rose-950/50 text-slate-400 hover:text-rose-600 rounded-lg transition-colors"
                            title={t('delete')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>

        {/* Unified KarSync Print Preview Modal */}
        <PrintPreviewModal
          isOpen={isPrintOpen}
          onClose={() => setIsPrintOpen(false)}
          title={t('paymentHistory')}
          renderDocument={(effectivePrefs) => {
            const currencyUnit = getCurrencySymbol(currency, language);
            const nowStr = new Date().toISOString().slice(0, 16).replace('T', ' ');
            const dateStr = nowStr.slice(0, 10).replace(/-/g, '/');
            const pLabel = (type) => {
              if (type === 'advance') return language === 'fa' ? 'مساعده' : language === 'ku' ? 'پێشینە' : 'Advance';
              return language === 'fa' ? 'تسویه حساب' : language === 'ku' ? 'پاکتاو' : 'Settlement';
            };
            return (
              <PrintDocument
                language={language}
                paperSize={effectivePrefs.paperSize}
                orientation={effectivePrefs.orientation}
                colorMode={effectivePrefs.colorMode}
              >
                <div>
                  <PrintHeader
                    language={language}
                    companyName="KarSync"
                    projectName={currentProject?.name || ''}
                    title={t('paymentHistory')}
                    subtitle={`${worker.name} • ${worker.role || c.defaultRole}`}
                    dateText={dateStr}
                    showLogo={effectivePrefs.showLogo}
                    showQr={effectivePrefs.showQr}
                    qrValue={`KARSYNC-PAY-${worker.id}-${dateStr}`}
                    colorMode={effectivePrefs.colorMode}
                    paperSize={effectivePrefs.paperSize}
                  />
                  <PrintMetaGrid
                    columns={3}
                    items={[
                      { key: 'name', label: language === 'fa' ? 'نام پرسنل' : language === 'ku' ? 'ناوی کارمەند' : 'Worker', value: worker.name },
                      { key: 'role', label: language === 'fa' ? 'سمت' : language === 'ku' ? 'پۆست' : 'Role', value: worker.role || c.defaultRole },
                      { key: 'period', label: language === 'fa' ? 'دوره گزارش' : language === 'ku' ? 'ماوەی ڕاپۆرت' : 'Period', value: filterMonthOnly && month ? month : c.allTime, mono: Boolean(filterMonthOnly && month) }
                    ]}
                  />
                  <PrintSummaryStrip
                    colorMode={effectivePrefs.colorMode}
                    items={[
                      { key: 'adv', label: language === 'fa' ? 'جمع مساعده‌ها' : language === 'ku' ? 'کۆی پێشینە' : 'Total Advances', value: formatAmount(totalAdvances, currency), unit: currencyUnit, tone: 'outflow' },
                      { key: 'set', label: language === 'fa' ? 'جمع تسویه‌ها' : language === 'ku' ? 'کۆی پاکتاو' : 'Total Settlements', value: formatAmount(totalSettlements, currency), unit: currencyUnit, tone: 'accent' },
                      { key: 'all', label: language === 'fa' ? 'کل پرداختی' : language === 'ku' ? 'کۆی گشتی پارەدان' : 'Total Paid', value: formatAmount(totalAllPaid, currency), unit: currencyUnit }
                    ]}
                  />
                  <PrintTable
                    colorMode={effectivePrefs.colorMode}
                    compact={effectivePrefs.paperSize === 'A5'}
                    columns={[
                      { key: 'date', label: language === 'fa' ? 'تاریخ' : language === 'ku' ? 'بەروار' : 'Date', width: '95px', mono: true },
                      { key: 'type', label: language === 'fa' ? 'نوع' : language === 'ku' ? 'جۆر' : 'Type', width: '95px' },
                      { key: 'amount', label: language === 'fa' ? 'مبلغ' : language === 'ku' ? 'بڕی پارە' : 'Amount', width: '120px', align: 'end', mono: true, tone: 'outflow' },
                      { key: 'ref', label: language === 'fa' ? 'شماره مرجع' : language === 'ku' ? 'ژمارەی سەرچاوە' : 'Ref No.', width: '95px', mono: true },
                      { key: 'notes', label: language === 'fa' ? 'توضیحات' : language === 'ku' ? 'تێبینی' : 'Notes' }
                    ]}
                    rows={displayedPayments.map((p, idx) => ({
                      id: p.id || idx,
                      date: p.date || '—',
                      type: pLabel(p.type),
                      amount: formatAmount(p.amount, currency),
                      ref: p.referenceNumber || '—',
                      notes: p.notes || '—'
                    }))}
                  />
                </div>
                <div>
                  <PrintSignatures
                    language={language}
                    roles={[t('receiptWorkerSign'), t('receiptManagerSign')]}
                    showSignatures={effectivePrefs.showSignatures}
                  />
                  <PrintFooter
                    language={language}
                    printedAtText={nowStr}
                    showFooter={effectivePrefs.showFooter}
                  />
                </div>
              </PrintDocument>
            );
          }}
        />

      </div>
    </div>
  );
}
