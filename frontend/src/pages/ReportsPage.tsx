import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import ExcelJS from 'exceljs';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { FileDown, FileSpreadsheet, Printer } from 'lucide-react';
import { DataTable, type ColumnDef } from '@/components/DataTable';
import { PageHeader } from '@/components/PageHeader';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FormField, Input, Select } from '@/components/ui/input';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';

const REPORT_OPTIONS = [
  { key: 'athlete-registrations', label: '1. Athlete Registration Report' },
  { key: 'team-rosters', label: '2. Team Roster Report' },
  { key: 'coach-assignments', label: '3. Coach Assignment Report' },
  { key: 'tournaments', label: '4. Tournament Summary Report' },
  { key: 'game-schedules', label: '5. Game Schedules Report' },
  { key: 'match-results', label: '6. Match Results Report' },
  { key: 'team-standings', label: '7. Official Verified Team Standings Report' },
  { key: 'attendance', label: '8. Attendance Report' },
  { key: 'athlete-performance', label: '9. Athlete Performance Report' },
  { key: 'equipment-inventory', label: '10. Equipment Inventory Report' },
  { key: 'facility-reservations', label: '11. Facility Reservation Report' },
] as const;

interface ReportResult {
  title: string;
  columns: string[];
  rows: Array<Record<string, unknown>>;
}

export function ReportsPage() {
  const { settings } = useAuth();
  const { notify } = useToast();
  const [reportType, setReportType] = useState<string>('athlete-registrations');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  const { data, isLoading, error } = useQuery({
    queryKey: ['report', reportType, fromDate, toDate],
    queryFn: () => {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      const qStr = qs.toString() ? `?${qs.toString()}` : '';
      return api.get<ReportResult>(`/api/reports/${reportType}${qStr}`);
    },
  });

  const exportPdf = () => {
    if (!data) return;
    const doc = new jsPDF({ orientation: data.columns.length > 6 ? 'landscape' : 'portrait' });
    doc.setFontSize(14);
    doc.setTextColor(20, 43, 74);
    doc.text(settings.school_name || 'SC-SMS Sports Department', 14, 15);
    doc.setFontSize(11);
    doc.text(data.title, 14, 22);
    doc.setFontSize(8);
    doc.setTextColor(100);
    doc.text(`Generated: ${new Date().toLocaleString()}`, 14, 28);

    autoTable(doc, {
      startY: 32,
      head: [data.columns],
      body: data.rows.map((r) => data.columns.map((c) => String(r[c] ?? ''))),
      styles: { fontSize: 8, cellPadding: 2.5 },
      headStyles: { fillColor: [20, 43, 74], textColor: 255, fontStyle: 'bold' },
      alternateRowStyles: { fillColor: [248, 250, 252] },
    });

    doc.save(`${reportType}-${new Date().toISOString().slice(0, 10)}.pdf`);
    notify('PDF Report exported');
  };

  const exportExcel = async () => {
    if (!data) return;
    const wb = new ExcelJS.Workbook();
    wb.creator = settings.system_name || 'SC-SMS';
    const ws = wb.addWorksheet('Report');

    ws.addRow([settings.school_name || 'SC-SMS Sports Department']);
    ws.addRow([data.title]);
    ws.addRow([]);

    const headerRow = ws.addRow(data.columns);
    headerRow.eachCell((cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF142B4A' } };
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    });

    for (const r of data.rows) {
      ws.addRow(data.columns.map((c) => r[c] ?? ''));
    }

    ws.columns.forEach((col) => {
      col.width = 20;
    });

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${reportType}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    link.click();
    URL.revokeObjectURL(url);
    notify('Excel (.xlsx) Report exported');
  };

  const columns: ColumnDef<Record<string, unknown>>[] = (data?.columns || []).map((col) => ({
    key: col,
    header: col,
    sortable: true,
    render: (row) => <span className="text-xs">{String(row[col] ?? '—')}</span>,
  }));

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Analytics Center"
        description="Real-time PostgreSQL reports with date filters, PDF (jsPDF), Excel (.xlsx), and print-ready views"
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => window.print()}>
              <Printer className="h-4 w-4" /> Print
            </Button>
            <Button variant="secondary" disabled={!data || data.rows.length === 0} onClick={exportExcel}>
              <FileSpreadsheet className="h-4 w-4" /> Export Excel
            </Button>
            <Button variant="primary" disabled={!data || data.rows.length === 0} onClick={exportPdf}>
              <FileDown className="h-4 w-4" /> Export PDF
            </Button>
          </div>
        }
      />

      <Card className="no-print">
        <CardContent className="p-4 grid sm:grid-cols-3 gap-3">
          <FormField id="rep-type" label="Select Report Module">
            <Select id="rep-type" value={reportType} onChange={(e) => setReportType(e.target.value)}>
              {REPORT_OPTIONS.map((o) => (
                <option key={o.key} value={o.key}>
                  {o.label}
                </option>
              ))}
            </Select>
          </FormField>
          <FormField id="rep-from" label="Date From">
            <Input id="rep-from" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
          </FormField>
          <FormField id="rep-to" label="Date To">
            <Input id="rep-to" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
          </FormField>
        </CardContent>
      </Card>

      <DataTable
        caption={data?.title || 'SC-SMS Report'}
        rows={data?.rows || []}
        columns={columns}
        rowKey={(_, idx) => `${reportType}-${idx}`}
        loading={isLoading}
        error={error instanceof Error ? error.message : null}
        searchPlaceholder="Filter rows within generated report..."
      />
    </div>
  );
}
