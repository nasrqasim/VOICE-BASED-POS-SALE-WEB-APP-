'use client';
import { useEffect, useState } from 'react';
import { Save, UserPlus } from 'lucide-react';
import { PageHeader, Button, Input, Table, Tr, Td, Badge, Toast } from '@/components/ui';

export default function SettingsPage() {
  const [settings, setSettings] = useState<Record<string, unknown>>({});
  const [dbPath, setDbPath] = useState('');
  const [users, setUsers] = useState<Array<{ id: number; username: string; full_name: string; role_name: string; is_active: number }>>([]);
  const [roles, setRoles] = useState<Array<{ id: number; name: string }>>([]);
  const [newUser, setNewUser] = useState({ username: '', fullName: '', password: '', roleId: 3 });
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  function load() {
    fetch('/api/settings').then((r) => r.json()).then((d) => {
      setSettings(d.settings || {});
      setDbPath(d.dbPath || '');
    });
    fetch('/api/users').then((r) => r.json()).then((d) => {
      setUsers(d.users || []);
      setRoles(d.roles || []);
    });
  }
  useEffect(() => { load(); }, []);

  async function saveSettings() {
    setSaving(true);
    try {
      const res = await fetch('/api/settings', {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings),
      });
      if (!res.ok) throw new Error('Failed to save settings');
      setToast({ msg: 'Settings saved', type: 'success' });
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setSaving(false);
    }
  }

  async function addUser() {
    try {
      const res = await fetch('/api/users', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(newUser),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Failed');
      setToast({ msg: 'User created', type: 'success' });
      setNewUser({ username: '', fullName: '', password: '', roleId: 3 });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    }
  }

  return (
    <div>
      <PageHeader title="Company & System Settings" subtitle={`Database Path: ${dbPath}`} />
      <div className="p-6 grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border p-6 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-bold text-sm">Company &amp; Printer Settings</h3>
          <Input label="Company Name" value={String(settings.company_name || '')} onChange={(e) => setSettings({ ...settings, company_name: e.target.value })} />
          <Input label="Address" value={String(settings.address || '')} onChange={(e) => setSettings({ ...settings, address: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <Input label="Phone" value={String(settings.phone || '')} onChange={(e) => setSettings({ ...settings, phone: e.target.value })} />
            <Input label="NTN" value={String(settings.ntn || '')} onChange={(e) => setSettings({ ...settings, ntn: e.target.value })} />
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Input label="Invoice Prefix" value={String(settings.invoice_prefix || 'INV')} onChange={(e) => setSettings({ ...settings, invoice_prefix: e.target.value })} />
            <Input label="Purchase Prefix" value={String(settings.purchase_prefix || 'PUR')} onChange={(e) => setSettings({ ...settings, purchase_prefix: e.target.value })} />
            <div>
              <label className="text-xs font-medium block mb-1">Default Paper</label>
              <select value={String(settings.paper_size || '80mm')} onChange={(e) => setSettings({ ...settings, paper_size: e.target.value })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                <option value="80mm">80mm Thermal</option>
                <option value="58mm">58mm Thermal</option>
                <option value="A4">A4</option>
              </select>
            </div>
          </div>
          <Input label="Receipt Footer" value={String(settings.receipt_footer || '')} onChange={(e) => setSettings({ ...settings, receipt_footer: e.target.value })} />
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(settings.allow_negative_stock)}
              onChange={(e) => setSettings({ ...settings, allow_negative_stock: e.target.checked ? 1 : 0 })}
            />
            <span>Allow Negative Stock (Authorized Override)</span>
          </label>
          <Button icon={<Save size={15} />} loading={saving} onClick={saveSettings}>Save Settings</Button>
        </div>

        <div className="bg-white rounded-xl border p-6 space-y-4" style={{ borderColor: 'var(--border)' }}>
          <h3 className="font-bold text-sm">Users &amp; Roles</h3>
          <div className="grid grid-cols-2 gap-2">
            <Input label="Username" value={newUser.username} onChange={(e) => setNewUser({ ...newUser, username: e.target.value })} />
            <Input label="Full Name" value={newUser.fullName} onChange={(e) => setNewUser({ ...newUser, fullName: e.target.value })} />
            <Input label="Password" type="password" value={newUser.password} onChange={(e) => setNewUser({ ...newUser, password: e.target.value })} />
            <div>
              <label className="text-xs font-medium block mb-1">Role</label>
              <select value={newUser.roleId} onChange={(e) => setNewUser({ ...newUser, roleId: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-lg text-sm bg-white">
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          </div>
          <Button size="sm" icon={<UserPlus size={14} />} onClick={addUser}>Create User</Button>

          <Table headers={['Username', 'Full Name', 'Role', 'Status']}>
            {users.map((u) => (
              <Tr key={u.id}>
                <Td className="font-mono text-xs">{u.username}</Td>
                <Td>{u.full_name}</Td>
                <Td><Badge label={u.role_name} color="blue" /></Td>
                <Td><Badge label={u.is_active ? 'Active' : 'Disabled'} color={u.is_active ? 'green' : 'red'} /></Td>
              </Tr>
            ))}
          </Table>
        </div>
      </div>
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
