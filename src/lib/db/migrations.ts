import type Database from 'better-sqlite3';
import crypto from 'crypto';

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const computed = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

interface Migration {
  version: number;
  name: string;
  up: (db: Database.Database) => void;
}

const migrations: Migration[] = [
  {
    version: 1,
    name: '001_initial_erp_schema',
    up: (db) => {
      db.exec(`
        -- ==========================================
        -- SYSTEM & CORE TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS company_settings (
          id INTEGER PRIMARY KEY CHECK (id = 1),
          company_name TEXT NOT NULL DEFAULT 'My Business ERP',
          logo_path TEXT,
          address TEXT DEFAULT '',
          phone TEXT DEFAULT '',
          email TEXT DEFAULT '',
          ntn TEXT DEFAULT '',
          currency TEXT NOT NULL DEFAULT 'PKR',
          invoice_prefix TEXT NOT NULL DEFAULT 'INV',
          purchase_prefix TEXT NOT NULL DEFAULT 'PUR',
          receipt_footer TEXT DEFAULT 'Thank you for your business!',
          paper_size TEXT NOT NULL DEFAULT '80mm' CHECK (paper_size IN ('58mm', '80mm', 'A4')),
          print_logo INTEGER NOT NULL DEFAULT 1,
          print_address INTEGER NOT NULL DEFAULT 1,
          print_phone INTEGER NOT NULL DEFAULT 1,
          allow_negative_stock INTEGER NOT NULL DEFAULT 0,
          backup_frequency TEXT NOT NULL DEFAULT 'daily',
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS roles (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          description TEXT DEFAULT '',
          is_system INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS permissions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          module TEXT NOT NULL,
          description TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS role_permissions (
          role_id INTEGER NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
          permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
          PRIMARY KEY (role_id, permission_id)
        );

        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          username TEXT NOT NULL UNIQUE,
          full_name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role_id INTEGER NOT NULL REFERENCES roles(id),
          is_active INTEGER NOT NULL DEFAULT 1,
          last_login_at TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS user_permissions (
          user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          permission_id INTEGER NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
          granted INTEGER NOT NULL DEFAULT 1,
          PRIMARY KEY (user_id, permission_id)
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER REFERENCES users(id),
          username TEXT NOT NULL DEFAULT 'system',
          action TEXT NOT NULL,
          record_type TEXT NOT NULL,
          record_id TEXT,
          reference_no TEXT,
          previous_value TEXT,
          new_value TEXT,
          details TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS invoice_sequences (
          seq_key TEXT PRIMARY KEY,
          prefix TEXT NOT NULL,
          year INTEGER NOT NULL,
          last_number INTEGER NOT NULL DEFAULT 0,
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS idempotency_keys (
          key TEXT PRIMARY KEY,
          endpoint TEXT NOT NULL,
          response_json TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS attachments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          record_type TEXT NOT NULL,
          record_id INTEGER NOT NULL,
          file_name TEXT NOT NULL,
          file_path TEXT NOT NULL,
          mime_type TEXT,
          size_bytes INTEGER,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS backup_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          file_name TEXT NOT NULL,
          file_path TEXT NOT NULL,
          size_bytes INTEGER NOT NULL DEFAULT 0,
          backup_type TEXT NOT NULL DEFAULT 'manual' CHECK (backup_type IN ('manual', 'auto', 'pre_restore')),
          status TEXT NOT NULL DEFAULT 'completed',
          created_by INTEGER REFERENCES users(id),
          notes TEXT,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ==========================================
        -- ACCOUNTING ENGINE TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          account_type TEXT NOT NULL CHECK (account_type IN ('asset', 'liability', 'equity', 'revenue', 'expense')),
          is_system INTEGER NOT NULL DEFAULT 0,
          is_active INTEGER NOT NULL DEFAULT 1,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS journal_entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entry_no TEXT NOT NULL UNIQUE,
          entry_date TEXT NOT NULL,
          reference_type TEXT NOT NULL,
          reference_id INTEGER,
          reference_no TEXT,
          description TEXT NOT NULL,
          is_reversal INTEGER NOT NULL DEFAULT 0,
          reversed_entry_id INTEGER REFERENCES journal_entries(id),
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS journal_entry_lines (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          journal_entry_id INTEGER NOT NULL REFERENCES journal_entries(id) ON DELETE CASCADE,
          account_id INTEGER NOT NULL REFERENCES accounts(id),
          debit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (debit_paisa >= 0),
          credit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_paisa >= 0),
          description TEXT,
          CHECK (debit_paisa > 0 OR credit_paisa > 0),
          CHECK (NOT (debit_paisa > 0 AND credit_paisa > 0))
        );

        -- ==========================================
        -- PEOPLE TABLES (CUSTOMERS, VENDORS, STAFF)
        -- ==========================================
        CREATE TABLE IF NOT EXISTS customers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          phone TEXT DEFAULT '',
          cnic TEXT DEFAULT '',
          address TEXT DEFAULT '',
          photo_path TEXT,
          opening_balance_paisa INTEGER NOT NULL DEFAULT 0,
          opening_balance_type TEXT NOT NULL DEFAULT 'due' CHECK (opening_balance_type IN ('due', 'advance')),
          notes TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS vendors (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          phone TEXT DEFAULT '',
          cnic TEXT DEFAULT '',
          address TEXT DEFAULT '',
          photo_path TEXT,
          opening_balance_paisa INTEGER NOT NULL DEFAULT 0,
          opening_balance_type TEXT NOT NULL DEFAULT 'payable' CHECK (opening_balance_type IN ('payable', 'advance')),
          notes TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS staff_types (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS staff (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          code TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          father_name TEXT DEFAULT '',
          cnic TEXT DEFAULT '',
          phone TEXT DEFAULT '',
          address TEXT DEFAULT '',
          photo_path TEXT,
          cnic_photo_path TEXT,
          staff_type_id INTEGER REFERENCES staff_types(id),
          designation TEXT NOT NULL DEFAULT 'Staff',
          monthly_salary_paisa INTEGER NOT NULL DEFAULT 0,
          joining_date TEXT NOT NULL,
          duty_timing TEXT DEFAULT '09:00 AM - 06:00 PM',
          notes TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'inactive', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ==========================================
        -- PRODUCTS & INVENTORY TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS item_categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          description TEXT DEFAULT '',
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS units (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          short_name TEXT NOT NULL,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sku TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          category_id INTEGER REFERENCES item_categories(id),
          unit_id INTEGER REFERENCES units(id),
          unit_name TEXT NOT NULL DEFAULT 'Piece',
          description TEXT DEFAULT '',
          purchase_price_paisa INTEGER NOT NULL DEFAULT 0,
          sale_price_paisa INTEGER NOT NULL DEFAULT 0,
          avg_cost_paisa INTEGER NOT NULL DEFAULT 0,
          opening_stock_milli INTEGER NOT NULL DEFAULT 0,
          current_stock_milli INTEGER NOT NULL DEFAULT 0,
          low_stock_limit_milli INTEGER NOT NULL DEFAULT 5000,
          barcode TEXT DEFAULT '',
          image_path TEXT,
          synonyms TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS stock_movements (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          item_id INTEGER NOT NULL REFERENCES items(id),
          movement_date TEXT NOT NULL,
          movement_type TEXT NOT NULL CHECK (movement_type IN ('opening', 'purchase', 'sale', 'sale_return', 'purchase_return', 'damage', 'adjustment_in', 'adjustment_out', 'reversal')),
          quantity_milli INTEGER NOT NULL,
          unit_cost_paisa INTEGER NOT NULL DEFAULT 0,
          total_cost_paisa INTEGER NOT NULL DEFAULT 0,
          stock_after_milli INTEGER NOT NULL,
          reference_type TEXT NOT NULL,
          reference_id INTEGER,
          reference_no TEXT,
          party_name TEXT DEFAULT '',
          notes TEXT DEFAULT '',
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS stock_adjustments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          adjustment_no TEXT NOT NULL UNIQUE,
          item_id INTEGER NOT NULL REFERENCES items(id),
          adjustment_date TEXT NOT NULL,
          adjustment_type TEXT NOT NULL CHECK (adjustment_type IN ('increase', 'decrease', 'damage')),
          quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
          unit_cost_paisa INTEGER NOT NULL DEFAULT 0,
          reason TEXT NOT NULL,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ==========================================
        -- CASH & BANK TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS cash_accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          opening_balance_paisa INTEGER NOT NULL DEFAULT 0,
          is_default INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS cash_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          tx_no TEXT NOT NULL UNIQUE,
          cash_account_id INTEGER NOT NULL REFERENCES cash_accounts(id),
          tx_date TEXT NOT NULL,
          tx_type TEXT NOT NULL CHECK (tx_type IN ('opening', 'receipt', 'payment', 'sale', 'purchase', 'expense', 'salary', 'transfer_in', 'transfer_out', 'reversal')),
          amount_paisa INTEGER NOT NULL CHECK (amount_paisa >= 0),
          direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
          party_type TEXT,
          party_id INTEGER,
          party_name TEXT DEFAULT '',
          reference_type TEXT NOT NULL,
          reference_id INTEGER,
          reference_no TEXT,
          description TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          is_reversed INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS bank_accounts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          bank_name TEXT NOT NULL,
          account_title TEXT NOT NULL,
          account_number TEXT NOT NULL UNIQUE,
          branch TEXT DEFAULT '',
          account_type TEXT NOT NULL DEFAULT 'Current',
          opening_balance_paisa INTEGER NOT NULL DEFAULT 0,
          notes TEXT DEFAULT '',
          status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS bank_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          tx_no TEXT NOT NULL UNIQUE,
          bank_account_id INTEGER NOT NULL REFERENCES bank_accounts(id),
          tx_date TEXT NOT NULL,
          tx_type TEXT NOT NULL CHECK (tx_type IN ('opening', 'receipt', 'payment', 'sale', 'purchase', 'expense', 'salary', 'transfer_in', 'transfer_out', 'reversal')),
          amount_paisa INTEGER NOT NULL CHECK (amount_paisa >= 0),
          direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
          party_type TEXT,
          party_id INTEGER,
          party_name TEXT DEFAULT '',
          reference_type TEXT NOT NULL,
          reference_id INTEGER,
          reference_no TEXT,
          description TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          is_reversed INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS account_transfers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          transfer_no TEXT NOT NULL UNIQUE,
          transfer_date TEXT NOT NULL,
          from_type TEXT NOT NULL CHECK (from_type IN ('cash', 'bank')),
          from_account_id INTEGER NOT NULL,
          to_type TEXT NOT NULL CHECK (to_type IN ('cash', 'bank')),
          to_account_id INTEGER NOT NULL,
          amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
          reference_no TEXT DEFAULT '',
          description TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ==========================================
        -- SALES TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS sales (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          invoice_no TEXT NOT NULL UNIQUE,
          sale_date TEXT NOT NULL,
          customer_id INTEGER NOT NULL REFERENCES customers(id),
          subtotal_paisa INTEGER NOT NULL DEFAULT 0,
          discount_paisa INTEGER NOT NULL DEFAULT 0,
          freight_paisa INTEGER NOT NULL DEFAULT 0,
          rent_paisa INTEGER NOT NULL DEFAULT 0,
          diesel_paisa INTEGER NOT NULL DEFAULT 0,
          other_charges_paisa INTEGER NOT NULL DEFAULT 0,
          grand_total_paisa INTEGER NOT NULL DEFAULT 0,
          paid_paisa INTEGER NOT NULL DEFAULT 0,
          due_paisa INTEGER NOT NULL DEFAULT 0,
          cogs_paisa INTEGER NOT NULL DEFAULT 0,
          payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('paid', 'partial', 'unpaid', 'cancelled')),
          delivery_status TEXT NOT NULL DEFAULT 'delivered' CHECK (delivery_status IN ('pending', 'dispatched', 'delivered', 'cancelled')),
          vehicle_no TEXT DEFAULT '',
          vehicle_type TEXT DEFAULT '',
          driver_name TEXT DEFAULT '',
          notes TEXT DEFAULT '',
          source TEXT NOT NULL DEFAULT 'manual_pos' CHECK (source IN ('manual_pos', 'voice_pos')),
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          is_cancelled INTEGER NOT NULL DEFAULT 0,
          cancel_reason TEXT,
          cancelled_at TEXT,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS sale_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
          item_id INTEGER NOT NULL REFERENCES items(id),
          item_name TEXT NOT NULL,
          unit_name TEXT NOT NULL,
          quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
          rate_paisa INTEGER NOT NULL CHECK (rate_paisa >= 0),
          discount_paisa INTEGER NOT NULL DEFAULT 0,
          line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
          cost_unit_paisa INTEGER NOT NULL DEFAULT 0,
          cost_total_paisa INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS sale_payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sale_id INTEGER NOT NULL REFERENCES sales(id) ON DELETE CASCADE,
          payment_date TEXT NOT NULL,
          method TEXT NOT NULL CHECK (method IN ('cash', 'bank', 'advance')),
          account_id INTEGER,
          amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
          reference_no TEXT DEFAULT '',
          notes TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS sales_returns (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          return_no TEXT NOT NULL UNIQUE,
          sale_id INTEGER NOT NULL REFERENCES sales(id),
          customer_id INTEGER NOT NULL REFERENCES customers(id),
          return_date TEXT NOT NULL,
          total_amount_paisa INTEGER NOT NULL DEFAULT 0,
          refund_method TEXT NOT NULL DEFAULT 'ledger' CHECK (refund_method IN ('ledger', 'cash', 'bank')),
          account_id INTEGER,
          reason TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS sales_return_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          sales_return_id INTEGER NOT NULL REFERENCES sales_returns(id) ON DELETE CASCADE,
          item_id INTEGER NOT NULL REFERENCES items(id),
          quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
          rate_paisa INTEGER NOT NULL CHECK (rate_paisa >= 0),
          line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0),
          cost_unit_paisa INTEGER NOT NULL DEFAULT 0,
          cost_total_paisa INTEGER NOT NULL DEFAULT 0
        );

        -- ==========================================
        -- PURCHASES TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS purchases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          purchase_no TEXT NOT NULL UNIQUE,
          purchase_date TEXT NOT NULL,
          vendor_id INTEGER NOT NULL REFERENCES vendors(id),
          vendor_invoice_no TEXT DEFAULT '',
          subtotal_paisa INTEGER NOT NULL DEFAULT 0,
          discount_paisa INTEGER NOT NULL DEFAULT 0,
          freight_paisa INTEGER NOT NULL DEFAULT 0,
          other_charges_paisa INTEGER NOT NULL DEFAULT 0,
          grand_total_paisa INTEGER NOT NULL DEFAULT 0,
          paid_paisa INTEGER NOT NULL DEFAULT 0,
          due_paisa INTEGER NOT NULL DEFAULT 0,
          payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('paid', 'partial', 'unpaid', 'cancelled')),
          notes TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          is_cancelled INTEGER NOT NULL DEFAULT 0,
          cancel_reason TEXT,
          cancelled_at TEXT,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS purchase_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
          item_id INTEGER NOT NULL REFERENCES items(id),
          item_name TEXT NOT NULL,
          unit_name TEXT NOT NULL,
          quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
          rate_paisa INTEGER NOT NULL CHECK (rate_paisa >= 0),
          discount_paisa INTEGER NOT NULL DEFAULT 0,
          line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0)
        );

        CREATE TABLE IF NOT EXISTS purchase_payments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
          payment_date TEXT NOT NULL,
          method TEXT NOT NULL CHECK (method IN ('cash', 'bank', 'advance')),
          account_id INTEGER,
          amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
          reference_no TEXT DEFAULT '',
          notes TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS purchase_returns (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          return_no TEXT NOT NULL UNIQUE,
          purchase_id INTEGER NOT NULL REFERENCES purchases(id),
          vendor_id INTEGER NOT NULL REFERENCES vendors(id),
          return_date TEXT NOT NULL,
          total_amount_paisa INTEGER NOT NULL DEFAULT 0,
          reason TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS purchase_return_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          purchase_return_id INTEGER NOT NULL REFERENCES purchase_returns(id) ON DELETE CASCADE,
          item_id INTEGER NOT NULL REFERENCES items(id),
          quantity_milli INTEGER NOT NULL CHECK (quantity_milli > 0),
          rate_paisa INTEGER NOT NULL CHECK (rate_paisa >= 0),
          line_total_paisa INTEGER NOT NULL CHECK (line_total_paisa >= 0)
        );

        -- ==========================================
        -- SUBLEDGER TABLES (CUSTOMER & VENDOR)
        -- ==========================================
        CREATE TABLE IF NOT EXISTS customer_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          tx_no TEXT NOT NULL UNIQUE,
          customer_id INTEGER NOT NULL REFERENCES customers(id),
          tx_date TEXT NOT NULL,
          tx_type TEXT NOT NULL CHECK (tx_type IN ('opening', 'sale', 'receipt', 'return', 'adjustment', 'reversal')),
          debit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (debit_paisa >= 0),
          credit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_paisa >= 0),
          reference_type TEXT NOT NULL,
          reference_id INTEGER,
          reference_no TEXT,
          description TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          is_reversed INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS vendor_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          tx_no TEXT NOT NULL UNIQUE,
          vendor_id INTEGER NOT NULL REFERENCES vendors(id),
          tx_date TEXT NOT NULL,
          tx_type TEXT NOT NULL CHECK (tx_type IN ('opening', 'purchase', 'payment', 'return', 'adjustment', 'reversal')),
          debit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (debit_paisa >= 0),
          credit_paisa INTEGER NOT NULL DEFAULT 0 CHECK (credit_paisa >= 0),
          reference_type TEXT NOT NULL,
          reference_id INTEGER,
          reference_no TEXT,
          description TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          is_reversed INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ==========================================
        -- EXPENSES TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS expense_categories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          is_system INTEGER NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS expenses (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          expense_no TEXT NOT NULL UNIQUE,
          category_id INTEGER NOT NULL REFERENCES expense_categories(id),
          category_name TEXT NOT NULL,
          expense_date TEXT NOT NULL,
          amount_paisa INTEGER NOT NULL CHECK (amount_paisa > 0),
          payment_method TEXT NOT NULL CHECK (payment_method IN ('cash', 'bank')),
          account_id INTEGER NOT NULL,
          reference_no TEXT DEFAULT '',
          description TEXT DEFAULT '',
          attachment_path TEXT,
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          is_reversed INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ==========================================
        -- EMPLOYEES, ATTENDANCE & PAYROLL TABLES
        -- ==========================================
        CREATE TABLE IF NOT EXISTS staff_attendance (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          staff_id INTEGER NOT NULL REFERENCES staff(id),
          attendance_date TEXT NOT NULL,
          status TEXT NOT NULL CHECK (status IN ('present', 'absent', 'half_day', 'leave', 'holiday')),
          notes TEXT DEFAULT '',
          marked_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          updated_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (staff_id, attendance_date)
        );

        CREATE TABLE IF NOT EXISTS payroll_periods (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          period_key TEXT NOT NULL UNIQUE,
          month INTEGER NOT NULL CHECK (month BETWEEN 1 AND 12),
          year INTEGER NOT NULL,
          total_days INTEGER NOT NULL DEFAULT 30,
          status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        CREATE TABLE IF NOT EXISTS payroll_records (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          payroll_no TEXT NOT NULL UNIQUE,
          payroll_period_id INTEGER NOT NULL REFERENCES payroll_periods(id),
          staff_id INTEGER NOT NULL REFERENCES staff(id),
          basic_salary_paisa INTEGER NOT NULL DEFAULT 0,
          days_worked REAL NOT NULL DEFAULT 0,
          attendance_deduction_paisa INTEGER NOT NULL DEFAULT 0,
          advance_deduction_paisa INTEGER NOT NULL DEFAULT 0,
          other_deduction_paisa INTEGER NOT NULL DEFAULT 0,
          bonus_paisa INTEGER NOT NULL DEFAULT 0,
          net_salary_paisa INTEGER NOT NULL DEFAULT 0,
          paid_paisa INTEGER NOT NULL DEFAULT 0,
          remaining_paisa INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'unpaid' CHECK (status IN ('paid', 'partial', 'unpaid')),
          notes TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now')),
          UNIQUE (payroll_period_id, staff_id)
        );

        CREATE TABLE IF NOT EXISTS staff_salary_transactions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          tx_no TEXT NOT NULL UNIQUE,
          staff_id INTEGER NOT NULL REFERENCES staff(id),
          tx_date TEXT NOT NULL,
          tx_type TEXT NOT NULL CHECK (tx_type IN ('salary_accrual', 'advance', 'payment', 'deduction', 'bonus', 'reversal')),
          debit_paisa INTEGER NOT NULL DEFAULT 0,
          credit_paisa INTEGER NOT NULL DEFAULT 0,
          payment_method TEXT CHECK (payment_method IN ('cash', 'bank', NULL)),
          account_id INTEGER,
          reference_no TEXT DEFAULT '',
          description TEXT DEFAULT '',
          journal_entry_id INTEGER REFERENCES journal_entries(id),
          created_by INTEGER REFERENCES users(id),
          created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );

        -- ==========================================
        -- PERFORMANCE INDEXES
        -- ==========================================
        CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date);
        CREATE INDEX IF NOT EXISTS idx_sales_customer ON sales(customer_id);
        CREATE INDEX IF NOT EXISTS idx_sales_invoice ON sales(invoice_no);
        CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
        CREATE INDEX IF NOT EXISTS idx_sale_items_item ON sale_items(item_id);

        CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date);
        CREATE INDEX IF NOT EXISTS idx_purchases_vendor ON purchases(vendor_id);
        CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
        CREATE INDEX IF NOT EXISTS idx_purchase_items_item ON purchase_items(item_id);

        CREATE INDEX IF NOT EXISTS idx_cust_tx_customer ON customer_transactions(customer_id, tx_date);
        CREATE INDEX IF NOT EXISTS idx_cust_tx_ref ON customer_transactions(reference_no);
        CREATE INDEX IF NOT EXISTS idx_vend_tx_vendor ON vendor_transactions(vendor_id, tx_date);
        CREATE INDEX IF NOT EXISTS idx_vend_tx_ref ON vendor_transactions(reference_no);

        CREATE INDEX IF NOT EXISTS idx_stock_mov_item ON stock_movements(item_id, movement_date);
        CREATE INDEX IF NOT EXISTS idx_stock_mov_date ON stock_movements(movement_date);

        CREATE INDEX IF NOT EXISTS idx_cash_tx_acc ON cash_transactions(cash_account_id, tx_date);
        CREATE INDEX IF NOT EXISTS idx_bank_tx_acc ON bank_transactions(bank_account_id, tx_date);

        CREATE INDEX IF NOT EXISTS idx_journal_date ON journal_entries(entry_date);
        CREATE INDEX IF NOT EXISTS idx_journal_ref ON journal_entries(reference_type, reference_id);
        CREATE INDEX IF NOT EXISTS idx_journal_lines_entry ON journal_entry_lines(journal_entry_id);
        CREATE INDEX IF NOT EXISTS idx_journal_lines_account ON journal_entry_lines(account_id);

        CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
        CREATE INDEX IF NOT EXISTS idx_attendance_date ON staff_attendance(attendance_date);
        CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at);
      `);

      // Seed Default Company Settings
      db.prepare(`
        INSERT OR IGNORE INTO company_settings (id, company_name, currency, invoice_prefix, purchase_prefix)
        VALUES (1, 'Al-Madina Traders & Builders', 'PKR', 'INV', 'PUR')
      `).run();

      // Seed Roles
      const insertRole = db.prepare(`INSERT OR IGNORE INTO roles (name, description, is_system) VALUES (?, ?, 1)`);
      insertRole.run('Admin', 'Full system access including settings, users, and backups');
      insertRole.run('Manager', 'Manage sales, purchases, inventory, finance, staff, and reports');
      insertRole.run('Cashier', 'POS sales, customer lookup, and basic cash receipts');

      // Seed Permissions
      const perms = [
        ['sales.view', 'Sales', 'View sales and invoices'],
        ['sales.create', 'Sales', 'Create POS and manual sales'],
        ['sales.cancel', 'Sales', 'Cancel or return sales'],
        ['purchases.view', 'Purchases', 'View purchases'],
        ['purchases.create', 'Purchases', 'Create purchases'],
        ['customers.manage', 'People', 'Create and edit customers'],
        ['vendors.manage', 'People', 'Create and edit vendors'],
        ['inventory.manage', 'Inventory', 'Manage items, categories, and stock adjustments'],
        ['finance.manage', 'Finance', 'Manage cash, banks, receipts, payments, transfers, expenses'],
        ['staff.manage', 'Staff', 'Manage staff, attendance, and payroll'],
        ['reports.view', 'Reports', 'View financial and business reports'],
        ['settings.manage', 'Settings', 'Manage company settings and users'],
        ['backup.manage', 'System', 'Create and restore database backups'],
      ];
      const insertPerm = db.prepare(`INSERT OR IGNORE INTO permissions (code, module, description) VALUES (?, ?, ?)`);
      for (const [code, mod, desc] of perms) {
        insertPerm.run(code, mod, desc);
      }

      // Assign permissions to roles
      const adminRole = db.prepare(`SELECT id FROM roles WHERE name = 'Admin'`).get() as { id: number };
      const managerRole = db.prepare(`SELECT id FROM roles WHERE name = 'Manager'`).get() as { id: number };
      const cashierRole = db.prepare(`SELECT id FROM roles WHERE name = 'Cashier'`).get() as { id: number };
      const allPerms = db.prepare(`SELECT id, code FROM permissions`).all() as { id: number; code: string }[];
      const assignRolePerm = db.prepare(`INSERT OR IGNORE INTO role_permissions (role_id, permission_id) VALUES (?, ?)`);

      for (const p of allPerms) {
        assignRolePerm.run(adminRole.id, p.id);
        if (!['settings.manage', 'backup.manage'].includes(p.code)) {
          assignRolePerm.run(managerRole.id, p.id);
        }
        if (['sales.view', 'sales.create', 'customers.manage'].includes(p.code)) {
          assignRolePerm.run(cashierRole.id, p.id);
        }
      }

      // Seed Default Admin User (admin / admin123)
      const adminExists = db.prepare(`SELECT id FROM users WHERE username = 'admin'`).get();
      if (!adminExists) {
        db.prepare(`
          INSERT INTO users (username, full_name, password_hash, role_id, is_active)
          VALUES ('admin', 'System Administrator', ?, ?, 1)
        `).run(hashPassword('admin123'), adminRole.id);
      }

      // Seed Chart of Accounts
      const accounts = [
        ['1001', 'Cash in Hand', 'asset'],
        ['1002', 'Bank Accounts', 'asset'],
        ['1100', 'Accounts Receivable', 'asset'],
        ['1200', 'Inventory', 'asset'],
        ['2001', 'Accounts Payable', 'liability'],
        ['2200', 'Salaries Payable', 'liability'],
        ['3001', 'Opening Balance Equity', 'equity'],
        ['4001', 'Sales Revenue', 'revenue'],
        ['4002', 'Sales Returns & Allowances', 'revenue'],
        ['4003', 'Freight & Other Billed Charges', 'revenue'],
        ['5001', 'Cost of Goods Sold', 'expense'],
        ['5100', 'Operating Expenses', 'expense'],
        ['5200', 'Payroll Expense', 'expense'],
        ['5300', 'Inventory Shrinkage & Damage', 'expense'],
      ];
      const insertAcc = db.prepare(`INSERT OR IGNORE INTO accounts (code, name, account_type, is_system) VALUES (?, ?, ?, 1)`);
      for (const [code, name, type] of accounts) {
        insertAcc.run(code, name, type);
      }

      // Seed Default Cash Account
      db.prepare(`INSERT OR IGNORE INTO cash_accounts (id, name, opening_balance_paisa, is_default) VALUES (1, 'Main Cash Drawer', 0, 1)`).run();

      // Seed Units
      const units = [
        ['Ton', 'Ton'],
        ['Bag', 'Bag'],
        ['KG', 'KG'],
        ['Gram', 'g'],
        ['Piece', 'Pcs'],
        ['Litre', 'Ltr'],
        ['Meter', 'm'],
        ['Feet', 'ft'],
        ['Box', 'Box'],
      ];
      const insertUnit = db.prepare(`INSERT OR IGNORE INTO units (name, short_name) VALUES (?, ?)`);
      for (const [name, shortName] of units) {
        insertUnit.run(name, shortName);
      }

      // Seed Default Item Category
      db.prepare(`INSERT OR IGNORE INTO item_categories (name, description) VALUES ('General', 'General items')`).run();
      db.prepare(`INSERT OR IGNORE INTO item_categories (name, description) VALUES ('Building Material', 'Cement, Sand, Crush, Steel')`).run();

      // Seed Expense Categories
      const expCats = ['Transport', 'Fuel', 'Rent', 'Electricity', 'Salary', 'Repair', 'Food', 'Office', 'Other'];
      const insertExpCat = db.prepare(`INSERT OR IGNORE INTO expense_categories (name, is_system) VALUES (?, 1)`);
      for (const cat of expCats) {
        insertExpCat.run(cat);
      }

      // Seed Staff Types
      const staffTypes = ['Driver', 'Cooker', 'Helper', 'Manager', 'Cashier', 'Rider', 'Labour', 'Other'];
      const insertStaffType = db.prepare(`INSERT OR IGNORE INTO staff_types (name) VALUES (?)`);
      for (const st of staffTypes) {
        insertStaffType.run(st);
      }
    },
  },
  {
    version: 2,
    name: 'voice_synonyms_and_indexes',
    up: (db) => {
      const custCols = (db.prepare(`PRAGMA table_info(customers)`).all() as Array<{ name: string }>).map((c) => c.name);
      if (!custCols.includes('synonyms')) {
        db.exec(`ALTER TABLE customers ADD COLUMN synonyms TEXT DEFAULT '';`);
      }
      const vendCols = (db.prepare(`PRAGMA table_info(vendors)`).all() as Array<{ name: string }>).map((c) => c.name);
      if (!vendCols.includes('synonyms')) {
        db.exec(`ALTER TABLE vendors ADD COLUMN synonyms TEXT DEFAULT '';`);
      }
      db.exec(`
        CREATE INDEX IF NOT EXISTS idx_items_name ON items(name);
        CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
        CREATE INDEX IF NOT EXISTS idx_vendors_name ON vendors(name);
      `);
    },
  },
];

export function runMigrations(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS database_migrations (
      version INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied = new Set(
    (db.prepare(`SELECT version FROM database_migrations`).all() as { version: number }[]).map((r) => r.version)
  );

  for (const m of migrations) {
    if (!applied.has(m.version)) {
      const tx = db.transaction(() => {
        m.up(db);
        db.prepare(`INSERT INTO database_migrations (version, name) VALUES (?, ?)`).run(m.version, m.name);
      });
      tx();
    }
  }
}
