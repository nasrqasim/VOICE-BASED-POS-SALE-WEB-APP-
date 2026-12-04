'use client';
import { useState, useEffect, useCallback } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { SessionUser } from '@/lib/auth/session';
import {
  LayoutDashboard, Mic, ShoppingCart, FileText, Package,
  Users, BookOpen, Building2, Truck, Box, Layers,
  BarChart3, DollarSign, Landmark, ArrowLeftRight,
  Receipt, CreditCard, FileCheck, UserCheck, Wallet,
  ClipboardList, Settings, Shield, Download, LogOut,
  ChevronDown, ChevronRight, Bell, Search, Menu, X,
  TrendingUp, AlertTriangle, Wifi, WifiOff
} from 'lucide-react';
import type { SessionUser as SU } from '@/lib/auth/session';
import { VoiceAssistantProvider } from '@/components/voice/VoiceAssistantProvider';
import { GlobalVoiceBar } from '@/components/voice/GlobalVoiceBar';

type NavItem = {
  label: string;
  href?: string;
  icon: React.ReactNode;
  children?: NavItem[];
  badge?: string;
};

function navItems(): NavItem[] {
  return [
    {
      label: 'BUSINESS',
      icon: <></>,
      children: [
        { label: 'Dashboard', href: '/dashboard', icon: <LayoutDashboard size={16} /> },
        { label: 'Voice POS', href: '/voice-pos', icon: <Mic size={16} /> },
        { label: 'Manual POS', href: '/pos', icon: <ShoppingCart size={16} /> },
        { label: 'Sales Invoices', href: '/sales', icon: <FileText size={16} /> },
        { label: 'Purchases', href: '/purchases', icon: <Package size={16} /> },
      ],
    },
    {
      label: 'PEOPLE',
      icon: <></>,
      children: [
        { label: 'Customers', href: '/customers', icon: <Users size={16} /> },
        { label: 'Customer Ledgers', href: '/customers/ledgers', icon: <BookOpen size={16} /> },
        { label: 'Vendors', href: '/vendors', icon: <Building2 size={16} /> },
        { label: 'Vendor Ledgers', href: '/vendors/ledgers', icon: <BookOpen size={16} /> },
        { label: 'Staff', href: '/staff', icon: <UserCheck size={16} /> },
      ],
    },
    {
      label: 'INVENTORY',
      icon: <></>,
      children: [
        { label: 'Items', href: '/items', icon: <Box size={16} /> },
        { label: 'Categories', href: '/items/categories', icon: <Layers size={16} /> },
        { label: 'Stock Ledger', href: '/stock', icon: <ClipboardList size={16} /> },
        { label: 'Stock Adjustments', href: '/stock/adjustments', icon: <TrendingUp size={16} /> },
      ],
    },
    {
      label: 'FINANCE',
      icon: <></>,
      children: [
        { label: 'Cash Management', href: '/finance/cash', icon: <Wallet size={16} /> },
        { label: 'Bank Management', href: '/finance/banks', icon: <Landmark size={16} /> },
        { label: 'Cash Receipts', href: '/finance/cash-receipts', icon: <Receipt size={16} /> },
        { label: 'Cash Payments', href: '/finance/cash-payments', icon: <CreditCard size={16} /> },
        { label: 'Bank Receipts', href: '/finance/bank-receipts', icon: <Receipt size={16} /> },
        { label: 'Bank Payments', href: '/finance/bank-payments', icon: <CreditCard size={16} /> },
        { label: 'Bank Transfers', href: '/finance/transfers', icon: <ArrowLeftRight size={16} /> },
        { label: 'Expenses', href: '/finance/expenses', icon: <DollarSign size={16} /> },
      ],
    },
    {
      label: 'MANAGEMENT',
      icon: <></>,
      children: [
        { label: 'Attendance', href: '/staff/attendance', icon: <FileCheck size={16} /> },
        { label: 'Payroll', href: '/staff/payroll', icon: <Wallet size={16} /> },
        { label: 'Reports', href: '/reports', icon: <BarChart3 size={16} /> },
        { label: 'Backup & Restore', href: '/backup', icon: <Download size={16} /> },
        { label: 'Settings', href: '/settings', icon: <Settings size={16} /> },
        { label: 'Audit Logs', href: '/audit', icon: <Shield size={16} /> },
      ],
    },
  ];
}

interface AppShellProps {
  user: SU;
  children: React.ReactNode;
}

export function AppShell({ user, children }: AppShellProps) {
  return (
    <VoiceAssistantProvider>
      <AppShellInner user={user}>{children}</AppShellInner>
    </VoiceAssistantProvider>
  );
}

