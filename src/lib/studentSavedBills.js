import { billingPeriod, billingPeriodLabel } from './billingPeriod.js';
import { preparedInvoice } from './billingChecks.js';

// Invoice snapshots, never class rates, are authoritative after a bill is posted.
export function studentSavedBills(bills, student, period) {
  if (!student) return [];
  const ids = [student.id, student.studentId, student.studentUuid].filter(Boolean).map(String);
  const label = billingPeriodLabel(period);
  return bills.filter(bill => ids.includes(String(bill.studentUuid || bill.student_uuid || bill.studentId || bill.student_id)) &&
    billingPeriodLabel(billingPeriod(bill)) === label &&
    preparedInvoice(bill));
}

// Use posted charges for billed students and the compulsory quote for unbilled students.
export function studentBillAmount(bills, student, period, compulsoryAmount = 0) {
  const saved = studentSavedBills(bills, student, period);
  return saved.length
    ? saved.reduce((sum, bill) => sum + Number(bill.billedAmount ?? bill.billed_amount ?? 0), 0)
    : Number(compulsoryAmount);
}
