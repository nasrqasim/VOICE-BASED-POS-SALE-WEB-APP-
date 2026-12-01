'use client';

export default function OfflinePage() {
  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: '100vh',
        background: '#F5F7FA',
        color: '#14213D',
      }}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: '16px',
          padding: '48px',
          textAlign: 'center',
          boxShadow: '0 4px 24px rgba(0,0,0,0.08)',
          maxWidth: '420px',
          width: '90%',
        }}
      >
        <div style={{ fontSize: '48px', marginBottom: '16px' }}>📡</div>
        <h1 style={{ fontSize: '22px', fontWeight: 700, marginBottom: '12px' }}>You are Offline</h1>
        <p style={{ color: '#64748B', lineHeight: 1.6, marginBottom: '20px', fontSize: '14px' }}>
          The local ERP server is not reachable. Please ensure the Node.js server is running on your computer.
        </p>
        <p style={{ fontSize: '12px', color: '#94A3B8', marginBottom: '24px' }}>
          Run <code style={{ background: '#F1F5F9', padding: '2px 6px', borderRadius: '4px' }}>npm run dev</code> or{' '}
          <code style={{ background: '#F1F5F9', padding: '2px 6px', borderRadius: '4px' }}>start-erp.bat</code>.
        </p>
        <button
          onClick={() => window.location.reload()}
          style={{
            background: '#4F46E5',
            color: '#fff',
            border: 'none',
            borderRadius: '8px',
            padding: '10px 24px',
            fontSize: '14px',
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Try Again
        </button>
      </div>
    </div>
  );
}
