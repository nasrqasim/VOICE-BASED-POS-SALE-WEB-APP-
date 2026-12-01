'use client';
import { useEffect, useState, useCallback } from 'react';
import { CheckCircle2, Printer } from 'lucide-react';
import { PageHeader, Button, Input, Table, Tr, Td, paymentStatusBadge, Toast } from '@/components/ui';
import { formatPKR, toPaisa, fromPaisa, todayISO } from '@/lib/utils/money';
import { openA4TablePrintWindow } from '@/components/print/A4PrintUtils';

export default function PayrollPage() {
  const [staffList, setStaffList] = useState<Array<{ id: number; name: string; monthly_salary_paisa: number }>>([]);
  const [rows, setRows] = useState<Array<{
    id: number; payroll_no: string; period_key: string; staff_name: string;
    basic_salary_paisa: number; attendance_deduction_paisa: number; advance_deduction_paisa: number;
    bonus_paisa: number; net_salary_paisa: number; paid_paisa: number; remaining_paisa: number; status: string;
  }>>([]);

  const now = new Date();
  const [staffId, setStaffId] = useState<number | ''>('');
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [payDate, setPayDate] = useState(todayISO());
  const [attDed, setAttDed] = useState(0);
  const [advDed, setAdvDed] = useState(0);
  const [bonus, setBonus] = useState(0);
  const [paid, setPaid] = useState(0);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(async () => {
    const [st, pr] = await Promise.all([
      fetch('/api/staff').then((r) => r.json()),
      fetch('/api/staff/payroll').then((r) => r.json()),
    ]);
    setStaffList(st.rows || []);
    setRows(pr.rows || []);
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleGenerate() {
    if (!staffId) { setToast({ msg: 'Select staff member', type: 'error' }); return; }
    setSaving(true);
    try {
      const res = await fetch('/api/staff/payroll', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          staffId: Number(staffId), month, year, payDate,
          attendanceDeductionPaisa: toPaisa(attDed),
          advanceDeductionPaisa: toPaisa(advDed),
          bonusPaisa: toPaisa(bonus),
          paidPaisa: toPaisa(paid),
          paymentMethod: 'cash',
          accountId: 1,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: `Payroll ${d.payrollNo} processed`, type: 'success' });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Salary & Payroll"
        subtitle="Generate monthly salaries, deduct advances/attendance, and pay staff"
        actions={
          <Button variant="secondary" size="sm" icon={<Printer size={14} />}
            onClick={() => openA4TablePrintWindow({
              companyName: 'Business ERP', title: 'Payroll Report',
              headers: ['Payroll #', 'Period', 'Staff', 'Basic', 'Deductions', 'Bonus', 'Net', 'Paid', 'Status'],
              rows: rows.map((r) => [
                r.payroll_no, r.period_key, r.staff_name, formatPKR(r.basic_salary_paisa),
                formatPKR(r.attendance_deduction_paisa + r.advance_deduction_paisa),
                formatPKR(r.bonus_paisa), formatPKR(r.net_salary_paisa), formatPKR(r.paid_paisa), r.status.toUpperCase(),
              ]),
            })}
          >A4 Print</Button>
        }
      />

      <div className="p-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="bg-white rounded-xl border p-5 space-y-3 h-fit" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-semibold text-sm">Process Monthly Salary</h3>
          <div>
            <label className="text-xs font-medium block mb-1">Staff Member *</label>
            <select
              value={staffId}
              onChange={(e) => {
                const id = e.target.value ? Number(e.target.value) : '';
                setStaffId(id);
                const found = staffList.find((s) => s.id === id);
                if (found) setPaid(fromPaisa(found.monthly_salary_paisa));
              }}
              className="w-full px-3 py-2 border rounded-lg text-sm bg-white"
            >
              <option value="">-- Select Staff --</option>
              {staffList.map((s) => <option key={s.id} value={s.id}>{s.name} ({formatPKR(s.monthly_salary_paisa)})</option>)}
            </select>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Input label="Month" type="number" min="1" max="12" value={month} onChange={(e) => setMonth(Number(e.target.value))} />
            <Input label="Year" type="number" min="2020" max="2099" value={year} onChange={(e) => setYear(Number(e.target.value))} />
            <Input label="Pay Date" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input label="Attendance Ded." type="number" min="0" value={attDed || ''} onChange={(e) => setAttDed(parseFloat(e.target.value) || 0)} />
            <Input label="Advance Ded." type="number" min="0" value={advDed || ''} onChange={(e) => setAdvDed(parseFloat(e.target.value) || 0)} />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Input label="Bonus (PKR)" type="number" min="0" value={bonus || ''} onChange={(e) => setBonus(parseFloat(e.target.value) || 0)} />
            <Input label="Paid Cash (PKR)" type="number" min="0" value={paid || ''} onChange={(e) => setPaid(parseFloat(e.target.value) || 0)} />
          </div>
          <Button className="w-full" icon={<CheckCircle2 size={15} />} loading={saving} onClick={handleGenerate}>
            Generate &amp; Pay Salary
          </Button>
        </div>

        <div className="lg:col-span-2 bg-white rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
          <Table headers={['Payroll #', 'Period', 'Staff', 'Basic', 'Net Payable', 'Paid', 'Remaining', 'Status']}>
            {rows.map((r) => (
              <Tr key={r.id}>
                <Td className="font-mono text-xs">{r.payroll_no}</Td>
                <Td>{r.period_key}</Td>
                <Td className="font-semibold">{r.staff_name}</Td>
                <Td align="right" className="font-mono">{formatPKR(r.basic_salary_paisa)}</Td>
                <Td align="right" className="font-mono font-semibold">{formatPKR(r.net_salary_paisa)}</Td>
                <Td align="right" className="font-mono text-emerald-700">{formatPKR(r.paid_paisa)}</Td>
                <Td align="right" className="font-mono text-red-600">{formatPKR(r.remaining_paisa)}</Td>
                <Td>{paymentStatusBadge(r.status)}</Td>
              </Tr>
            ))}
          </Table>
        </div>
      </div>
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
