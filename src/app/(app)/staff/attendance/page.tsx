'use client';
import { useEffect, useState, useCallback } from 'react';
import { Printer } from 'lucide-react';
import { PageHeader, Button, Table, Tr, Td, Badge, Toast } from '@/components/ui';
import { todayISO } from '@/lib/utils/money';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';

export default function AttendancePage() {
  const [staffList, setStaffList] = useState<Array<{ id: number; name: string; designation: string }>>([]);
  const [date, setDate] = useState(todayISO());
  const [records, setRecords] = useState<Array<{ id: number; staff_id: number; staff_name: string; designation: string; attendance_date: string; status: string; notes: string }>>([]);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(async () => {
    const [st, att] = await Promise.all([
      fetch('/api/staff').then((r) => r.json()),
      fetch(`/api/staff/attendance?date=${date}`).then((r) => r.json()),
    ]);
    setStaffList(st.rows || []);
    setRecords(att.rows || []);
  }, [date]);

  useEffect(() => { load(); }, [load]);

  async function mark(staffId: number, status: 'present' | 'absent' | 'half_day' | 'leave' | 'holiday') {
    try {
      const res = await fetch('/api/staff/attendance', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ staffId, attendanceDate: date, status, allowOverwrite: true }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: `Marked ${status.replace('_', ' ')}`, type: 'success' });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    }
  }

  const byStaff = new Map(records.map((r) => [r.staff_id, r]));

  return (
    <div>
      <PageHeader
        title="Staff Attendance"
        subtitle="Daily attendance tracking"
        actions={
          <>
            <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className="px-3 py-1.5 border rounded-lg text-sm bg-white" />
            <Button variant="secondary" size="sm" icon={<Printer size={14} />}
              onClick={() => openA4TablePrintWindow({
                companyName: 'Business ERP', title: `Attendance — ${date}`,
                headers: ['Staff', 'Designation', 'Status'],
                rows: staffList.map((s) => [s.name, s.designation, (byStaff.get(s.id)?.status || 'UNMARKED').toUpperCase()]),
              })}
            >A4 Print</Button>
          </>
        }
      />

      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Staff Name', 'Designation', 'Current Status', 'Mark Attendance']}>
          {staffList.map((s) => {
            const rec = byStaff.get(s.id);
            return (
              <Tr key={s.id}>
                <Td className="font-semibold">{s.name}</Td>
                <Td>{s.designation}</Td>
                <Td>
                  {rec ? (
                    <Badge
                      label={rec.status.toUpperCase()}
                      color={rec.status === 'present' ? 'green' : rec.status === 'absent' ? 'red' : 'yellow'}
                    />
                  ) : (
                    <Badge label="NOT MARKED" color="gray" />
                  )}
                </Td>
                <Td>
                  <div className="flex flex-wrap gap-1.5">
                    {(['present', 'absent', 'half_day', 'leave', 'holiday'] as const).map((st) => (
                      <button
                        key={st}
                        onClick={() => mark(s.id, st)}
                        className={`px-2 py-1 rounded text-xs font-medium border ${
                          rec?.status === st ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white hover:bg-gray-50'
                        }`}
                      >
                        {st.replace('_', ' ')}
                      </button>
                    ))}
                  </div>
                </Td>
              </Tr>
            );
          })}
        </Table>
      </div>
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
