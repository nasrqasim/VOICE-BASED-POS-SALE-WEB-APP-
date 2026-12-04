'use client';
import { useEffect, useState, useCallback } from 'react';
import { Plus, Wallet } from 'lucide-react';
import { PageHeader, Button, Input, Modal, Table, Tr, Td, Badge, Toast } from '@/components/ui';
import { formatPKR, toPaisa, todayISO } from '@/lib/utils/money';
import { subscribeVoiceUIActions } from '@/lib/voice/ui-bridge';

interface StaffRow {
  id: number; code: string; name: string; father_name: string; phone: string;
  designation: string; monthly_salary_paisa: number; joining_date: string;
  status: string; balance_paisa: number;
}

export default function StaffPage() {
  const [rows, setRows] = useState<StaffRow[]>([]);
  const [staffTypes, setStaffTypes] = useState<Array<{ id: number; name: string }>>([]);
  const [addOpen, setAddOpen] = useState(false);
  const [advOpen, setAdvOpen] = useState<StaffRow | null>(null);
  const [advAmount, setAdvAmount] = useState(0);
  const [advDate, setAdvDate] = useState(todayISO());
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const [form, setForm] = useState({
    name: '', fatherName: '', cnic: '', phone: '', address: '',
    designation: 'Driver', monthlySalary: 0, joiningDate: todayISO(), dutyTiming: '09:00 AM - 06:00 PM',
  });

  const load = useCallback(() => {
    fetch('/api/staff').then((r) => r.json()).then((d) => {
      setRows(d.rows || []);
      setStaffTypes(d.staffTypes || []);
    });
  }, []);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    return subscribeVoiceUIActions((action) => {
      if (action.type === 'staff:open_add') {
        setAddOpen(true);
      }
    });
  }, []);

  async function handleAdd() {
    setSaving(true);
    try {
      const res = await fetch('/api/staff', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, monthlySalaryPaisa: toPaisa(form.monthlySalary) }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: 'Staff member added', type: 'success' });
      setAddOpen(false);
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function handleAdvance() {
    if (!advOpen || advAmount <= 0) return;
    setSaving(true);
    try {
      const res = await fetch('/api/staff', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'advance', staffId: advOpen.id, txDate: advDate,
          amountPaisa: toPaisa(advAmount), paymentMethod: 'cash', accountId: 1,
        }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: `Advance ${d.txNo} recorded`, type: 'success' });
      setAdvOpen(null);
      setAdvAmount(0);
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
        title="Staff Management"
        subtitle={`${rows.length} staff member${rows.length !== 1 ? 's' : ''}`}
        actions={<Button size="sm" icon={<Plus size={14} />} onClick={() => setAddOpen(true)}>Add Staff</Button>}
      />

      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['Code', 'Name', 'Phone', 'Designation', 'Monthly Salary', 'Joined', 'Status', 'Actions']}>
          {rows.map((s) => (
            <Tr key={s.id}>
              <Td className="font-mono text-xs">{s.code}</Td>
              <Td className="font-semibold">{s.name}</Td>
              <Td>{s.phone || '—'}</Td>
              <Td><Badge label={s.designation} color="blue" /></Td>
              <Td align="right" className="font-mono">{formatPKR(s.monthly_salary_paisa)}</Td>
              <Td>{s.joining_date}</Td>
              <Td><Badge label={s.status} color="green" /></Td>
              <Td>
                <Button size="sm" variant="secondary" icon={<Wallet size={13} />} onClick={() => setAdvOpen(s)}>
                  Advance
                </Button>
              </Td>
            </Tr>
          ))}
        </Table>
      </div>

      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="Add Staff Member"
        actions={<><Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button><Button loading={saving} onClick={handleAdd} disabled={!form.name.trim()}>Save Staff</Button></>}>
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Input label="Full Name *" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Input label="Father Name" value={form.fatherName} onChange={(e) => setForm({ ...form, fatherName: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Phone" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            <Input label="CNIC" value={form.cnic} onChange={(e) => setForm({ ...form, cnic: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-medium block mb-1">Designation</label>
              <select value={form.designation} onChange={(e) => setForm({ ...form, designation: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                {staffTypes.map((st) => <option key={st.id} value={st.name}>{st.name}</option>)}
              </select>
            </div>
            <Input label="Monthly Salary (PKR)" type="number" min="0" value={form.monthlySalary || ''} onChange={(e) => setForm({ ...form, monthlySalary: parseFloat(e.target.value) || 0 })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Input label="Joining Date" type="date" value={form.joiningDate} onChange={(e) => setForm({ ...form, joiningDate: e.target.value })} />
            <Input label="Duty Timing" value={form.dutyTiming} onChange={(e) => setForm({ ...form, dutyTiming: e.target.value })} />
          </div>
          <Input label="Address" value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} />
        </div>
      </Modal>

      <Modal open={!!advOpen} onClose={() => setAdvOpen(null)} title={`Give Advance — ${advOpen?.name || ''}`} size="sm"
        actions={<><Button variant="secondary" onClick={() => setAdvOpen(null)}>Cancel</Button><Button loading={saving} onClick={handleAdvance}>Pay Cash Advance</Button></>}>
        <div className="space-y-3">
          <Input label="Advance Amount (PKR) *" type="number" min="1" value={advAmount || ''} onChange={(e) => setAdvAmount(parseFloat(e.target.value) || 0)} />
          <Input label="Date" type="date" value={advDate} onChange={(e) => setAdvDate(e.target.value)} />
        </div>
      </Modal>

      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
