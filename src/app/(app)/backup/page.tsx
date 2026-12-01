'use client';
import { useEffect, useState, useCallback } from 'react';
import { Download, RotateCcw, ShieldCheck, Upload } from 'lucide-react';
import { PageHeader, Button, Table, Tr, Td, Badge, ConfirmDialog, Toast } from '@/components/ui';

interface BackupRow {
  id: number; file_name: string; size_bytes: number; backup_type: string; status: string; notes: string; created_at: string;
}

export default function BackupRestorePage() {
  const [rows, setRows] = useState<BackupRow[]>([]);
  const [creating, setCreating] = useState(false);
  const [restoreTarget, setRestoreTarget] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [toast, setToast] = useState<{ msg: string; type: 'success' | 'error' } | null>(null);

  const load = useCallback(() => {
    fetch('/api/backup').then((r) => r.json()).then((d) => setRows(d.rows || []));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function handleCreateBackup() {
    setCreating(true);
    try {
      const res = await fetch('/api/backup', { method: 'POST' });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Backup failed');
      setToast({ msg: `Backup created: ${d.fileName}`, type: 'success' });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setCreating(false);
    }
  }

  async function handleRestore(fileName: string) {
    setRestoring(true);
    try {
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Restore failed');
      setToast({ msg: `Database restored! Safety backup: ${d.preRestoreBackup}`, type: 'success' });
      setRestoreTarget(null);
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setRestoring(false);
    }
  }

  async function handleUploadRestore(file: File) {
    setRestoring(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await fetch('/api/backup/restore', { method: 'POST', body: fd });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Restore failed');
      setToast({ msg: `Restored from ${file.name}! Pre-restore backup: ${d.preRestoreBackup}`, type: 'success' });
      load();
    } catch (err: unknown) {
      setToast({ msg: (err as Error).message, type: 'error' });
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div>
      <PageHeader
        title="Backup & Restore"
        subtitle="WAL-safe SQLite backups with integrity verification and pre-restore safety snapshots"
        actions={
          <>
            <label className="cursor-pointer inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium bg-white hover:bg-gray-50">
              <Upload size={14} /> Restore from .db File
              <input type="file" accept=".db" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) handleUploadRestore(f); }} />
            </label>
            <Button size="sm" icon={<ShieldCheck size={15} />} loading={creating} onClick={handleCreateBackup}>
              Create Backup Now
            </Button>
          </>
        }
      />

      <div className="bg-white mx-6 mt-4 rounded-xl border overflow-hidden" style={{ borderColor: 'var(--border)' }}>
        <Table headers={['File Name', 'Type', 'Size', 'Created At', 'Notes', 'Actions']}>
          {rows.map((b) => (
            <Tr key={b.id}>
              <Td className="font-mono text-xs font-semibold">{b.file_name}</Td>
              <Td><Badge label={b.backup_type.toUpperCase()} color={b.backup_type === 'pre_restore' ? 'yellow' : 'blue'} /></Td>
              <Td>{(b.size_bytes / 1024).toFixed(1)} KB</Td>
              <Td className="text-xs">{b.created_at}</Td>
              <Td className="text-xs text-gray-500">{b.notes}</Td>
              <Td>
                <div className="flex items-center gap-2">
                  <a href={`/api/backup/download?file=${encodeURIComponent(b.file_name)}`} className="text-xs text-indigo-600 hover:underline inline-flex items-center gap-1">
                    <Download size={13} /> Download
                  </a>
                  <button onClick={() => setRestoreTarget(b.file_name)} className="text-xs text-amber-700 hover:underline inline-flex items-center gap-1">
                    <RotateCcw size={13} /> Restore
                  </button>
                </div>
              </Td>
            </Tr>
          ))}
        </Table>
      </div>

      <ConfirmDialog
        open={!!restoreTarget}
        title="Confirm Database Restore"
        message={`Restore database from "${restoreTarget}"? A pre-restore safety backup of your current data will be created automatically before restoring.`}
        onConfirm={() => restoreTarget && handleRestore(restoreTarget)}
        onCancel={() => setRestoreTarget(null)}
        confirmLabel="Yes, Restore Database"
        confirmDanger
        loading={restoring}
      />
      {toast && <Toast message={toast.msg} type={toast.type} onClose={() => setToast(null)} />}
    </div>
  );
}
