import type Database from 'better-sqlite3';
import { ACCOUNT_CODES, postJournalEntry } from '@/lib/accounting/engine';
import { nextSequence } from '@/lib/accounting/sequences';
import { logAudit } from '@/lib/accounting/audit';

export function createStaff(
  db: Database.Database,
  input: {
    name: string;
    fatherName?: string;
    cnic?: string;
    phone?: string;
    address?: string;
    staffTypeId?: number | null;
    designation: string;
    monthlySalaryPaisa: number;
    joiningDate: string;
    dutyTiming?: string;
    notes?: string;
    userId?: number | null;
    username?: string;
  }
) {
  const tx = db.transaction(() => {
    const code = nextSequence(db, 'STF', 'STF', 4);
    const res = db
      .prepare(
        `INSERT INTO staff (
          code, name, father_name, cnic, phone, address, staff_type_id,
          designation, monthly_salary_paisa, joining_date, duty_timing, notes
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        code,
        input.name.trim(),
        input.fatherName ?? '',
        input.cnic ?? '',
        input.phone ?? '',
        input.address ?? '',
        input.staffTypeId ?? null,
        input.designation.trim(),
        Math.max(0, input.monthlySalaryPaisa),
        input.joiningDate,
        input.dutyTiming ?? '09:00 AM - 06:00 PM',
        input.notes ?? ''
      );

    const staffId = Number(res.lastInsertRowid);
    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'staff',
      recordId: staffId,
      referenceNo: code,
      newValue: { name: input.name, designation: input.designation, monthlySalaryPaisa: input.monthlySalaryPaisa },
    });

    return db.prepare(`SELECT * FROM staff WHERE id = ?`).get(staffId);
  });

  return tx();
}

export function markAttendance(
  db: Database.Database,
  input: {
    staffId: number;
    attendanceDate: string;
    status: 'present' | 'absent' | 'half_day' | 'leave' | 'holiday';
    notes?: string;
    allowOverwrite?: boolean;
    userId?: number | null;
    username?: string;
  }
) {
  const tx = db.transaction(() => {
    const existing = db
      .prepare(`SELECT id, status FROM staff_attendance WHERE staff_id = ? AND attendance_date = ?`)
      .get(input.staffId, input.attendanceDate) as { id: number; status: string } | undefined;

    if (existing && !input.allowOverwrite) {
      throw new Error(`Attendance already marked for this staff member on ${input.attendanceDate}`);
    }

    if (existing) {
      db.prepare(
        `UPDATE staff_attendance SET status = ?, notes = ?, marked_by = ?, updated_at = datetime('now') WHERE id = ?`
      ).run(input.status, input.notes ?? '', input.userId ?? null, existing.id);

      logAudit(db, {
        userId: input.userId,
        username: input.username,
        action: 'UPDATE',
        recordType: 'staff_attendance',
        recordId: existing.id,
        previousValue: { status: existing.status },
        newValue: { status: input.status, date: input.attendanceDate },
      });
      return existing.id;
    }

    const res = db
      .prepare(
        `INSERT INTO staff_attendance (staff_id, attendance_date, status, notes, marked_by)
         VALUES (?, ?, ?, ?, ?)`
      )
      .run(input.staffId, input.attendanceDate, input.status, input.notes ?? '', input.userId ?? null);

    return Number(res.lastInsertRowid);
  });

  return tx();
}

export function giveStaffAdvance(
  db: Database.Database,
  input: {
    staffId: number;
    txDate: string;
    amountPaisa: number;
    paymentMethod: 'cash' | 'bank';
    accountId: number;
    referenceNo?: string;
    description?: string;
    userId?: number | null;
    username?: string;
  }
) {
  if (input.amountPaisa <= 0) throw new Error('Advance amount must be greater than zero');

  const tx = db.transaction(() => {
    const member = db.prepare(`SELECT id, name FROM staff WHERE id = ?`).get(input.staffId) as
      | { id: number; name: string }
      | undefined;
    if (!member) throw new Error('Staff member not found');

    const txNo = nextSequence(db, 'SAL', 'SAL');
    const desc = input.description?.trim() || `Salary advance to ${member.name}`;

    const jeId = postJournalEntry(db, {
      entryDate: input.txDate,
      referenceType: 'staff_advance',
      referenceNo: txNo,
      description: desc,
      createdBy: input.userId,
      lines: [
        { accountCode: ACCOUNT_CODES.SALARIES_PAYABLE, debitPaisa: input.amountPaisa, description: desc },
        {
          accountCode: input.paymentMethod === 'cash' ? ACCOUNT_CODES.CASH : ACCOUNT_CODES.BANK,
          creditPaisa: input.amountPaisa,
          description: desc,
        },
      ],
    });

    db.prepare(
      `INSERT INTO staff_salary_transactions (
        tx_no, staff_id, tx_date, tx_type, debit_paisa, credit_paisa,
        payment_method, account_id, reference_no, description, journal_entry_id, created_by
      ) VALUES (?, ?, ?, 'advance', ?, 0, ?, ?, ?, ?, ?, ?)`
    ).run(
      txNo,
      member.id,
      input.txDate,
      input.amountPaisa,
      input.paymentMethod,
      input.accountId,
      input.referenceNo || txNo,
      desc,
      jeId,
      input.userId ?? null
    );

    if (input.paymentMethod === 'cash') {
      const cshNo = nextSequence(db, 'CSH', 'CSH');
      db.prepare(
        `INSERT INTO cash_transactions (
          tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'salary', ?, 'out', 'staff', ?, ?, 'staff_advance', ?, ?, ?, ?)`
      ).run(cshNo, input.accountId, input.txDate, input.amountPaisa, member.id, member.name, txNo, desc, jeId, input.userId ?? null);
    } else {
      const bnkNo = nextSequence(db, 'BNK', 'BNK');
      db.prepare(
        `INSERT INTO bank_transactions (
          tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
          party_type, party_id, party_name, reference_type, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'salary', ?, 'out', 'staff', ?, ?, 'staff_advance', ?, ?, ?, ?)`
      ).run(bnkNo, input.accountId, input.txDate, input.amountPaisa, member.id, member.name, txNo, desc, jeId, input.userId ?? null);
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'staff_advance',
      referenceNo: txNo,
      newValue: { staffId: member.id, amountPaisa: input.amountPaisa },
    });

    return { txNo };
  });

  return tx();
}

export function generateAndPayPayroll(
  db: Database.Database,
  input: {
    staffId: number;
    month: number;
    year: number;
    payDate: string;
    daysWorked?: number;
    attendanceDeductionPaisa?: number;
    advanceDeductionPaisa?: number;
    otherDeductionPaisa?: number;
    bonusPaisa?: number;
    paidPaisa: number;
    paymentMethod: 'cash' | 'bank';
    accountId: number;
    notes?: string;
    userId?: number | null;
    username?: string;
  }
) {
  const tx = db.transaction(() => {
    const member = db.prepare(`SELECT * FROM staff WHERE id = ?`).get(input.staffId) as
      | { id: number; name: string; monthly_salary_paisa: number }
      | undefined;
    if (!member) throw new Error('Staff member not found');

    const periodKey = `${input.year}-${String(input.month).padStart(2, '0')}`;
    let period = db.prepare(`SELECT * FROM payroll_periods WHERE period_key = ?`).get(periodKey) as
      | { id: number; total_days: number }
      | undefined;

    if (!period) {
      const daysInMonth = new Date(input.year, input.month, 0).getDate();
      const pRes = db
        .prepare(`INSERT INTO payroll_periods (period_key, month, year, total_days) VALUES (?, ?, ?, ?)`)
        .run(periodKey, input.month, input.year, daysInMonth);
      period = { id: Number(pRes.lastInsertRowid), total_days: daysInMonth };
    }

    const existing = db
      .prepare(`SELECT id FROM payroll_records WHERE payroll_period_id = ? AND staff_id = ?`)
      .get(period.id, member.id);
    if (existing) {
      throw new Error(`Payroll already generated for ${member.name} for ${periodKey}`);
    }

    const attDed = Math.max(0, input.attendanceDeductionPaisa ?? 0);
    const advDed = Math.max(0, input.advanceDeductionPaisa ?? 0);
    const othDed = Math.max(0, input.otherDeductionPaisa ?? 0);
    const bonus = Math.max(0, input.bonusPaisa ?? 0);

    const grossEarned = Math.max(0, member.monthly_salary_paisa - attDed - othDed + bonus);
    const netPayable = Math.max(0, grossEarned - advDed);
    const paid = Math.max(0, input.paidPaisa);
    if (paid > netPayable) {
      throw new Error('Paid salary cannot exceed net payable salary');
    }

    const remaining = netPayable - paid;
    const status = remaining === 0 ? 'paid' : paid > 0 ? 'partial' : 'unpaid';
    const payrollNo = nextSequence(db, 'PAY', 'PAY');

    const lines: Array<{ accountCode: string; debitPaisa?: number; creditPaisa?: number; description?: string }> = [];
    if (grossEarned > 0) {
      lines.push({
        accountCode: ACCOUNT_CODES.PAYROLL_EXPENSE,
        debitPaisa: grossEarned,
        description: `Payroll ${periodKey} - ${member.name}`,
      });
      lines.push({
        accountCode: ACCOUNT_CODES.SALARIES_PAYABLE,
        creditPaisa: grossEarned,
        description: `Salary accrued ${periodKey} - ${member.name}`,
      });
    }
    if (paid > 0) {
      lines.push({
        accountCode: ACCOUNT_CODES.SALARIES_PAYABLE,
        debitPaisa: paid,
        description: `Salary paid ${payrollNo}`,
      });
      lines.push({
        accountCode: input.paymentMethod === 'cash' ? ACCOUNT_CODES.CASH : ACCOUNT_CODES.BANK,
        creditPaisa: paid,
        description: `Salary paid ${payrollNo}`,
      });
    }

    const jeId =
      lines.length > 0
        ? postJournalEntry(db, {
            entryDate: input.payDate,
            referenceType: 'payroll',
            referenceNo: payrollNo,
            description: `Payroll ${periodKey} for ${member.name}`,
            createdBy: input.userId,
            lines,
          })
        : null;

    const prRes = db
      .prepare(
        `INSERT INTO payroll_records (
          payroll_no, payroll_period_id, staff_id, basic_salary_paisa, days_worked,
          attendance_deduction_paisa, advance_deduction_paisa, other_deduction_paisa,
          bonus_paisa, net_salary_paisa, paid_paisa, remaining_paisa, status, notes, journal_entry_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        payrollNo,
        period.id,
        member.id,
        member.monthly_salary_paisa,
        input.daysWorked ?? period.total_days,
        attDed,
        advDed,
        othDed,
        bonus,
        netPayable,
        paid,
        remaining,
        status,
        input.notes ?? '',
        jeId,
        input.userId ?? null
      );

    const payrollId = Number(prRes.lastInsertRowid);

    // Staff ledger accrual & payment
    if (grossEarned > 0) {
      const stxNo = nextSequence(db, 'SAL', 'SAL');
      db.prepare(
        `INSERT INTO staff_salary_transactions (
          tx_no, staff_id, tx_date, tx_type, debit_paisa, credit_paisa,
          reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'salary_accrual', 0, ?, ?, ?, ?, ?)`
      ).run(stxNo, member.id, input.payDate, grossEarned, payrollNo, `Salary ${periodKey}`, jeId, input.userId ?? null);
    }

    if (paid > 0) {
      const stxNo = nextSequence(db, 'SAL', 'SAL');
      db.prepare(
        `INSERT INTO staff_salary_transactions (
          tx_no, staff_id, tx_date, tx_type, debit_paisa, credit_paisa,
          payment_method, account_id, reference_no, description, journal_entry_id, created_by
        ) VALUES (?, ?, ?, 'payment', ?, 0, ?, ?, ?, ?, ?, ?)`
      ).run(
        stxNo,
        member.id,
        input.payDate,
        paid,
        input.paymentMethod,
        input.accountId,
        payrollNo,
        `Salary payment ${periodKey}`,
        jeId,
        input.userId ?? null
      );

      if (input.paymentMethod === 'cash') {
        const cshNo = nextSequence(db, 'CSH', 'CSH');
        db.prepare(
          `INSERT INTO cash_transactions (
            tx_no, cash_account_id, tx_date, tx_type, amount_paisa, direction,
            party_type, party_id, party_name, reference_type, reference_id, reference_no,
            description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'salary', ?, 'out', 'staff', ?, ?, 'payroll', ?, ?, ?, ?, ?)`
        ).run(cshNo, input.accountId, input.payDate, paid, member.id, member.name, payrollId, payrollNo, `Salary ${periodKey}`, jeId, input.userId ?? null);
      } else {
        const bnkNo = nextSequence(db, 'BNK', 'BNK');
        db.prepare(
          `INSERT INTO bank_transactions (
            tx_no, bank_account_id, tx_date, tx_type, amount_paisa, direction,
            party_type, party_id, party_name, reference_type, reference_id, reference_no,
            description, journal_entry_id, created_by
          ) VALUES (?, ?, ?, 'salary', ?, 'out', 'staff', ?, ?, 'payroll', ?, ?, ?, ?, ?)`
        ).run(bnkNo, input.accountId, input.payDate, paid, member.id, member.name, payrollId, payrollNo, `Salary ${periodKey}`, jeId, input.userId ?? null);
      }
    }

    logAudit(db, {
      userId: input.userId,
      username: input.username,
      action: 'CREATE',
      recordType: 'payroll',
      recordId: payrollId,
      referenceNo: payrollNo,
      newValue: { staffId: member.id, periodKey, netPayable, paid, remaining },
    });

    return { payrollId, payrollNo, netPayable, paid, remaining };
  });

  return tx();
}