function AppShellInner({ user, children }: AppShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isOnline, setIsOnline] = useState(true);
  const [searchOpen, setSearchOpen] = useState(false);

  useEffect(() => {
    const updateOnline = () => setIsOnline(navigator.onLine);
    window.addEventListener('online', updateOnline);
    window.addEventListener('offline', updateOnline);
    updateOnline();
    return () => {
      window.removeEventListener('online', updateOnline);
      window.removeEventListener('offline', updateOnline);
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        setSearchOpen(true);
      }
      if (e.key === 'Escape') {
        setSearchOpen(false);
        setMobileSidebarOpen(false);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault();
        router.push('/pos');
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [router]);

  async function handleLogout() {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.push('/login');
  }

  const today = new Date().toLocaleDateString('en-PK', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric',
  });

  const items = navItems();

  return (
    <div className="flex h-screen overflow-hidden" style={{ background: 'var(--bg)' }}>
      {/* Mobile overlay */}
      {mobileSidebarOpen && (
        <div
          className="fixed inset-0 bg-black/40 z-20 lg:hidden"
          onClick={() => setMobileSidebarOpen(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={`flex-shrink-0 flex flex-col z-30 transition-all duration-200 ${
          mobileSidebarOpen ? 'fixed inset-y-0 left-0' : 'hidden lg:flex'
        } ${sidebarOpen ? 'w-64' : 'w-16'}`}
        style={{ background: 'var(--navy)' }}
      >
        {/* Logo */}
        <div
          className="flex items-center gap-3 px-4 py-4 border-b flex-shrink-0"
          style={{ borderColor: 'rgba(255,255,255,0.1)' }}
        >
          <div className="w-8 h-8 rounded-lg bg-indigo-500 flex items-center justify-center flex-shrink-0">
            <span className="text-white text-sm font-bold">B</span>
          </div>
          {sidebarOpen && (
            <div className="flex-1 min-w-0">
              <div className="text-white text-sm font-semibold truncate">Business ERP</div>
              <div className="text-xs truncate" style={{ color: 'rgba(255,255,255,0.5)' }}>
                POS & Management
              </div>
            </div>
          )}
          <button
            className="lg:flex hidden text-white/60 hover:text-white ml-auto"
            onClick={() => setSidebarOpen((v) => !v)}
            title={sidebarOpen ? 'Collapse sidebar' : 'Expand sidebar'}
          >
            {sidebarOpen ? <ChevronRight size={16} /> : <ChevronDown size={16} className="rotate-90" />}
          </button>
          <button
            className="lg:hidden text-white/60 hover:text-white ml-auto"
            onClick={() => setMobileSidebarOpen(false)}
          >
            <X size={16} />
          </button>
        </div>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-3">
          {items.map((group) => (
            <div key={group.label} className="mb-1">
              {sidebarOpen && (
                <div
                  className="px-4 py-1.5 text-xs font-semibold tracking-wider uppercase"
                  style={{ color: 'rgba(255,255,255,0.3)' }}
                >
                  {group.label}
                </div>
              )}
              {group.children?.map((item) => {
                const isActive = pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href!));
                return (
                  <a
                    key={item.href}
                    href={item.href}
                    className="flex items-center gap-3 mx-2 px-3 py-2 rounded-lg text-sm transition-colors mb-0.5"
                    style={{
                      color: isActive ? '#fff' : 'rgba(255,255,255,0.65)',
                      background: isActive ? 'rgba(79,70,229,0.8)' : 'transparent',
                    }}
                    onMouseEnter={(e) => {
                      if (!isActive) (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.08)';
                    }}
                    onMouseLeave={(e) => {
                      if (!isActive) (e.currentTarget as HTMLElement).style.background = 'transparent';
                    }}
                    title={!sidebarOpen ? item.label : undefined}
                  >
                    <span className="flex-shrink-0">{item.icon}</span>
                    {sidebarOpen && <span className="truncate">{item.label}</span>}
                  </a>
                );
              })}
              {sidebarOpen && <div className="h-1" />}
            </div>
          ))}
        </nav>

        {/* User profile / logout */}
        <div
          className="p-3 border-t flex items-center gap-3 flex-shrink-0"
          style={{ borderColor: 'rgba(255,255,255,0.1)' }}
        >
          <div className="w-8 h-8 rounded-full bg-indigo-500 flex items-center justify-center flex-shrink-0">
            <span className="text-white text-xs font-semibold">
              {user.fullName.charAt(0).toUpperCase()}
            </span>
          </div>
          {sidebarOpen && (
            <div className="flex-1 min-w-0">
              <div className="text-white text-xs font-medium truncate">{user.fullName}</div>
              <div className="text-xs truncate" style={{ color: 'rgba(255,255,255,0.5)' }}>
                {user.roleName}
              </div>
            </div>
          )}
          <button
            onClick={handleLogout}
            className="text-white/50 hover:text-red-400 transition-colors ml-auto"
            title="Logout"
          >
            <LogOut size={16} />
          </button>
        </div>
      </aside>

      {/* Main content */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {/* Top bar */}
        <header
          className="flex items-center gap-3 px-4 py-3 border-b flex-shrink-0 bg-white"
          style={{ borderColor: 'var(--border)' }}
        >
          <button
            className="lg:hidden text-gray-500 hover:text-gray-700"
            onClick={() => setMobileSidebarOpen(true)}
          >
            <Menu size={20} />
          </button>

          {/* Search bar */}
          <div className="flex-1 max-w-md">
            <button
              onClick={() => setSearchOpen(true)}
              className="flex items-center gap-2 w-full px-3 py-2 rounded-lg text-sm transition-colors"
              style={{ background: 'var(--bg)', color: 'var(--text-secondary)' }}
            >
              <Search size={15} />
              <span>Search… (Ctrl+F)</span>
            </button>
          </div>

          <div className="ml-auto flex items-center gap-3">
            {/* Date */}
            <span className="text-xs hidden md:block" style={{ color: 'var(--text-secondary)' }}>
              {today}
            </span>

            {/* Online/Offline indicator */}
            <div
              className="flex items-center gap-1.5 text-xs px-2 py-1 rounded-full"
              style={{
                background: isOnline ? '#ECFDF5' : '#FEF2F2',
                color: isOnline ? 'var(--emerald)' : 'var(--danger)',
              }}
            >
              {isOnline ? <Wifi size={12} /> : <WifiOff size={12} />}
              <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline'}</span>
            </div>

            {/* Quick new sale */}
            <a
              href="/pos"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold text-white"
              style={{ background: 'var(--indigo)' }}
              title="New Sale (Ctrl+N)"
            >
              <ShoppingCart size={14} />
              <span className="hidden sm:inline">New Sale</span>
            </a>
          </div>
        </header>

        {/* Quick global search modal */}
        {searchOpen && (
          <div className="fixed inset-0 bg-black/40 z-50 flex items-start justify-center pt-24">
            <div className="bg-white rounded-xl shadow-2xl w-full max-w-lg mx-4 overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3 border-b" style={{ borderColor: 'var(--border)' }}>
                <Search size={18} style={{ color: 'var(--text-secondary)' }} />
                <input
                  autoFocus
                  placeholder="Type to search customers, vendors, items, invoices…"
                  className="flex-1 text-sm outline-none"
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') setSearchOpen(false);
                    if (e.key === 'Enter') {
                      const q = (e.target as HTMLInputElement).value.trim();
                      if (q) {
                        setSearchOpen(false);
                        router.push(`/search?q=${encodeURIComponent(q)}`);
                      }
                    }
                  }}
                />
                <button onClick={() => setSearchOpen(false)} className="text-gray-400 hover:text-gray-600">
                  <X size={18} />
                </button>
              </div>
              <div className="p-4">
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { label: 'New Sale', href: '/pos', icon: <ShoppingCart size={14} /> },
                    { label: 'Voice POS', href: '/voice-pos', icon: <Mic size={14} /> },
                    { label: 'Customers', href: '/customers', icon: <Users size={14} /> },
                    { label: 'Items', href: '/items', icon: <Box size={14} /> },
                    { label: 'Reports', href: '/reports', icon: <BarChart3 size={14} /> },
                    { label: 'Expenses', href: '/finance/expenses', icon: <DollarSign size={14} /> },
                  ].map((link) => (
                    <a
                      key={link.href}
                      href={link.href}
                      onClick={() => setSearchOpen(false)}
                      className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm hover:bg-gray-50 transition-colors"
                      style={{ color: 'var(--navy)' }}
                    >
                      <span style={{ color: 'var(--text-secondary)' }}>{link.icon}</span>
                      {link.label}
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Page content */}
        <main data-voice-main="true" className="flex-1 overflow-y-auto">{children}</main>

        {/* Persistent Offline Global Voice Assistant */}
        <GlobalVoiceBar />
      </div>
    </div>
  );
}
