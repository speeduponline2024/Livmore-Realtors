import * as XLSX from 'xlsx';

export interface LeadExportRow {
  srNo: number;
  date: string;
  leadName: string;
  phoneNumber: string;
  stageName: string;
  requirement: string;
  isCollected: 'Yes' | 'No';
  chatSummary: string;
  callStatus: string;
  callDetails: string;
}

export interface ExportAnalytics {
  totalLeads: number;
  collectedCount: number;
  uncollectedCount: number;
  stageDistribution: Record<string, number>;
  callDistribution: Record<string, number>;
  exportedAt: string;
}

/**
 * Generates and triggers download of an interactive, multi-sheet Excel (.xlsx) file.
 */
export function downloadExcelWorkbook(
  rows: LeadExportRow[],
  analytics: ExportAnalytics,
  filename: string = `Livmore_Leads_Export_${new Date().toISOString().split('T')[0]}.xlsx`
): void {
  const wb = XLSX.utils.book_new();

  // ───────────────────────────────────────────────────────────────────────────
  // SHEET 1: LEADS DIRECTORY (Interactive with autofilter & formatted columns)
  // ───────────────────────────────────────────────────────────────────────────
  const sheetData = rows.map(r => ({
    'Sr. No': r.srNo,
    'Date Added': r.date,
    'Lead Name': r.leadName,
    'Phone Number': r.phoneNumber,
    'Lead Stage': r.stageName,
    'Property Requirement': r.requirement,
    'Requirement Collected?': r.isCollected,
    'WhatsApp Chat Summary': r.chatSummary,
    'AI Call Status': r.callStatus,
    'Call Summary & Notes': r.callDetails,
  }));

  const wsLeads = XLSX.utils.json_to_sheet(sheetData);

  // Set explicit column widths for readability
  wsLeads['!cols'] = [
    { wch: 8 },  // Sr. No
    { wch: 20 }, // Date
    { wch: 24 }, // Lead Name
    { wch: 18 }, // Phone Number
    { wch: 22 }, // Lead Stage
    { wch: 30 }, // Requirement
    { wch: 22 }, // Requirement Collected?
    { wch: 55 }, // Chat Summary
    { wch: 16 }, // Call Status
    { wch: 45 }, // Call Summary
  ];

  // Enable Excel Interactive Auto-Filter over all data columns
  if (rows.length > 0) {
    wsLeads['!autofilter'] = {
      ref: `A1:J${rows.length + 1}`,
    };
  }

  XLSX.utils.book_append_sheet(wb, wsLeads, 'Leads Directory');

  // ───────────────────────────────────────────────────────────────────────────
  // SHEET 2: EXECUTIVE ANALYTICS & SUMMARY METRICS
  // ───────────────────────────────────────────────────────────────────────────
  const collectedPct = analytics.totalLeads > 0 
    ? Math.round((analytics.collectedCount / analytics.totalLeads) * 100) 
    : 0;

  const summarySheetRows: (string | number)[][] = [
    ['LIVMORE REALTORS — CRM EXPORT SUMMARY REPORT'],
    [`Generated On: ${analytics.exportedAt}`],
    [],
    ['KEY PERFORMANCE INDICATORS', 'VALUE'],
    ['Total Leads Exported', analytics.totalLeads],
    ['Requirements Collected (Yes)', `${analytics.collectedCount} (${collectedPct}%)`],
    ['Requirements Pending (No)', `${analytics.uncollectedCount} (${100 - collectedPct}%)`],
    [],
    ['PIPELINE STAGE BREAKDOWN', 'LEADS COUNT'],
    ...Object.entries(analytics.stageDistribution).map(([stage, count]) => [stage, count]),
    [],
    ['AI CALL STATUS BREAKDOWN', 'LEADS COUNT'],
    ...Object.entries(analytics.callDistribution).map(([status, count]) => [status, count]),
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summarySheetRows);
  wsSummary['!cols'] = [
    { wch: 35 },
    { wch: 25 },
  ];

  XLSX.utils.book_append_sheet(wb, wsSummary, 'Executive Analytics');

  // Trigger browser download
  XLSX.writeFile(wb, filename);
}

/**
 * Generates and triggers download of a clean CSV file with UTF-8 BOM.
 */
export function downloadCsvFile(
  rows: LeadExportRow[],
  filename: string = `Livmore_Leads_Export_${new Date().toISOString().split('T')[0]}.csv`
): void {
  const headers = [
    'Sr. No',
    'Date Added',
    'Lead Name',
    'Phone Number',
    'Lead Stage',
    'Property Requirement',
    'Requirement Collected?',
    'WhatsApp Chat Summary',
    'AI Call Status',
    'Call Summary & Notes',
  ];

  const escapeCsv = (val: string | number) => {
    const s = String(val ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };

  const csvRows = [
    headers.join(','),
    ...rows.map(r => [
      r.srNo,
      escapeCsv(r.date),
      escapeCsv(r.leadName),
      escapeCsv(r.phoneNumber),
      escapeCsv(r.stageName),
      escapeCsv(r.requirement),
      escapeCsv(r.isCollected),
      escapeCsv(r.chatSummary),
      escapeCsv(r.callStatus),
      escapeCsv(r.callDetails),
    ].join(','))
  ];

  // UTF-8 BOM for flawless Excel encoding support
  const blob = new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
