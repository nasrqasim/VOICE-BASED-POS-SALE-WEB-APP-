/**
 * Dynamic Multi-Module Form Metadata & Accounting Explanation Registry.
 * Mirrors every actual form, field, dropdown option, validation rule,
 * and accounting meaning across the ERP.
 */

export type VoiceFieldType =
  | 'text'
  | 'phone'
  | 'cnic'
  | 'address'
  | 'number'
  | 'currency'
  | 'date'
  | 'select'
  | 'financial_direction'
  | 'textarea'
  | 'checkbox'
  | 'line_items';

export interface VoiceFieldOption {
  value: string;
  label: string;
  aliases: string[];
  accountingExplanation?: string;
}

export interface VoiceFieldSchema {
  key: string;
  label: string;
  domHints: string[];
  type: VoiceFieldType;
  required: boolean;
  promptEn: string;
  explanationEn: string;
  financialExplanation?: string;
  options?: VoiceFieldOption[];
  /** Conditional visibility check against current draft values */
  condition?: (values: Record<string, unknown>) => boolean;
}

export interface VoiceFormSchema {
  formId: string;
  moduleName: string;
  route: string;
  title: string;
  saveActionLabel: string;
  introPrompt: string;
  fields: VoiceFieldSchema[];
}

export const VOICE_FORM_SCHEMAS: Record<string, VoiceFormSchema> = {
  customer_form: {
    formId: 'customer_form',
    moduleName: 'Customers',
    route: '/customers',
    title: 'Add Customer',
    saveActionLabel: 'Save Customer',
    introPrompt:
      'Add New Customer form is open. It has 7 fields: Customer Name, Phone Number, CNIC, Address, Opening Balance amount, Balance Type (Debit Receivable vs Credit Advance), and Notes. I will guide you step by step. First field: Customer Name. Please tell me the customer full name.',
    fields: [
      {
        key: 'name',
        label: 'Customer Name',
        domHints: ['Customer Name', 'e.g. Ali Traders'],
        type: 'text',
        required: true,
        promptEn: 'Customer Name is required. Please tell me the customer full name.',
        explanationEn: 'This is the main account name shown on invoices, receipts, and the customer ledger.',
      },
      {
        key: 'phone',
        label: 'Phone',
        domHints: ['Phone', '0300-1234567'],
        type: 'phone',
        required: false,
        promptEn: 'Next field: Phone Number (optional, format 03xx-xxxxxxx). Tell me the phone number, or say Skip.',
        explanationEn: 'Mobile number used for quick search, receipts, and WhatsApp ledger statements.',
      },
      {
        key: 'cnic',
        label: 'CNIC',
        domHints: ['CNIC', '42101-1234567-1'],
        type: 'cnic',
        required: false,
        promptEn: 'Next field: CNIC Number (optional, 13 digits like 42101-1234567-1). Provide the CNIC, or say Skip.',
        explanationEn: 'National identity card number for customer verification and credit tracking.',
      },
      {
        key: 'address',
        label: 'Address',
        domHints: ['Address', 'Shop / Market / City'],
        type: 'address',
        required: false,
        promptEn: 'Next field: Address (optional). What is the customer shop or city address, or say Skip?',
        explanationEn: 'Customer physical address printed on invoices and A4 statements.',
      },
      {
        key: 'openingBalancePkr',
        label: 'Opening Balance (PKR)',
        domHints: ['Opening Balance'],
        type: 'currency',
        required: false,
        promptEn:
          'Next field: Opening Balance. Opening Balance is the old balance carried forward before today. Enter an amount in rupees (for example 20000 debit or credit), or say Skip for zero.',
        explanationEn: 'Old receivable or advance balance existing before this software record.',
        financialExplanation:
          'In this software accounting: Debit (IN DUE) posts a debit to Accounts Receivable, meaning the customer owes money to your business. Credit (IN ADVANCE) posts a credit to Accounts Receivable, meaning your business owes money to the customer or holds their advance balance.',
      },
      {
        key: 'openingBalanceType',
        label: 'Balance Type',
        domHints: ['Balance Type'],
        type: 'financial_direction',
        required: false,
        condition: (vals) => Number(vals.openingBalancePkr || 0) > 0,
        promptEn:
          'Next field: Balance Type for the opening balance. Say Debit if the customer owes money to your business, or say Credit if the customer has an advance with your business.',
        explanationEn:
          'Debit (Customer Owes / IN DUE) increases customer receivable; Credit (Advance / IN ADVANCE) records customer advance.',
        financialExplanation:
          'Debit = Customer owes you (Accounts Receivable Debit). Credit = Customer advance balance (Accounts Receivable Credit).',
        options: [
          {
            value: 'due',
            label: 'Debit (Customer Owes / IN DUE)',
            aliases: ['debit', 'due', 'receivable', 'udhaar', 'owes us', 'lena hai'],
            accountingExplanation: 'Customer owes this amount to your business (Receivable / IN DUE).',
          },
          {
            value: 'advance',
            label: 'Credit (Customer Advance / IN ADVANCE)',
            aliases: ['credit', 'advance', 'jama', 'we owe', 'dena hai'],
            accountingExplanation: 'Customer has paid in advance or your business owes them (IN ADVANCE).',
          },
        ],
      },
      {
        key: 'notes',
        label: 'Notes',
        domHints: ['Notes', 'Optional notes'],
        type: 'textarea',
        required: false,
        promptEn: 'Last field: Notes (optional remarks). Tell me any notes for this customer, or say Skip.',
        explanationEn: 'Internal notes about payment terms or customer reference.',
      },
    ],
  },

  vendor_form: {
    formId: 'vendor_form',
    moduleName: 'Vendors',
    route: '/vendors',
    title: 'Add Vendor',
    saveActionLabel: 'Save Vendor',
    introPrompt:
      'Add New Vendor form is open. It has 7 fields: Vendor Name, Phone, CNIC, Address, Opening Balance, Balance Type (Payable vs Advance), and Notes. First field: Vendor Name. What is the vendor or supplier name?',
    fields: [
      {
        key: 'name',
        label: 'Vendor Name',
        domHints: ['Vendor Name', 'e.g. Bestway Cement Distributor'],
        type: 'text',
        required: true,
        promptEn: 'Vendor Name is required. Please tell me the supplier or vendor name.',
        explanationEn: 'Supplier name used on purchase invoices, vendor payments, and payable ledgers.',
      },
      {
        key: 'phone',
        label: 'Phone',
        domHints: ['Phone'],
        type: 'phone',
        required: false,
        promptEn: 'Next field: Phone Number (optional). Tell me the vendor phone, or say Skip.',
        explanationEn: 'Supplier contact phone number.',
      },
      {
        key: 'cnic',
        label: 'CNIC',
        domHints: ['CNIC'],
        type: 'cnic',
        required: false,
        promptEn: 'Next field: CNIC (optional). Tell me the CNIC number, or say Skip.',
        explanationEn: 'Supplier CNIC or registration reference.',
      },
      {
        key: 'address',
        label: 'Address',
        domHints: ['Address'],
        type: 'address',
        required: false,
        promptEn: 'Next field: Address (optional). Tell me the vendor address, or say Skip.',
        explanationEn: 'Supplier office or depot address.',
      },
      {
        key: 'openingBalancePkr',
        label: 'Opening Balance (PKR)',
        domHints: ['Opening Balance'],
        type: 'currency',
        required: false,
        promptEn:
          'Next field: Opening Balance (optional). This is the prior payable or advance balance with the vendor. Give the amount, or say Skip for zero.',
        explanationEn: 'Opening balance carried forward for Accounts Payable.',
        financialExplanation:
          'Payable (Credit) means your business owes money to the vendor. Advance (Debit) means you have already paid an advance to the vendor.',
      },
      {
        key: 'openingBalanceType',
        label: 'Balance Type',
        domHints: ['Balance Type'],
        type: 'financial_direction',
        required: false,
        condition: (vals) => Number(vals.openingBalancePkr || 0) > 0,
        promptEn:
          'Please clarify the vendor Balance Type: say Payable (Credit) if you owe money to this vendor, or Advance (Debit) if the vendor holds your advance.',
        explanationEn: 'Payable increases Accounts Payable; Advance records supplier advance paid.',
        options: [
          { value: 'payable', label: 'Payable (We Owe Vendor)', aliases: ['payable', 'credit', 'udhaar', 'we owe'] },
          { value: 'advance', label: 'Advance Paid to Vendor', aliases: ['advance', 'debit', 'jama'] },
        ],
      },
      {
        key: 'notes',
        label: 'Notes',
        domHints: ['Notes'],
        type: 'textarea',
        required: false,
        promptEn: 'Last field: Notes (optional). Any remarks, or say Skip?',
        explanationEn: 'Optional vendor notes.',
      },
    ],
  },

  sale_form: {
    formId: 'sale_form',
    moduleName: 'Manual POS / Sales',
    route: '/pos',
    title: 'Create Sale Invoice',
    saveActionLabel: 'Confirm and Save Sale',
    introPrompt:
      'Sales POS is open. We will select Customer, add Products with quantity and rate, check Discount and Delivery charges (Freight, Rent, Diesel), and choose Payment (Cash, Bank, Credit, or Advance). First: Which customer is buying?',
    fields: [
      {
        key: 'customerId',
        label: 'Customer',
        domHints: ['Select Customer'],
        type: 'select',
        required: true,
        promptEn: 'Select Customer (required). Say the customer name, or search customer.',
        explanationEn: 'Links the invoice, receivable balance, and credit/advance to this customer.',
      },
      {
        key: 'items',
        label: 'Cart Products',
        domHints: ['Search items'],
        type: 'line_items',
        required: true,
        promptEn: 'Next: Products & Quantities. Tell me the product name, quantity, and price (if different from list rate).',
        explanationEn: 'Adds line items and reduces live warehouse inventory upon save.',
      },
      {
        key: 'discountPkr',
        label: 'Discount',
        domHints: ['Discount'],
        type: 'currency',
        required: false,
        promptEn: 'Next: Invoice Discount (optional). Say a discount amount in rupees, or Skip.',
        explanationEn: 'Subtracted from subtotal before calculating Net Grand Total.',
      },
      {
        key: 'freightPkr',
        label: 'Freight & Logistics',
        domHints: ['Freight', 'Rent', 'Diesel'],
        type: 'currency',
        required: false,
        promptEn: 'Next: Freight / Delivery Charges (optional). State freight, rent, or diesel charge, or say Skip.',
        explanationEn: 'Extra transport charges added to Grand Total.',
      },
      {
        key: 'payment',
        label: 'Payment (Cash / Bank / Credit)',
        domHints: ['Cash Paid', 'Bank Paid'],
        type: 'currency',
        required: true,
        promptEn:
          'Next: Payment Method. Say Full Cash, Full Credit (Udhaar), Bank payment, or the exact cash/bank amount received.',
        explanationEn: 'Cash increases Cash Account, Bank increases selected Bank Account, unpaid remainder stays in Customer Receivable.',
      },
      {
        key: 'notes',
        label: 'Notes / Vehicle / Driver',
        domHints: ['Vehicle No', 'Driver Name', 'Notes'],
        type: 'text',
        required: false,
        promptEn: 'Optional: Vehicle number, Driver name, or Notes. Provide details or say Skip.',
        explanationEn: 'Printed on delivery slip and invoice remarks.',
      },
    ],
  },

  purchase_form: {
    formId: 'purchase_form',
    moduleName: 'Purchases',
    route: '/purchases/new',
    title: 'New Purchase',
    saveActionLabel: 'Save Purchase',
    introPrompt:
      'New Purchase form is open. Tell me the Vendor, Vendor Invoice #, Products with quantity and purchase rate, Freight/Discount if any, and Payment (Cash, Bank, or Credit). First: Which vendor?',
    fields: [
      {
        key: 'vendorId',
        label: 'Vendor',
        domHints: ['Vendor', 'Select Vendor'],
        type: 'select',
        required: true,
        promptEn: 'Vendor is required. Which supplier are you purchasing from?',
        explanationEn: 'Credits the supplier payable ledger and purchase history.',
      },
      {
        key: 'items',
        label: 'Purchase Items',
        domHints: ['Item', 'Qty', 'Rate'],
        type: 'line_items',
        required: true,
        promptEn: 'Tell me the product name, quantity, and purchase rate.',
        explanationEn: 'Increases stock quantity and recalculates weighted average cost.',
      },
      {
        key: 'freightPkr',
        label: 'Freight / Other Charges',
        domHints: ['Freight', 'Discount'],
        type: 'currency',
        required: false,
        promptEn: 'Any Freight, Other Charges, or Discount? State amounts or say Skip.',
        explanationEn: 'Adjusts total purchase payable.',
      },
      {
        key: 'payment',
        label: 'Payment (Cash / Bank / Credit)',
        domHints: ['Cash Paid', 'Bank Paid'],
        type: 'currency',
        required: true,
        promptEn: 'How are you paying — Full Cash, Bank, Partial Cash, or Credit (Payable)?',
        explanationEn: 'Deducts from Cash/Bank now; remaining balance becomes Vendor Payable.',
      },
    ],
  },

  item_form: {
    formId: 'item_form',
    moduleName: 'Inventory',
    route: '/items',
    title: 'Add Item',
    saveActionLabel: 'Save Item',
    introPrompt:
      'Add Item form is open. Fields: Item Name, Category, Unit, Purchase Price, Sale Price, Opening Stock, Low Stock Limit, and Voice Synonyms. First: What is the item name?',
    fields: [
      { key: 'name', label: 'Item Name', domHints: ['Item Name'], type: 'text', required: true, promptEn: 'What is the product name?', explanationEn: 'Primary product title.' },
      { key: 'categoryId', label: 'Category', domHints: ['Category'], type: 'select', required: false, promptEn: 'Which category, or say Skip?', explanationEn: 'Groups products in reports and POS.' },
      { key: 'unitId', label: 'Unit', domHints: ['Unit'], type: 'select', required: false, promptEn: 'Which measurement unit (Bag, Ton, Kg, Piece), or Skip?', explanationEn: 'Unit for stock and selling.' },
      { key: 'purchasePrice', label: 'Purchase Price (PKR)', domHints: ['Purchase Price'], type: 'currency', required: false, promptEn: 'What is the purchase price in rupees?', explanationEn: 'Cost price per unit.' },
      { key: 'salePrice', label: 'Sale Price (PKR)', domHints: ['Sale Price'], type: 'currency', required: false, promptEn: 'What is the sale price in rupees?', explanationEn: 'Default POS selling price.' },
      { key: 'openingStock', label: 'Opening Stock', domHints: ['Opening Stock'], type: 'number', required: false, promptEn: 'How much opening stock is currently on hand, or Skip for zero?', explanationEn: 'Initial warehouse quantity.' },
      { key: 'lowStockLimit', label: 'Low Stock Limit', domHints: ['Low Stock Limit'], type: 'number', required: false, promptEn: 'Minimum stock alert threshold, or Skip for default 5?', explanationEn: 'Triggers low-stock alerts.' },
      { key: 'synonyms', label: 'Voice Synonyms', domHints: ['Voice Synonyms'], type: 'text', required: false, promptEn: 'Any Roman Urdu / Urdu voice aliases (e.g. seement, سیمنٹ), or Skip?', explanationEn: 'Helps voice commands match local product names.' },
    ],
  },

  expense_form: {
    formId: 'expense_form',
    moduleName: 'Expenses',
    route: '/finance/expenses',
    title: 'Record Expense',
    saveActionLabel: 'Save Expense',
    introPrompt: 'Expenses form is open. Fields: Category, Amount, Payment Method (Cash/Bank), Account, Date, and Description.',
    fields: [
      { key: 'categoryId', label: 'Expense Category', domHints: ['Category'], type: 'select', required: true, promptEn: 'Which expense category (e.g. Fuel & Diesel, Electricity, Rent)?', explanationEn: 'Debits Operating Expenses ledger under this category.' },
      { key: 'amountPkr', label: 'Amount (PKR)', domHints: ['Amount'], type: 'currency', required: true, promptEn: 'What is the expense amount in rupees?', explanationEn: 'Amount deducted from cash or bank.' },
      { key: 'method', label: 'Payment Method', domHints: ['Payment Method', 'Method'], type: 'select', required: true, promptEn: 'Paid in Cash or Bank?', explanationEn: 'Selects Cash Drawer or Bank Account.' },
      { key: 'description', label: 'Description', domHints: ['Description'], type: 'text', required: false, promptEn: 'Any expense description or remark, or Skip?', explanationEn: 'Details stored on journal voucher.' },
    ],
  },

  voucher_form: {
    formId: 'voucher_form',
    moduleName: 'Receipts & Payments',
    route: '/finance/cash-receipts',
    title: 'Party Voucher',
    saveActionLabel: 'Save Voucher',
    introPrompt: 'Voucher form is open. Fields: Party Type, Party, Account, Amount, Date, Reference #, and Remarks.',
    fields: [
      { key: 'partyType', label: 'Party Type', domHints: ['Party Type'], type: 'select', required: true, promptEn: 'Is this for a Customer or Vendor?', explanationEn: 'Selects Customer Receivable or Vendor Payable.' },
      { key: 'partyId', label: 'Party', domHints: ['Customer', 'Vendor'], type: 'select', required: true, promptEn: 'Which customer or vendor?', explanationEn: 'Account whose ledger is updated.' },
      { key: 'accountId', label: 'Cash/Bank Account', domHints: ['Account'], type: 'select', required: true, promptEn: 'Which Cash or Bank account?', explanationEn: 'Account debited for receipts or credited for payments.' },
      { key: 'amountPkr', label: 'Amount (PKR)', domHints: ['Amount'], type: 'currency', required: true, promptEn: 'What is the amount in rupees?', explanationEn: 'Posted atomically to ledger & journal.' },
      { key: 'referenceNo', label: 'Reference #', domHints: ['Reference'], type: 'text', required: false, promptEn: 'Cheque or reference number, or Skip?', explanationEn: 'Optional bank/slip reference.' },
      { key: 'remarks', label: 'Remarks', domHints: ['Remarks'], type: 'text', required: false, promptEn: 'Any remarks, or Skip?', explanationEn: 'Printed on voucher.' },
    ],
  },

  transfer_form: {
    formId: 'transfer_form',
    moduleName: 'Bank Transfers',
    route: '/finance/transfers',
    title: 'New Transfer',
    saveActionLabel: 'Execute Transfer',
    introPrompt: 'Transfer form is open. Specify From Account, To Account, Amount, Date, and Description.',
    fields: [
      { key: 'fromType', label: 'From Account Type', domHints: ['From Type'], type: 'select', required: true, promptEn: 'Transferring from Cash or Bank?', explanationEn: 'Source funds account.' },
      { key: 'toType', label: 'To Account Type', domHints: ['To Type'], type: 'select', required: true, promptEn: 'Transferring into Bank or Cash?', explanationEn: 'Destination funds account.' },
      { key: 'amountPkr', label: 'Amount (PKR)', domHints: ['Amount'], type: 'currency', required: true, promptEn: 'How much amount to transfer?', explanationEn: 'Moves asset balance without distorting revenue/expense.' },
      { key: 'description', label: 'Description', domHints: ['Description'], type: 'text', required: false, promptEn: 'Transfer note or Skip?', explanationEn: 'Stored in journal transfer log.' },
    ],
  },

  stock_adjust_form: {
    formId: 'stock_adjust_form',
    moduleName: 'Stock Adjustments',
    route: '/stock/adjustments',
    title: 'Stock Adjustment',
    saveActionLabel: 'Save Adjustment',
    introPrompt: 'Stock Adjustment form is open. Fields: Item, Adjustment Type (Damage / Decrease / Increase), Date, Quantity, Reason.',
    fields: [
      { key: 'itemId', label: 'Item', domHints: ['Item'], type: 'select', required: true, promptEn: 'Which item needs stock adjustment?', explanationEn: 'Product whose stock will change.' },
      { key: 'adjustmentType', label: 'Adjustment Type', domHints: ['Adjustment Type'], type: 'select', required: true, promptEn: 'Say Damage, Manual Decrease, or Manual Increase.', explanationEn: 'Damage/Decrease reduces stock & posts expense; Increase adds stock.' },
      { key: 'qty', label: 'Quantity', domHints: ['Quantity'], type: 'number', required: true, promptEn: 'What quantity?', explanationEn: 'Positive unit count.' },
      { key: 'reason', label: 'Reason', domHints: ['Reason'], type: 'text', required: true, promptEn: 'Please provide the reason for adjustment.', explanationEn: 'Required audit note.' },
    ],
  },

  staff_form: {
    formId: 'staff_form',
    moduleName: 'Staff Management',
    route: '/staff',
    title: 'Add Staff Member',
    saveActionLabel: 'Save Staff',
    introPrompt: 'Add Staff Member form is open. Fields: Full Name, Father Name, Phone, CNIC, Designation, Monthly Salary, Joining Date, Duty Timing, and Address.',
    fields: [
      { key: 'name', label: 'Full Name', domHints: ['Full Name'], type: 'text', required: true, promptEn: 'Staff full name (required)?', explanationEn: 'Employee name for attendance and payroll.' },
      { key: 'fatherName', label: 'Father Name', domHints: ['Father Name'], type: 'text', required: false, promptEn: 'Father name, or Skip?', explanationEn: 'Optional family identifier.' },
      { key: 'phone', label: 'Phone', domHints: ['Phone'], type: 'phone', required: false, promptEn: 'Phone number, or Skip?', explanationEn: 'Employee contact.' },
      { key: 'cnic', label: 'CNIC', domHints: ['CNIC'], type: 'cnic', required: false, promptEn: 'CNIC number, or Skip?', explanationEn: 'Employee ID.' },
      { key: 'designation', label: 'Designation', domHints: ['Designation'], type: 'select', required: false, promptEn: 'Designation (Driver, Helper, Salesman, Manager), or Skip?', explanationEn: 'Job role.' },
      { key: 'monthlySalary', label: 'Monthly Salary (PKR)', domHints: ['Monthly Salary'], type: 'currency', required: false, promptEn: 'Monthly salary in rupees, or Skip?', explanationEn: 'Base salary for monthly payroll.' },
      { key: 'address', label: 'Address', domHints: ['Address'], type: 'address', required: false, promptEn: 'Residential address, or Skip?', explanationEn: 'Employee address.' },
    ],
  },

  bank_account_form: {
    formId: 'bank_account_form',
    moduleName: 'Bank Management',
    route: '/finance/banks',
    title: 'Add Bank Account',
    saveActionLabel: 'Save Bank Account',
    introPrompt: 'Add Bank Account form is open. Fields: Bank Name, Account Title, Account Number, Branch, Opening Balance.',
    fields: [
      { key: 'bankName', label: 'Bank Name', domHints: ['Bank Name'], type: 'text', required: true, promptEn: 'What is the bank name (e.g. Meezan Bank)?', explanationEn: 'Shown on vouchers and bank ledgers.' },
      { key: 'accountTitle', label: 'Account Title', domHints: ['Account Title'], type: 'text', required: false, promptEn: 'Account title, or Skip?', explanationEn: 'Account holder name.' },
      { key: 'accountNumber', label: 'Account Number', domHints: ['Account Number'], type: 'text', required: false, promptEn: 'Account number or IBAN, or Skip?', explanationEn: 'Account identifier.' },
      { key: 'openingBalance', label: 'Opening Balance (PKR)', domHints: ['Opening Balance'], type: 'currency', required: false, promptEn: 'Opening bank balance in rupees, or Skip for zero?', explanationEn: 'Starting balance in bank ledger.' },
    ],
  },
};

export function getApplicableFields(
  formId: string,
  values: Record<string, unknown>
): VoiceFieldSchema[] {
  const schema = VOICE_FORM_SCHEMAS[formId];
  if (!schema) return [];
  return schema.fields.filter((f) => !f.condition || f.condition(values));
}

export function getFormSchemaById(formId: string): VoiceFormSchema | null {
  return VOICE_FORM_SCHEMAS[formId] ?? null;
}
