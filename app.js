/* LedgerFlow — Simple, Complete Double-Entry Accounting & Invoicing System */
(function () {
  "use strict";

  const STORAGE_KEY = "ledgerflow_accounting_v1";

  // ---------- Utilities ----------
  const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

  const uid = (prefix = "id") =>
    `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;

  const esc = (str) =>
    String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");

  const todayISO = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const shiftDaysISO = (days) => {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const monthOffsetISO = (monthsBack, day = 10) => {
    const d = new Date();
    d.setMonth(d.getMonth() - monthsBack);
    d.setDate(Math.min(day, 28));
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  };

  const fmtMoney = (amount) => {
    const cur = state.settings.currency || "$";
    const val = round2(amount || 0);
    const abs = Math.abs(val).toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    return val < 0 ? `-${cur}${abs}` : `${cur}${abs}`;
  };

  const normalBalanceForType = (type) =>
    type === "Asset" || type === "Expense" ? "Debit" : "Credit";

  function toast(message, kind = "success") {
    const container = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = `toast ${kind}`;
    el.textContent = message;
    container.appendChild(el);
    setTimeout(() => el.remove(), 3400);
  }

  function downloadFile(filename, content, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function toCsvCell(val) {
    const s = String(val ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  }

  // ---------- Default Chart of Accounts & Sample State ----------
  function defaultAccounts() {
    return [
      { id: "acc_cash", code: "1000", name: "Cash on Hand", type: "Asset", normal: "Debit" },
      { id: "acc_bank", code: "1010", name: "Business Checking Bank", type: "Asset", normal: "Debit" },
      { id: "acc_ar", code: "1200", name: "Accounts Receivable", type: "Asset", normal: "Debit" },
      { id: "acc_ap", code: "2000", name: "Accounts Payable", type: "Liability", normal: "Credit" },
      { id: "acc_tax", code: "2100", name: "Sales Tax Payable", type: "Liability", normal: "Credit" },
      { id: "acc_eq", code: "3000", name: "Owner's Equity", type: "Equity", normal: "Credit" },
      { id: "acc_rev_sales", code: "4000", name: "Sales & Service Revenue", type: "Revenue", normal: "Credit" },
      { id: "acc_rev_consult", code: "4100", name: "Consulting Revenue", type: "Revenue", normal: "Credit" },
      { id: "acc_exp_cogs", code: "5000", name: "Cost of Services", type: "Expense", normal: "Debit" },
      { id: "acc_exp_rent", code: "5100", name: "Rent & Facilities", type: "Expense", normal: "Debit" },
      { id: "acc_exp_soft", code: "5200", name: "Software & Subscriptions", type: "Expense", normal: "Debit" },
      { id: "acc_exp_util", code: "5300", name: "Utilities & Internet", type: "Expense", normal: "Debit" },
      { id: "acc_exp_office", code: "5400", name: "Office Supplies", type: "Expense", normal: "Debit" },
      { id: "acc_exp_mkt", code: "5500", name: "Marketing & Advertising", type: "Expense", normal: "Debit" },
      { id: "acc_exp_pay", code: "5600", name: "Payroll & Contractors", type: "Expense", normal: "Debit" },
      { id: "acc_exp_other", code: "5900", name: "Other Operating Expenses", type: "Expense", normal: "Debit" },
    ];
  }

  function createEmptyState() {
    return {
      settings: {
        companyName: "Acme Studio LLC",
        currency: "$",
        email: "billing@acmestudio.com",
        taxId: "TAX-94-382910",
        address: "420 Market Street, Suite 300, San Francisco, CA",
      },
      counters: {
        invoice: 1001,
        bill: 2001,
        journal: 1,
      },
      accounts: defaultAccounts(),
      invoices: [],
      bills: [],
      payments: [],
      expenses: [],
      journalEntries: [],
    };
  }

  function createDemoState() {
    const s = createEmptyState();
    const d2m = monthOffsetISO(2, 5);
    const d1m = monthOffsetISO(1, 8);
    const d1mMid = monthOffsetISO(1, 18);
    const dCur1 = monthOffsetISO(0, 3);
    const dCur2 = monthOffsetISO(0, 12);

    // 1. Opening Equity Capital
    s.journalEntries.push({
      id: "je_open",
      entryNumber: "JE-0001",
      date: d2m,
      source: "Manual",
      sourceId: null,
      memo: "Initial owner capital deposit",
      lines: [
        { accountId: "acc_bank", description: "Opening bank deposit", debit: 15000, credit: 0 },
        { accountId: "acc_eq", description: "Owner's initial equity", debit: 0, credit: 15000 },
      ],
    });

    // 2. Invoice 1 (Paid)
    const inv1 = {
      id: "inv_demo_1",
      number: "INV-1001",
      customer: "Northwind Traders",
      customerEmail: "ap@northwind.io",
      issueDate: d2m,
      dueDate: monthOffsetISO(2, 20),
      revenueAccountId: "acc_rev_sales",
      notes: "Thank you for your business!",
      items: [
        { description: "Brand Identity & Web Design", qty: 1, price: 4200, taxRate: 5 },
        { description: "CMS Integration", qty: 10, price: 120, taxRate: 5 },
      ],
      subtotal: 5400,
      taxTotal: 270,
      total: 5670,
      paidAmount: 5670,
      status: "Paid",
    };
    s.invoices.push(inv1);
    s.journalEntries.push({
      id: "je_inv1",
      entryNumber: "JE-0002",
      date: inv1.issueDate,
      source: "Invoice",
      sourceId: inv1.id,
      memo: `Invoice ${inv1.number} — ${inv1.customer}`,
      lines: [
        { accountId: "acc_ar", description: inv1.number, debit: 5670, credit: 0 },
        { accountId: "acc_rev_sales", description: inv1.number, debit: 0, credit: 5400 },
        { accountId: "acc_tax", description: `Tax on ${inv1.number}`, debit: 0, credit: 270 },
      ],
    });

    const pay1 = {
      id: "pay_demo_1",
      date: monthOffsetISO(2, 16),
      type: "Received",
      party: "Northwind Traders",
      docType: "Invoice",
      docId: inv1.id,
      docNumber: inv1.number,
      method: "Bank Transfer",
      cashAccountId: "acc_bank",
      reference: "WIRE-8841",
      amount: 5670,
    };
    s.payments.push(pay1);
    s.journalEntries.push({
      id: "je_pay1",
      entryNumber: "JE-0003",
      date: pay1.date,
      source: "Payment",
      sourceId: pay1.id,
      memo: `Payment received for ${inv1.number}`,
      lines: [
        { accountId: "acc_bank", description: pay1.reference, debit: 5670, credit: 0 },
        { accountId: "acc_ar", description: inv1.number, debit: 0, credit: 5670 },
      ],
    });

    // 3. Invoice 2 (Partial)
    const inv2 = {
      id: "inv_demo_2",
      number: "INV-1002",
      customer: "Summit Logistics",
      customerEmail: "finance@summitlog.com",
      issueDate: d1m,
      dueDate: monthOffsetISO(1, 25),
      revenueAccountId: "acc_rev_consult",
      notes: "Net 15 terms",
      items: [
        { description: "Quarterly Financial Systems Audit", qty: 1, price: 3200, taxRate: 0 },
        { description: "Staff Training Workshop", qty: 4, price: 250, taxRate: 0 },
      ],
      subtotal: 4200,
      taxTotal: 0,
      total: 4200,
      paidAmount: 2000,
      status: "Partial",
    };
    s.invoices.push(inv2);
    s.journalEntries.push({
      id: "je_inv2",
      entryNumber: "JE-0004",
      date: inv2.issueDate,
      source: "Invoice",
      sourceId: inv2.id,
      memo: `Invoice ${inv2.number} — ${inv2.customer}`,
      lines: [
        { accountId: "acc_ar", description: inv2.number, debit: 4200, credit: 0 },
        { accountId: "acc_rev_consult", description: inv2.number, debit: 0, credit: 4200 },
      ],
    });

    const pay2 = {
      id: "pay_demo_2",
      date: d1mMid,
      type: "Received",
      party: "Summit Logistics",
      docType: "Invoice",
      docId: inv2.id,
      docNumber: inv2.number,
      method: "Bank Transfer",
      cashAccountId: "acc_bank",
      reference: "ACH-2209",
      amount: 2000,
    };
    s.payments.push(pay2);
    s.journalEntries.push({
      id: "je_pay2",
      entryNumber: "JE-0005",
      date: pay2.date,
      source: "Payment",
      sourceId: pay2.id,
      memo: `Partial payment for ${inv2.number}`,
      lines: [
        { accountId: "acc_bank", description: pay2.reference, debit: 2000, credit: 0 },
        { accountId: "acc_ar", description: inv2.number, debit: 0, credit: 2000 },
      ],
    });

    // 4. Invoice 3 (Sent / Open this month)
    const inv3 = {
      id: "inv_demo_3",
      number: "INV-1003",
      customer: "BluePeak Retail",
      customerEmail: "accounts@bluepeak.co",
      issueDate: dCur1,
      dueDate: shiftDaysISO(14),
      revenueAccountId: "acc_rev_sales",
      notes: "Includes 5% service tax",
      items: [
        { description: "E-Commerce Checkout Redesign", qty: 1, price: 3600, taxRate: 5 },
      ],
      subtotal: 3600,
      taxTotal: 180,
      total: 3780,
      paidAmount: 0,
      status: "Sent",
    };
    s.invoices.push(inv3);
    s.journalEntries.push({
      id: "je_inv3",
      entryNumber: "JE-0006",
      date: inv3.issueDate,
      source: "Invoice",
      sourceId: inv3.id,
      memo: `Invoice ${inv3.number} — ${inv3.customer}`,
      lines: [
        { accountId: "acc_ar", description: inv3.number, debit: 3780, credit: 0 },
        { accountId: "acc_rev_sales", description: inv3.number, debit: 0, credit: 3600 },
        { accountId: "acc_tax", description: `Tax on ${inv3.number}`, debit: 0, credit: 180 },
      ],
    });

    // 5. Bills (Vendor Payables)
    const bill1 = {
      id: "bill_demo_1",
      number: "BILL-2001",
      vendor: "CloudCore Hosting",
      expenseAccountId: "acc_exp_soft",
      billDate: d1m,
      dueDate: d1mMid,
      notes: "Annual server cluster & backups",
      total: 1200,
      paidAmount: 1200,
      status: "Paid",
    };
    s.bills.push(bill1);
    s.journalEntries.push({
      id: "je_bill1",
      entryNumber: "JE-0007",
      date: bill1.billDate,
      source: "Bill",
      sourceId: bill1.id,
      memo: `Bill ${bill1.number} — ${bill1.vendor}`,
      lines: [
        { accountId: "acc_exp_soft", description: bill1.notes, debit: 1200, credit: 0 },
        { accountId: "acc_ap", description: bill1.number, debit: 0, credit: 1200 },
      ],
    });

    const payBill1 = {
      id: "pay_demo_3",
      date: d1mMid,
      type: "Sent",
      party: "CloudCore Hosting",
      docType: "Bill",
      docId: bill1.id,
      docNumber: bill1.number,
      method: "Card",
      cashAccountId: "acc_bank",
      reference: "CARD-4410",
      amount: 1200,
    };
    s.payments.push(payBill1);
    s.journalEntries.push({
      id: "je_pay3",
      entryNumber: "JE-0008",
      date: payBill1.date,
      source: "Payment",
      sourceId: payBill1.id,
      memo: `Paid vendor bill ${bill1.number}`,
      lines: [
        { accountId: "acc_ap", description: bill1.number, debit: 1200, credit: 0 },
        { accountId: "acc_bank", description: payBill1.reference, debit: 0, credit: 1200 },
      ],
    });

    const bill2 = {
      id: "bill_demo_2",
      number: "BILL-2002",
      vendor: "Metro Workspace",
      expenseAccountId: "acc_exp_rent",
      billDate: dCur1,
      dueDate: shiftDaysISO(10),
      notes: "Monthly studio office lease",
      total: 1850,
      paidAmount: 0,
      status: "Unpaid",
    };
    s.bills.push(bill2);
    s.journalEntries.push({
      id: "je_bill2",
      entryNumber: "JE-0009",
      date: bill2.billDate,
      source: "Bill",
      sourceId: bill2.id,
      memo: `Bill ${bill2.number} — ${bill2.vendor}`,
      lines: [
        { accountId: "acc_exp_rent", description: bill2.notes, debit: 1850, credit: 0 },
        { accountId: "acc_ap", description: bill2.number, debit: 0, credit: 1850 },
      ],
    });

    // 6. Direct Expenses
    const expensesDemo = [
      {
        id: "exp_demo_1",
        date: d2m,
        payee: "Figma & Adobe",
        expenseAccountId: "acc_exp_soft",
        cashAccountId: "acc_bank",
        description: "Design software licenses",
        amount: 240,
      },
      {
        id: "exp_demo_2",
        date: d1m,
        payee: "FiberNet ISP",
        expenseAccountId: "acc_exp_util",
        cashAccountId: "acc_bank",
        description: "High-speed office internet",
        amount: 145,
      },
      {
        id: "exp_demo_3",
        date: dCur2,
        payee: "Freelance Dev Partner",
        expenseAccountId: "acc_exp_pay",
        cashAccountId: "acc_bank",
        description: "Frontend QA support",
        amount: 950,
      },
      {
        id: "exp_demo_4",
        date: dCur2,
        payee: "Staples Supply",
        expenseAccountId: "acc_exp_office",
        cashAccountId: "acc_cash",
        description: "Printer paper & stationery",
        amount: 85,
      },
    ];

    let jeCounter = 10;
    expensesDemo.forEach((ex) => {
      s.expenses.push(ex);
      s.journalEntries.push({
        id: `je_${ex.id}`,
        entryNumber: `JE-${String(jeCounter++).padStart(4, "0")}`,
        date: ex.date,
        source: "Expense",
        sourceId: ex.id,
        memo: `Expense — ${ex.payee}: ${ex.description}`,
        lines: [
          { accountId: ex.expenseAccountId, description: ex.description, debit: ex.amount, credit: 0 },
          { accountId: ex.cashAccountId, description: `Paid to ${ex.payee}`, debit: 0, credit: ex.amount },
        ],
      });
    });

    s.counters.invoice = 1004;
    s.counters.bill = 2003;
    s.counters.journal = jeCounter;
    return s;
  }

  let state = loadState();
  let currentView = "dashboard";
  let selectedAccountDetailId = null;

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.accounts)) return parsed;
      }
    } catch (_) {
      // Fallback to demo state
    }
    const demo = createDemoState();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(demo));
    return demo;
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  // ---------- Accounting Core Calculations ----------
  function getAccount(accountId) {
    return state.accounts.find((a) => a.id === accountId);
  }

  function nextEntryNumber() {
    const num = state.counters.journal++;
    return `JE-${String(num).padStart(4, "0")}`;
  }

  function postJournalEntry({ date, source, sourceId = null, memo, lines }) {
    const cleanLines = lines
      .map((l) => ({
        accountId: l.accountId,
        description: l.description || "",
        debit: round2(l.debit || 0),
        credit: round2(l.credit || 0),
      }))
      .filter((l) => l.debit > 0 || l.credit > 0);

    const totalDr = round2(cleanLines.reduce((s, l) => s + l.debit, 0));
    const totalCr = round2(cleanLines.reduce((s, l) => s + l.credit, 0));

    if (cleanLines.length < 2) {
      throw new Error("A journal entry requires at least two non-zero lines.");
    }
    if (Math.abs(totalDr - totalCr) > 0.005) {
      throw new Error(`Unbalanced entry: Debits (${totalDr}) must equal Credits (${totalCr}).`);
    }

    const entry = {
      id: uid("je"),
      entryNumber: nextEntryNumber(),
      date,
      source,
      sourceId,
      memo,
      lines: cleanLines,
    };
    state.journalEntries.push(entry);
    return entry;
  }

  function removeJournalBySource(source, sourceId) {
    state.journalEntries = state.journalEntries.filter(
      (je) => !(je.source === source && je.sourceId === sourceId)
    );
  }

  function computeAccountStats(fromDate = null, toDate = null) {
    const stats = {};
    state.accounts.forEach((acc) => {
      stats[acc.id] = { account: acc, debits: 0, credits: 0, balance: 0 };
    });

    state.journalEntries.forEach((je) => {
      if (fromDate && je.date < fromDate) return;
      if (toDate && je.date > toDate) return;
      je.lines.forEach((line) => {
        const st = stats[line.accountId];
        if (!st) return;
        st.debits = round2(st.debits + (line.debit || 0));
        st.credits = round2(st.credits + (line.credit || 0));
      });
    });

    Object.values(stats).forEach((st) => {
      st.balance =
        st.account.normal === "Debit"
          ? round2(st.debits - st.credits)
          : round2(st.credits - st.debits);
    });

    return stats;
  }

  function getGlobalBalanceCheck() {
    let totalDr = 0;
    let totalCr = 0;
    state.journalEntries.forEach((je) => {
      je.lines.forEach((l) => {
        totalDr += l.debit || 0;
        totalCr += l.credit || 0;
      });
    });
    totalDr = round2(totalDr);
    totalCr = round2(totalCr);
    return {
      totalDr,
      totalCr,
      balanced: Math.abs(totalDr - totalCr) < 0.01,
    };
  }

  function computeInvoiceDisplayStatus(inv) {
    const balance = round2(inv.total - inv.paidAmount);
    if (inv.status === "Draft") return "Draft";
    if (balance <= 0.005) return "Paid";
    if (inv.paidAmount > 0) {
      return inv.dueDate && inv.dueDate < todayISO() ? "Overdue" : "Partial";
    }
    if (inv.dueDate && inv.dueDate < todayISO()) return "Overdue";
    return "Sent";
  }

  function computeBillDisplayStatus(bill) {
    const balance = round2(bill.total - bill.paidAmount);
    if (balance <= 0.005) return "Paid";
    if (bill.paidAmount > 0) {
      return bill.dueDate && bill.dueDate < todayISO() ? "Overdue" : "Partial";
    }
    if (bill.dueDate && bill.dueDate < todayISO()) return "Overdue";
    return "Unpaid";
  }

  // ---------- Modal Helpers ----------
  function openModal(title, html, { small = false } = {}) {
    const overlay = document.getElementById("modalOverlay");
    const box = document.getElementById("modalBox");
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalBody").innerHTML = html;
    box.classList.toggle("modal-sm", small);
    overlay.classList.remove("hidden");
  }

  function closeModal() {
    document.getElementById("modalOverlay").classList.add("hidden");
    document.getElementById("modalBody").innerHTML = "";
  }

  document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
  document.getElementById("modalOverlay").addEventListener("click", (e) => {
    if (e.target.id === "modalOverlay") closeModal();
  });

  // ---------- Navigation ----------
  const VIEW_META = {
    dashboard: { title: "Dashboard", subtitle: "Financial summary & recent activity" },
    invoices: { title: "Invoices", subtitle: "Create customer invoices & track receivables" },
    bills: { title: "Bills", subtitle: "Record vendor bills & manage payables" },
    payments: { title: "Payments", subtitle: "Customer receipts & vendor bill payments" },
    expenses: { title: "Expenses", subtitle: "Direct operating expenses paid immediately" },
    accounts: { title: "Chart of Accounts", subtitle: "Account balances & detailed account statements" },
    ledger: { title: "General Ledger", subtitle: "Double-entry debits, credits & trial balance" },
    pnl: { title: "Profit & Loss", subtitle: "Income statement across revenue & expenses" },
    settings: { title: "Settings & Backup", subtitle: "Business profile, currency & JSON backup" },
  };

  function navigateTo(view) {
    currentView = view;
    if (view !== "accounts") selectedAccountDetailId = null;

    document.querySelectorAll(".view").forEach((el) => el.classList.remove("active"));
    document.getElementById(`view-${view}`).classList.add("active");

    document.querySelectorAll(".nav-item").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.view === view);
    });

    const meta = VIEW_META[view] || VIEW_META.dashboard;
    document.getElementById("pageTitle").textContent = meta.title;
    document.getElementById("pageSubtitle").textContent = meta.subtitle;

    // Close mobile sidebar
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarBackdrop").classList.remove("open");

    renderAll();
  }

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => navigateTo(btn.dataset.view));
  });

  document.body.addEventListener("click", (e) => {
    const navTrigger = e.target.closest("[data-nav]");
    if (navTrigger) navigateTo(navTrigger.dataset.nav);
  });

  document.getElementById("mobileMenuBtn").addEventListener("click", () => {
    document.getElementById("sidebar").classList.add("open");
    document.getElementById("sidebarBackdrop").classList.add("open");
  });
  document.getElementById("sidebarBackdrop").addEventListener("click", () => {
    document.getElementById("sidebar").classList.remove("open");
    document.getElementById("sidebarBackdrop").classList.remove("open");
  });

  // ---------- Render All ----------
  function renderAll() {
    updateSidebarChrome();
    if (currentView === "dashboard") renderDashboard();
    if (currentView === "invoices") renderInvoices();
    if (currentView === "bills") renderBills();
    if (currentView === "payments") renderPayments();
    if (currentView === "expenses") renderExpenses();
    if (currentView === "accounts") renderAccountsView();
    if (currentView === "ledger") renderLedgerView();
    if (currentView === "pnl") renderPnlView();
    if (currentView === "settings") renderSettingsView();
  }

  function updateSidebarChrome() {
    document.getElementById("sidebarCompanyName").textContent = state.settings.companyName;

    const openInvCount = state.invoices.filter((i) => computeInvoiceDisplayStatus(i) !== "Paid" && i.status !== "Draft").length;
    const invBadge = document.getElementById("badgeInvoices");
    invBadge.textContent = openInvCount;
    invBadge.dataset.count = openInvCount;

    const openBillCount = state.bills.filter((b) => computeBillDisplayStatus(b) !== "Paid").length;
    const billBadge = document.getElementById("badgeBills");
    billBadge.textContent = openBillCount;
    billBadge.dataset.count = openBillCount;

    const check = getGlobalBalanceCheck();
    const pill = document.querySelector(".balance-pill");
    const label = document.getElementById("sidebarBalanceCheck");
    pill.classList.toggle("unbalanced", !check.balanced);
    label.textContent = check.balanced ? "Books Balanced" : "Books Unbalanced";
  }

  // ---------- DASHBOARD ----------
  function renderDashboard() {
    const stats = computeAccountStats();
    const revenue = Object.values(stats)
      .filter((s) => s.account.type === "Revenue")
      .reduce((sum, s) => sum + s.balance, 0);
    const expenses = Object.values(stats)
      .filter((s) => s.account.type === "Expense")
      .reduce((sum, s) => sum + s.balance, 0);
    const netProfit = round2(revenue - expenses);
    const cashBalance = Object.values(stats)
      .filter((s) => s.account.id === "acc_cash" || s.account.id === "acc_bank" || (s.account.type === "Asset" && s.account.code.startsWith("10")))
      .reduce((sum, s) => sum + s.balance, 0);
    const arBalance = stats["acc_ar"] ? stats["acc_ar"].balance : 0;
    const apBalance = stats["acc_ap"] ? stats["acc_ap"].balance : 0;

    document.getElementById("dashboardKpis").innerHTML = `
      <div class="kpi-card">
        <div class="kpi-label">Total Revenue</div>
        <div class="kpi-value">${fmtMoney(revenue)}</div>
        <div class="kpi-meta">${state.invoices.filter((i) => i.status !== "Draft").length} issued invoices</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Total Expenses</div>
        <div class="kpi-value">${fmtMoney(expenses)}</div>
        <div class="kpi-meta">${state.bills.length} bills &bull; ${state.expenses.length} expenses</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Net Profit</div>
        <div class="kpi-value ${netProfit >= 0 ? "positive" : "negative"}">${fmtMoney(netProfit)}</div>
        <div class="kpi-meta">${revenue > 0 ? round2((netProfit / revenue) * 100) : 0}% profit margin</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Cash &amp; Bank</div>
        <div class="kpi-value">${fmtMoney(cashBalance)}</div>
        <div class="kpi-meta">Available liquid funds</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Receivables (AR)</div>
        <div class="kpi-value">${fmtMoney(arBalance)}</div>
        <div class="kpi-meta">Owed by customers</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-label">Payables (AP)</div>
        <div class="kpi-value">${fmtMoney(apBalance)}</div>
        <div class="kpi-meta">Owed to vendors</div>
      </div>
    `;

    renderCashflowChart();

    // Mini Account Summary
    const keyIds = ["acc_bank", "acc_cash", "acc_ar", "acc_ap", "acc_rev_sales", "acc_eq"];
    const miniHtml = keyIds
      .map((id) => stats[id])
      .filter(Boolean)
      .map(
        (st) => `
        <div class="mini-account-row" data-open-account="${st.account.id}">
          <div>
            <div class="mini-account-name">${esc(st.account.code)} &middot; ${esc(st.account.name)}</div>
            <div class="mini-account-meta">${esc(st.account.type)} (${esc(st.account.normal)} normal)</div>
          </div>
          <div class="num" style="font-weight:700">${fmtMoney(st.balance)}</div>
        </div>`
      )
      .join("");
    document.getElementById("dashboardAccounts").innerHTML = miniHtml;

    // Open Invoices
    const openInvoices = state.invoices
      .filter((i) => {
        const st = computeInvoiceDisplayStatus(i);
        return st !== "Paid" && st !== "Draft";
      })
      .slice(0, 5);

    document.getElementById("dashboardOpenInvoices").innerHTML = openInvoices.length
      ? `<table class="data-table">
          <thead><tr><th>Invoice</th><th>Customer</th><th>Due</th><th class="num">Balance</th><th>Status</th></tr></thead>
          <tbody>
            ${openInvoices
              .map((inv) => {
                const st = computeInvoiceDisplayStatus(inv);
                return `<tr>
                  <td><strong>${esc(inv.number)}</strong></td>
                  <td>${esc(inv.customer)}</td>
                  <td>${esc(inv.dueDate)}</td>
                  <td class="num">${fmtMoney(inv.total - inv.paidAmount)}</td>
                  <td><span class="badge badge-${st.toLowerCase()}">${st}</span></td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>`
      : `<div class="empty-state">All issued invoices are paid!</div>`;

    // Recent Ledger
    const recentEntries = [...state.journalEntries]
      .sort((a, b) => (b.date > a.date ? 1 : b.date < a.date ? -1 : b.entryNumber.localeCompare(a.entryNumber)))
      .slice(0, 6);

    document.getElementById("dashboardRecentLedger").innerHTML = recentEntries.length
      ? `<table class="data-table">
          <thead><tr><th>Date</th><th>Entry</th><th>Memo</th><th class="num">Amount</th></tr></thead>
          <tbody>
            ${recentEntries
              .map((je) => {
                const amt = je.lines.reduce((s, l) => s + l.debit, 0);
                return `<tr>
                  <td>${esc(je.date)}</td>
                  <td><span class="badge badge-neutral">${esc(je.entryNumber)}</span></td>
                  <td>${esc(je.memo)}</td>
                  <td class="num">${fmtMoney(amt)}</td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>`
      : `<div class="empty-state">No journal postings yet.</div>`;
  }

  document.getElementById("dashboardAccounts").addEventListener("click", (e) => {
    const row = e.target.closest("[data-open-account]");
    if (!row) return;
    selectedAccountDetailId = row.dataset.openAccount;
    navigateTo("accounts");
  });

  function renderCashflowChart() {
    const container = document.getElementById("cashflowChart");
    const buckets = {};
    const now = new Date();
    for (let i = 5; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
      const label = d.toLocaleDateString(undefined, { month: "short", year: "2-digit" });
      buckets[key] = { key, label, rev: 0, exp: 0 };
    }

    state.journalEntries.forEach((je) => {
      const key = je.date.slice(0, 7);
      if (!buckets[key]) return;
      je.lines.forEach((l) => {
        const acc = getAccount(l.accountId);
        if (!acc) return;
        if (acc.type === "Revenue") buckets[key].rev += (l.credit || 0) - (l.debit || 0);
        if (acc.type === "Expense") buckets[key].exp += (l.debit || 0) - (l.credit || 0);
      });
    });

    const list = Object.values(buckets);
    const maxVal = Math.max(100, ...list.map((b) => Math.max(b.rev, b.exp)));
    const w = 560;
    const h = 210;
    const padL = 16;
    const padB = 28;
    const padT = 16;
    const chartH = h - padB - padT;
    const groupW = (w - padL * 2) / list.length;

    const bars = list
      .map((b, idx) => {
        const x0 = padL + idx * groupW + groupW * 0.18;
        const barW = Math.max(12, groupW * 0.28);
        const revH = Math.max(2, (Math.max(0, b.rev) / maxVal) * chartH);
        const expH = Math.max(2, (Math.max(0, b.exp) / maxVal) * chartH);
        const revY = padT + chartH - revH;
        const expY = padT + chartH - expH;
        const labelX = padL + idx * groupW + groupW / 2;

        return `
          <g>
            <rect x="${x0}" y="${revY}" width="${barW}" height="${revH}" rx="4" fill="#4f46e5">
              <title>${b.label} Revenue: ${fmtMoney(b.rev)}</title>
            </rect>
            <rect x="${x0 + barW + 4}" y="${expY}" width="${barW}" height="${expH}" rx="4" fill="#f97316">
              <title>${b.label} Expenses: ${fmtMoney(b.exp)}</title>
            </rect>
            <text x="${labelX}" y="${h - 8}" text-anchor="middle" font-size="11" fill="#64748b">${esc(b.label)}</text>
          </g>`;
      })
      .join("");

    container.innerHTML = `
      <svg viewBox="0 0 ${w} ${h}" width="100%" height="220" role="img" aria-label="Monthly Revenue vs Expenses">
        <line x1="${padL}" y1="${padT + chartH}" x2="${w - padL}" y2="${padT + chartH}" stroke="#e2e8f0" stroke-width="1" />
        <line x1="${padL}" y1="${padT + chartH / 2}" x2="${w - padL}" y2="${padT + chartH / 2}" stroke="#f1f5f9" stroke-dasharray="4 4" />
        ${bars}
      </svg>`;
  }

  // ---------- INVOICES ----------
  function renderInvoices() {
    const query = document.getElementById("invoiceSearch").value.trim().toLowerCase();
    const statusFilter = document.getElementById("invoiceStatusFilter").value;

    const totalInvoiced = state.invoices
      .filter((i) => i.status !== "Draft")
      .reduce((s, i) => s + i.total, 0);
    const totalCollected = state.invoices.reduce((s, i) => s + i.paidAmount, 0);
    const totalOutstanding = round2(totalInvoiced - totalCollected);
    const overdueCount = state.invoices.filter((i) => computeInvoiceDisplayStatus(i) === "Overdue").length;

    document.getElementById("invoiceSummaryStrip").innerHTML = `
      <div class="strip-item"><div class="label">Issued Total</div><div class="val">${fmtMoney(totalInvoiced)}</div></div>
      <div class="strip-item"><div class="label">Collected</div><div class="val" style="color:var(--success)">${fmtMoney(totalCollected)}</div></div>
      <div class="strip-item"><div class="label">Outstanding</div><div class="val">${fmtMoney(totalOutstanding)}</div></div>
      <div class="strip-item"><div class="label">Overdue Invoices</div><div class="val" style="color:${overdueCount ? "var(--danger)" : "inherit"}">${overdueCount}</div></div>
    `;

    const filtered = state.invoices
      .filter((inv) => {
        const st = computeInvoiceDisplayStatus(inv);
        if (statusFilter !== "all" && st !== statusFilter) return false;
        if (query && !`${inv.number} ${inv.customer}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => b.issueDate.localeCompare(a.issueDate));

    const tbody = document.getElementById("invoicesTableBody");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state">No invoices match your filter.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((inv) => {
        const st = computeInvoiceDisplayStatus(inv);
        const bal = round2(inv.total - inv.paidAmount);
        return `
          <tr>
            <td><strong>${esc(inv.number)}</strong></td>
            <td>${esc(inv.customer)}</td>
            <td>${esc(inv.issueDate)}</td>
            <td>${esc(inv.dueDate)}</td>
            <td class="num">${fmtMoney(inv.total)}</td>
            <td class="num">${fmtMoney(inv.paidAmount)}</td>
            <td class="num"><strong>${fmtMoney(bal)}</strong></td>
            <td><span class="badge badge-${st.toLowerCase()}">${st}</span></td>
            <td class="actions-col">
              <div class="row-actions">
                <button class="btn btn-secondary btn-xs" data-inv-view="${inv.id}">View / Print</button>
                ${
                  st === "Draft"
                    ? `<button class="btn btn-primary btn-xs" data-inv-send="${inv.id}">Issue</button>`
                    : bal > 0.005
                    ? `<button class="btn btn-primary btn-xs" data-inv-pay="${inv.id}">Receive Payment</button>`
                    : ""
                }
                <button class="btn btn-ghost btn-xs" data-inv-edit="${inv.id}">Edit</button>
                <button class="btn btn-ghost btn-xs" data-inv-del="${inv.id}" style="color:var(--danger)">Delete</button>
              </div>
            </td>
          </tr>`;
      })
      .join("");
  }

  document.getElementById("invoiceSearch").addEventListener("input", renderInvoices);
  document.getElementById("invoiceStatusFilter").addEventListener("change", renderInvoices);

  function openInvoiceModal(existingId = null) {
    const inv = existingId ? state.invoices.find((i) => i.id === existingId) : null;
    const revAccounts = state.accounts.filter((a) => a.type === "Revenue");
    const defaultNumber = inv ? inv.number : `INV-${state.counters.invoice}`;
    const items = inv
      ? inv.items
      : [{ description: "Professional Services", qty: 1, price: 500, taxRate: 0 }];

    openModal(inv ? `Edit ${inv.number}` : "Create New Invoice", `
      <form id="invoiceForm" class="form-stack">
        <div class="form-row-3">
          <label class="field">
            <span>Invoice #</span>
            <input type="text" class="input" id="invNumber" value="${esc(defaultNumber)}" required />
          </label>
          <label class="field">
            <span>Issue Date</span>
            <input type="date" class="input" id="invIssueDate" value="${esc(inv ? inv.issueDate : todayISO())}" required />
          </label>
          <label class="field">
            <span>Due Date</span>
            <input type="date" class="input" id="invDueDate" value="${esc(inv ? inv.dueDate : shiftDaysISO(15))}" required />
          </label>
        </div>

        <div class="form-row">
          <label class="field">
            <span>Customer Name</span>
            <input type="text" class="input" id="invCustomer" value="${esc(inv ? inv.customer : "")}" placeholder="e.g. Northwind Traders" required />
          </label>
          <label class="field">
            <span>Customer Email</span>
            <input type="email" class="input" id="invEmail" value="${esc(inv ? inv.customerEmail : "")}" placeholder="billing@customer.com" />
          </label>
        </div>

        <div class="form-row">
          <label class="field">
            <span>Revenue Account</span>
            <select class="input" id="invRevAccount">
              ${revAccounts
                .map(
                  (a) =>
                    `<option value="${a.id}" ${inv && inv.revenueAccountId === a.id ? "selected" : ""}>${esc(a.code)} — ${esc(a.name)}</option>`
                )
                .join("")}
            </select>
          </label>
          <label class="field">
            <span>Invoice Status</span>
            <select class="input" id="invStatus" ${inv && inv.paidAmount > 0 ? "disabled" : ""}>
              <option value="Sent" ${!inv || inv.status !== "Draft" ? "selected" : ""}>Issued / Sent (Posts to Ledger)</option>
              <option value="Draft" ${inv && inv.status === "Draft" ? "selected" : ""}>Save as Draft (No Ledger Posting)</option>
            </select>
          </label>
        </div>

        <div class="line-items-box">
          <div class="line-item-row line-item-header">
            <span>Description</span>
            <span>Qty</span>
            <span>Unit Price</span>
            <span>Tax %</span>
            <span class="num">Line Total</span>
            <span></span>
          </div>
          <div id="invItemsContainer"></div>
          <button type="button" class="btn btn-secondary btn-xs" id="addInvLineBtn">+ Add Line Item</button>
          <div class="totals-box" id="invTotalsPreview"></div>
        </div>

        <label class="field">
          <span>Notes / Payment Terms</span>
          <textarea class="input" id="invNotes" rows="2">${esc(inv ? inv.notes : "Thank you for your business!")}</textarea>
        </label>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="cancelModalBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">${inv ? "Update Invoice" : "Save Invoice"}</button>
        </div>
      </form>
    `);

    const container = document.getElementById("invItemsContainer");

    function addLineRow(item = { description: "", qty: 1, price: 0, taxRate: 0 }) {
      const row = document.createElement("div");
      row.className = "line-item-row";
      row.innerHTML = `
        <input type="text" class="input item-desc" value="${esc(item.description)}" placeholder="Item or service" required />
        <input type="number" class="input item-qty" value="${item.qty}" min="0.01" step="any" required />
        <input type="number" class="input item-price" value="${item.price}" min="0" step="0.01" required />
        <input type="number" class="input item-tax" value="${item.taxRate}" min="0" max="100" step="0.1" />
        <div class="num item-total" style="font-weight:600">$0.00</div>
        <button type="button" class="btn btn-ghost btn-xs remove-line-btn">&times;</button>
      `;
      container.appendChild(row);
      recalc();
    }

    function recalc() {
      let sub = 0;
      let tax = 0;
      container.querySelectorAll(".line-item-row").forEach((row) => {
        const qty = Number(row.querySelector(".item-qty").value) || 0;
        const price = Number(row.querySelector(".item-price").value) || 0;
        const rate = Number(row.querySelector(".item-tax").value) || 0;
        const lineSub = round2(qty * price);
        const lineTax = round2(lineSub * (rate / 100));
        sub = round2(sub + lineSub);
        tax = round2(tax + lineTax);
        row.querySelector(".item-total").textContent = fmtMoney(lineSub + lineTax);
      });
      const grand = round2(sub + tax);
      document.getElementById("invTotalsPreview").innerHTML = `
        <div>Subtotal: <strong>${fmtMoney(sub)}</strong></div>
        <div>Tax: <strong>${fmtMoney(tax)}</strong></div>
        <div class="grand">Total: ${fmtMoney(grand)}</div>
      `;
    }

    items.forEach(addLineRow);
    container.addEventListener("input", recalc);
    container.addEventListener("click", (e) => {
      if (e.target.classList.contains("remove-line-btn")) {
        if (container.querySelectorAll(".line-item-row").length > 1) {
          e.target.closest(".line-item-row").remove();
          recalc();
        }
      }
    });
    document.getElementById("addInvLineBtn").addEventListener("click", () => addLineRow());
    document.getElementById("cancelModalBtn").addEventListener("click", closeModal);

    document.getElementById("invoiceForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const parsedItems = [];
      let subtotal = 0;
      let taxTotal = 0;

      container.querySelectorAll(".line-item-row").forEach((row) => {
        const description = row.querySelector(".item-desc").value.trim();
        const qty = Number(row.querySelector(".item-qty").value) || 0;
        const price = Number(row.querySelector(".item-price").value) || 0;
        const taxRate = Number(row.querySelector(".item-tax").value) || 0;
        const lineSub = round2(qty * price);
        const lineTax = round2(lineSub * (taxRate / 100));
        subtotal = round2(subtotal + lineSub);
        taxTotal = round2(taxTotal + lineTax);
        parsedItems.push({ description, qty, price, taxRate });
      });

      const total = round2(subtotal + taxTotal);
      if (total <= 0) {
        toast("Invoice total must be greater than zero.", "error");
        return;
      }

      const selectedStatus = document.getElementById("invStatus").value;
      const number = document.getElementById("invNumber").value.trim();
      const issueDate = document.getElementById("invIssueDate").value;
      const dueDate = document.getElementById("invDueDate").value;
      const customer = document.getElementById("invCustomer").value.trim();
      const customerEmail = document.getElementById("invEmail").value.trim();
      const revenueAccountId = document.getElementById("invRevAccount").value;
      const notes = document.getElementById("invNotes").value.trim();

      const target = inv || {
        id: uid("inv"),
        paidAmount: 0,
      };

      if (inv && total < inv.paidAmount) {
        toast(`Total cannot be less than already paid amount (${fmtMoney(inv.paidAmount)}).`, "error");
        return;
      }

      target.number = number;
      target.issueDate = issueDate;
      target.dueDate = dueDate;
      target.customer = customer;
      target.customerEmail = customerEmail;
      target.revenueAccountId = revenueAccountId;
      target.notes = notes;
      target.items = parsedItems;
      target.subtotal = subtotal;
      target.taxTotal = taxTotal;
      target.total = total;
      target.status = inv && inv.paidAmount > 0 ? computeInvoiceDisplayStatus(target) : selectedStatus;

      if (!inv) {
        state.invoices.push(target);
        state.counters.invoice++;
      }

      // Sync journal entry
      removeJournalBySource("Invoice", target.id);
      if (target.status !== "Draft") {
        const jeLines = [
          { accountId: "acc_ar", description: `${target.number} receivable`, debit: target.total, credit: 0 },
          { accountId: target.revenueAccountId, description: `${target.number} revenue`, debit: 0, credit: target.subtotal },
        ];
        if (target.taxTotal > 0) {
          jeLines.push({
            accountId: "acc_tax",
            description: `Tax on ${target.number}`,
            debit: 0,
            credit: target.taxTotal,
          });
        }
        postJournalEntry({
          date: target.issueDate,
          source: "Invoice",
          sourceId: target.id,
          memo: `Invoice ${target.number} — ${target.customer}`,
          lines: jeLines,
        });
      }

      saveState();
      closeModal();
      renderAll();
      toast(inv ? `Invoice ${target.number} updated.` : `Invoice ${target.number} created.`);
    });
  }

  function viewInvoiceModal(invoiceId) {
    const inv = state.invoices.find((i) => i.id === invoiceId);
    if (!inv) return;
    const st = computeInvoiceDisplayStatus(inv);
    const bal = round2(inv.total - inv.paidAmount);

    openModal(`Invoice ${inv.number}`, `
      <div class="invoice-preview">
        <div class="inv-top">
          <div>
            <div style="font-size:18px;font-weight:700">${esc(state.settings.companyName)}</div>
            <div class="muted-text" style="font-size:12.5px">${esc(state.settings.address)}</div>
            <div class="muted-text" style="font-size:12.5px">${esc(state.settings.email)} ${state.settings.taxId ? "&bull; " + esc(state.settings.taxId) : ""}</div>
          </div>
          <div style="text-align:right">
            <div class="inv-title-big">INVOICE</div>
            <div><strong>${esc(inv.number)}</strong></div>
            <span class="badge badge-${st.toLowerCase()}">${st}</span>
          </div>
        </div>

        <div class="inv-meta-grid">
          <div>
            <div class="muted-text" style="font-size:11.5px;text-transform:uppercase;font-weight:600">Bill To</div>
            <div style="font-weight:700;font-size:15px">${esc(inv.customer)}</div>
            <div class="muted-text">${esc(inv.customerEmail || "—")}</div>
          </div>
          <div style="text-align:right">
            <div><strong>Issue Date:</strong> ${esc(inv.issueDate)}</div>
            <div><strong>Due Date:</strong> ${esc(inv.dueDate)}</div>
            <div><strong>Balance Due:</strong> ${fmtMoney(bal)}</div>
          </div>
        </div>

        <table class="data-table">
          <thead>
            <tr>
              <th>Description</th>
              <th class="num">Qty</th>
              <th class="num">Unit Price</th>
              <th class="num">Tax</th>
              <th class="num">Line Total</th>
            </tr>
          </thead>
          <tbody>
            ${inv.items
              .map((it) => {
                const sub = round2(it.qty * it.price);
                const tax = round2(sub * ((it.taxRate || 0) / 100));
                return `<tr>
                  <td>${esc(it.description)}</td>
                  <td class="num">${it.qty}</td>
                  <td class="num">${fmtMoney(it.price)}</td>
                  <td class="num">${it.taxRate || 0}%</td>
                  <td class="num">${fmtMoney(sub + tax)}</td>
                </tr>`;
              })
              .join("")}
          </tbody>
        </table>

        <div class="totals-box" style="margin-top:16px">
          <div>Subtotal: <strong>${fmtMoney(inv.subtotal)}</strong></div>
          <div>Tax: <strong>${fmtMoney(inv.taxTotal)}</strong></div>
          <div>Total: <strong>${fmtMoney(inv.total)}</strong></div>
          <div>Paid: <strong>${fmtMoney(inv.paidAmount)}</strong></div>
          <div class="grand">Balance Due: ${fmtMoney(bal)}</div>
        </div>

        ${inv.notes ? `<p class="muted-text" style="margin-top:16px;font-size:12.5px"><strong>Notes:</strong> ${esc(inv.notes)}</p>` : ""}

        <div class="form-actions no-print">
          <button type="button" class="btn btn-secondary" onclick="window.print()">Print / Save PDF</button>
          <button type="button" class="btn btn-primary" id="closePreviewBtn">Done</button>
        </div>
      </div>
    `);

    document.getElementById("closePreviewBtn").addEventListener("click", closeModal);
  }

  document.getElementById("newInvoiceBtn").addEventListener("click", () => openInvoiceModal());
  document.getElementById("quickInvoiceBtn").addEventListener("click", () => openInvoiceModal());

  document.getElementById("invoicesTableBody").addEventListener("click", (e) => {
    const viewBtn = e.target.closest("[data-inv-view]");
    if (viewBtn) return viewInvoiceModal(viewBtn.dataset.invView);

    const editBtn = e.target.closest("[data-inv-edit]");
    if (editBtn) return openInvoiceModal(editBtn.dataset.invEdit);

    const payBtn = e.target.closest("[data-inv-pay]");
    if (payBtn) return openPaymentModal("Received", payBtn.dataset.invPay);

    const sendBtn = e.target.closest("[data-inv-send]");
    if (sendBtn) {
      const inv = state.invoices.find((i) => i.id === sendBtn.dataset.invSend);
      if (!inv) return;
      inv.status = "Sent";
      removeJournalBySource("Invoice", inv.id);
      const jeLines = [
        { accountId: "acc_ar", description: `${inv.number} receivable`, debit: inv.total, credit: 0 },
        { accountId: inv.revenueAccountId, description: `${inv.number} revenue`, debit: 0, credit: inv.subtotal },
      ];
      if (inv.taxTotal > 0) {
        jeLines.push({ accountId: "acc_tax", description: `Tax on ${inv.number}`, debit: 0, credit: inv.taxTotal });
      }
      postJournalEntry({
        date: inv.issueDate,
        source: "Invoice",
        sourceId: inv.id,
        memo: `Invoice ${inv.number} — ${inv.customer}`,
        lines: jeLines,
      });
      saveState();
      renderAll();
      toast(`Invoice ${inv.number} issued and posted to ledger.`);
      return;
    }

    const delBtn = e.target.closest("[data-inv-del]");
    if (delBtn) {
      const inv = state.invoices.find((i) => i.id === delBtn.dataset.invDel);
      if (!inv) return;
      const linkedPays = state.payments.filter((p) => p.docType === "Invoice" && p.docId === inv.id);
      if (linkedPays.length) {
        toast("Delete linked payments first before deleting this invoice.", "error");
        return;
      }
      if (!confirm(`Delete invoice ${inv.number}?`)) return;
      state.invoices = state.invoices.filter((i) => i.id !== inv.id);
      removeJournalBySource("Invoice", inv.id);
      saveState();
      renderAll();
      toast(`Invoice ${inv.number} deleted.`);
    }
  });

  // ---------- BILLS ----------
  function renderBills() {
    const query = document.getElementById("billSearch").value.trim().toLowerCase();
    const statusFilter = document.getElementById("billStatusFilter").value;

    const totalBilled = state.bills.reduce((s, b) => s + b.total, 0);
    const totalPaid = state.bills.reduce((s, b) => s + b.paidAmount, 0);
    const totalPayable = round2(totalBilled - totalPaid);
    const overdueCount = state.bills.filter((b) => computeBillDisplayStatus(b) === "Overdue").length;

    document.getElementById("billSummaryStrip").innerHTML = `
      <div class="strip-item"><div class="label">Total Billed</div><div class="val">${fmtMoney(totalBilled)}</div></div>
      <div class="strip-item"><div class="label">Paid</div><div class="val" style="color:var(--success)">${fmtMoney(totalPaid)}</div></div>
      <div class="strip-item"><div class="label">Payable Balance</div><div class="val">${fmtMoney(totalPayable)}</div></div>
      <div class="strip-item"><div class="label">Overdue Bills</div><div class="val" style="color:${overdueCount ? "var(--danger)" : "inherit"}">${overdueCount}</div></div>
    `;

    const filtered = state.bills
      .filter((b) => {
        const st = computeBillDisplayStatus(b);
        if (statusFilter !== "all" && st !== statusFilter) return false;
        if (query && !`${b.number} ${b.vendor} ${b.notes}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => b.billDate.localeCompare(a.billDate));

    const tbody = document.getElementById("billsTableBody");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="10"><div class="empty-state">No bills found.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((b) => {
        const st = computeBillDisplayStatus(b);
        const bal = round2(b.total - b.paidAmount);
        const expAcc = getAccount(b.expenseAccountId);
        return `
          <tr>
            <td><strong>${esc(b.number)}</strong></td>
            <td>${esc(b.vendor)}</td>
            <td>${esc(expAcc ? expAcc.name : "—")}</td>
            <td>${esc(b.billDate)}</td>
            <td>${esc(b.dueDate)}</td>
            <td class="num">${fmtMoney(b.total)}</td>
            <td class="num">${fmtMoney(b.paidAmount)}</td>
            <td class="num"><strong>${fmtMoney(bal)}</strong></td>
            <td><span class="badge badge-${st === "Unpaid" ? "warning" : st.toLowerCase()}">${st}</span></td>
            <td class="actions-col">
              <div class="row-actions">
                ${bal > 0.005 ? `<button class="btn btn-primary btn-xs" data-bill-pay="${b.id}">Pay Bill</button>` : ""}
                <button class="btn btn-ghost btn-xs" data-bill-del="${b.id}" style="color:var(--danger)">Delete</button>
              </div>
            </td>
          </tr>`;
      })
      .join("");
  }

  document.getElementById("billSearch").addEventListener("input", renderBills);
  document.getElementById("billStatusFilter").addEventListener("change", renderBills);

  function openBillModal() {
    const expAccounts = state.accounts.filter((a) => a.type === "Expense");
    openModal("Record Vendor Bill", `
      <form id="billForm" class="form-stack">
        <div class="form-row-3">
          <label class="field">
            <span>Bill #</span>
            <input type="text" class="input" id="billNumber" value="BILL-${state.counters.bill}" required />
          </label>
          <label class="field">
            <span>Bill Date</span>
            <input type="date" class="input" id="billDate" value="${todayISO()}" required />
          </label>
          <label class="field">
            <span>Due Date</span>
            <input type="date" class="input" id="billDueDate" value="${shiftDaysISO(15)}" required />
          </label>
        </div>

        <div class="form-row">
          <label class="field">
            <span>Vendor Name</span>
            <input type="text" class="input" id="billVendor" placeholder="e.g. Metro Workspace" required />
          </label>
          <label class="field">
            <span>Expense Account (Debit)</span>
            <select class="input" id="billExpAccount">
              ${expAccounts.map((a) => `<option value="${a.id}">${esc(a.code)} — ${esc(a.name)}</option>`).join("")}
            </select>
          </label>
        </div>

        <div class="form-row">
          <label class="field">
            <span>Total Amount</span>
            <input type="number" class="input" id="billTotal" min="0.01" step="0.01" placeholder="0.00" required />
          </label>
          <label class="field">
            <span>Description / Memo</span>
            <input type="text" class="input" id="billNotes" placeholder="What is this bill for?" required />
          </label>
        </div>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="cancelBillBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">Save &amp; Post to Payable</button>
        </div>
      </form>
    `, { small: true });

    document.getElementById("cancelBillBtn").addEventListener("click", closeModal);
    document.getElementById("billForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const total = round2(Number(document.getElementById("billTotal").value));
      if (total <= 0) return toast("Amount must be positive.", "error");

      const bill = {
        id: uid("bill"),
        number: document.getElementById("billNumber").value.trim(),
        vendor: document.getElementById("billVendor").value.trim(),
        expenseAccountId: document.getElementById("billExpAccount").value,
        billDate: document.getElementById("billDate").value,
        dueDate: document.getElementById("billDueDate").value,
        notes: document.getElementById("billNotes").value.trim(),
        total,
        paidAmount: 0,
        status: "Unpaid",
      };

      state.bills.push(bill);
      state.counters.bill++;

      postJournalEntry({
        date: bill.billDate,
        source: "Bill",
        sourceId: bill.id,
        memo: `Bill ${bill.number} — ${bill.vendor}`,
        lines: [
          { accountId: bill.expenseAccountId, description: bill.notes, debit: bill.total, credit: 0 },
          { accountId: "acc_ap", description: `${bill.number} payable`, debit: 0, credit: bill.total },
        ],
      });

      saveState();
      closeModal();
      renderAll();
      toast(`Bill ${bill.number} recorded.`);
    });
  }

  document.getElementById("newBillBtn").addEventListener("click", openBillModal);
  document.getElementById("billsTableBody").addEventListener("click", (e) => {
    const payBtn = e.target.closest("[data-bill-pay]");
    if (payBtn) return openPaymentModal("Sent", payBtn.dataset.billPay);

    const delBtn = e.target.closest("[data-bill-del]");
    if (delBtn) {
      const bill = state.bills.find((b) => b.id === delBtn.dataset.billDel);
      if (!bill) return;
      const linkedPays = state.payments.filter((p) => p.docType === "Bill" && p.docId === bill.id);
      if (linkedPays.length) {
        toast("Delete linked payments first before deleting this bill.", "error");
        return;
      }
      if (!confirm(`Delete bill ${bill.number}?`)) return;
      state.bills = state.bills.filter((b) => b.id !== bill.id);
      removeJournalBySource("Bill", bill.id);
      saveState();
      renderAll();
      toast(`Bill ${bill.number} deleted.`);
    }
  });

  // ---------- PAYMENTS ----------
  function renderPayments() {
    const query = document.getElementById("paymentSearch").value.trim().toLowerCase();
    const typeFilter = document.getElementById("paymentTypeFilter").value;

    const totalIn = state.payments.filter((p) => p.type === "Received").reduce((s, p) => s + p.amount, 0);
    const totalOut = state.payments.filter((p) => p.type === "Sent").reduce((s, p) => s + p.amount, 0);
    const netFlow = round2(totalIn - totalOut);

    document.getElementById("paymentSummaryStrip").innerHTML = `
      <div class="strip-item"><div class="label">Payments Received</div><div class="val" style="color:var(--success)">${fmtMoney(totalIn)}</div></div>
      <div class="strip-item"><div class="label">Payments Sent</div><div class="val" style="color:var(--danger)">${fmtMoney(totalOut)}</div></div>
      <div class="strip-item"><div class="label">Net Payment Flow</div><div class="val">${fmtMoney(netFlow)}</div></div>
    `;

    const filtered = state.payments
      .filter((p) => {
        if (typeFilter !== "all" && p.type !== typeFilter) return false;
        if (query && !`${p.party} ${p.docNumber} ${p.reference}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const tbody = document.getElementById("paymentsTableBody");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="9"><div class="empty-state">No payments recorded.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((p) => {
        const cashAcc = getAccount(p.cashAccountId);
        return `
          <tr>
            <td>${esc(p.date)}</td>
            <td><span class="badge ${p.type === "Received" ? "badge-paid" : "badge-warning"}">${esc(p.type)}</span></td>
            <td><strong>${esc(p.party)}</strong></td>
            <td>${esc(p.docNumber || "Direct")}</td>
            <td>${esc(p.method)}</td>
            <td>${esc(cashAcc ? cashAcc.name : "—")}</td>
            <td>${esc(p.reference || "—")}</td>
            <td class="num"><strong>${fmtMoney(p.amount)}</strong></td>
            <td class="actions-col">
              <button class="btn btn-ghost btn-xs" data-pay-del="${p.id}" style="color:var(--danger)">Void</button>
            </td>
          </tr>`;
      })
      .join("");
  }

  document.getElementById("paymentSearch").addEventListener("input", renderPayments);
  document.getElementById("paymentTypeFilter").addEventListener("change", renderPayments);

  function openPaymentModal(type = "Received", preselectedDocId = null) {
    const isRecv = type === "Received";
    const docs = isRecv
      ? state.invoices.filter((i) => i.status !== "Draft" && round2(i.total - i.paidAmount) > 0.005)
      : state.bills.filter((b) => round2(b.total - b.paidAmount) > 0.005);

    if (!docs.length) {
      toast(isRecv ? "No open unpaid invoices found." : "No open unpaid bills found.", "error");
      return;
    }

    const cashAccounts = state.accounts.filter((a) => a.type === "Asset" && a.id !== "acc_ar");
    const chosenDoc = docs.find((d) => d.id === preselectedDocId) || docs[0];
    const defaultAmt = round2(chosenDoc.total - chosenDoc.paidAmount);

    openModal(isRecv ? "Receive Customer Payment" : "Pay Vendor Bill", `
      <form id="paymentForm" class="form-stack">
        <label class="field">
          <span>${isRecv ? "Select Open Invoice" : "Select Open Bill"}</span>
          <select class="input" id="payDocSelect">
            ${docs
              .map((d) => {
                const bal = round2(d.total - d.paidAmount);
                const party = isRecv ? d.customer : d.vendor;
                return `<option value="${d.id}" data-bal="${bal}" ${d.id === chosenDoc.id ? "selected" : ""}>${esc(d.number)} — ${esc(party)} (Due: ${fmtMoney(bal)})</option>`;
              })
              .join("")}
          </select>
        </label>

        <div class="form-row">
          <label class="field">
            <span>Payment Date</span>
            <input type="date" class="input" id="payDate" value="${todayISO()}" required />
          </label>
          <label class="field">
            <span>Amount</span>
            <input type="number" class="input" id="payAmount" value="${defaultAmt}" min="0.01" step="0.01" required />
          </label>
        </div>

        <div class="form-row">
          <label class="field">
            <span>${isRecv ? "Deposit To (Debit)" : "Pay From (Credit)"}</span>
            <select class="input" id="payCashAcc">
              ${cashAccounts
                .map(
                  (a) =>
                    `<option value="${a.id}" ${a.id === "acc_bank" ? "selected" : ""}>${esc(a.code)} — ${esc(a.name)}</option>`
                )
                .join("")}
            </select>
          </label>
          <label class="field">
            <span>Payment Method</span>
            <select class="input" id="payMethod">
              <option>Bank Transfer</option>
              <option>Card</option>
              <option>Cash</option>
              <option>Check</option>
            </select>
          </label>
        </div>

        <label class="field">
          <span>Reference / Transaction ID</span>
          <input type="text" class="input" id="payRef" placeholder="e.g. WIRE-4821" />
        </label>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="cancelPayBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">${isRecv ? "Record Receipt" : "Record Payment"}</button>
        </div>
      </form>
    `, { small: true });

    const docSelect = document.getElementById("payDocSelect");
    const amtInput = document.getElementById("payAmount");

    docSelect.addEventListener("change", () => {
      const opt = docSelect.options[docSelect.selectedIndex];
      amtInput.value = opt.dataset.bal;
    });
    document.getElementById("cancelPayBtn").addEventListener("click", closeModal);

    document.getElementById("paymentForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const docId = docSelect.value;
      const doc = docs.find((d) => d.id === docId);
      const amount = round2(Number(amtInput.value));
      const balance = round2(doc.total - doc.paidAmount);

      if (amount <= 0 || amount > balance + 0.005) {
        toast(`Payment must be between 0.01 and ${fmtMoney(balance)}.`, "error");
        return;
      }

      const cashAccountId = document.getElementById("payCashAcc").value;
      const date = document.getElementById("payDate").value;
      const method = document.getElementById("payMethod").value;
      const reference = document.getElementById("payRef").value.trim();

      const pay = {
        id: uid("pay"),
        date,
        type,
        party: isRecv ? doc.customer : doc.vendor,
        docType: isRecv ? "Invoice" : "Bill",
        docId: doc.id,
        docNumber: doc.number,
        method,
        cashAccountId,
        reference,
        amount,
      };
      state.payments.push(pay);

      doc.paidAmount = round2(doc.paidAmount + amount);
      doc.status = isRecv ? computeInvoiceDisplayStatus(doc) : computeBillDisplayStatus(doc);

      if (isRecv) {
        postJournalEntry({
          date,
          source: "Payment",
          sourceId: pay.id,
          memo: `Payment received for ${doc.number} (${doc.customer})`,
          lines: [
            { accountId: cashAccountId, description: reference || doc.number, debit: amount, credit: 0 },
            { accountId: "acc_ar", description: doc.number, debit: 0, credit: amount },
          ],
        });
      } else {
        postJournalEntry({
          date,
          source: "Payment",
          sourceId: pay.id,
          memo: `Payment sent for ${doc.number} (${doc.vendor})`,
          lines: [
            { accountId: "acc_ap", description: doc.number, debit: amount, credit: 0 },
            { accountId: cashAccountId, description: reference || doc.number, debit: 0, credit: amount },
          ],
        });
      }

      saveState();
      closeModal();
      renderAll();
      toast(`${isRecv ? "Payment received" : "Bill paid"}: ${fmtMoney(amount)}.`);
    });
  }

  document.getElementById("recordCustomerPaymentBtn").addEventListener("click", () => openPaymentModal("Received"));
  document.getElementById("recordVendorPaymentBtn").addEventListener("click", () => openPaymentModal("Sent"));

  document.getElementById("paymentsTableBody").addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-pay-del]");
    if (!delBtn) return;
    const pay = state.payments.find((p) => p.id === delBtn.dataset.payDel);
    if (!pay) return;
    if (!confirm(`Void payment of ${fmtMoney(pay.amount)} (${pay.party})?`)) return;

    if (pay.docType === "Invoice") {
      const inv = state.invoices.find((i) => i.id === pay.docId);
      if (inv) {
        inv.paidAmount = Math.max(0, round2(inv.paidAmount - pay.amount));
        inv.status = computeInvoiceDisplayStatus(inv);
      }
    } else if (pay.docType === "Bill") {
      const bill = state.bills.find((b) => b.id === pay.docId);
      if (bill) {
        bill.paidAmount = Math.max(0, round2(bill.paidAmount - pay.amount));
        bill.status = computeBillDisplayStatus(bill);
      }
    }

    state.payments = state.payments.filter((p) => p.id !== pay.id);
    removeJournalBySource("Payment", pay.id);
    saveState();
    renderAll();
    toast("Payment voided and ledger reversed.");
  });

  // ---------- EXPENSES ----------
  function renderExpenses() {
    const catSelect = document.getElementById("expenseCategoryFilter");
    const prevVal = catSelect.value;
    const expAccounts = state.accounts.filter((a) => a.type === "Expense");
    catSelect.innerHTML =
      `<option value="all">All Expense Accounts</option>` +
      expAccounts.map((a) => `<option value="${a.id}">${esc(a.code)} — ${esc(a.name)}</option>`).join("");
    if ([...catSelect.options].some((o) => o.value === prevVal)) catSelect.value = prevVal;

    const query = document.getElementById("expenseSearch").value.trim().toLowerCase();
    const catFilter = catSelect.value;

    const totalExp = state.expenses.reduce((s, ex) => s + ex.amount, 0);
    const thisMonthPrefix = todayISO().slice(0, 7);
    const monthExp = state.expenses
      .filter((ex) => ex.date.startsWith(thisMonthPrefix))
      .reduce((s, ex) => s + ex.amount, 0);

    document.getElementById("expenseSummaryStrip").innerHTML = `
      <div class="strip-item"><div class="label">Total Direct Expenses</div><div class="val">${fmtMoney(totalExp)}</div></div>
      <div class="strip-item"><div class="label">This Month</div><div class="val">${fmtMoney(monthExp)}</div></div>
      <div class="strip-item"><div class="label">Entries</div><div class="val">${state.expenses.length}</div></div>
    `;

    const filtered = state.expenses
      .filter((ex) => {
        if (catFilter !== "all" && ex.expenseAccountId !== catFilter) return false;
        if (query && !`${ex.payee} ${ex.description}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => b.date.localeCompare(a.date));

    const tbody = document.getElementById("expensesTableBody");
    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state">No direct expenses recorded.</div></td></tr>`;
      return;
    }

    tbody.innerHTML = filtered
      .map((ex) => {
        const expAcc = getAccount(ex.expenseAccountId);
        const cashAcc = getAccount(ex.cashAccountId);
        return `
          <tr>
            <td>${esc(ex.date)}</td>
            <td><strong>${esc(ex.payee)}</strong></td>
            <td>${esc(expAcc ? expAcc.name : "—")}</td>
            <td>${esc(cashAcc ? cashAcc.name : "—")}</td>
            <td>${esc(ex.description)}</td>
            <td class="num"><strong>${fmtMoney(ex.amount)}</strong></td>
            <td class="actions-col">
              <button class="btn btn-ghost btn-xs" data-exp-del="${ex.id}" style="color:var(--danger)">Delete</button>
            </td>
          </tr>`;
      })
      .join("");
  }

  document.getElementById("expenseSearch").addEventListener("input", renderExpenses);
  document.getElementById("expenseCategoryFilter").addEventListener("change", renderExpenses);

  function openExpenseModal() {
    const expAccounts = state.accounts.filter((a) => a.type === "Expense");
    const cashAccounts = state.accounts.filter((a) => a.type === "Asset" && a.id !== "acc_ar");

    openModal("Record Direct Expense", `
      <form id="expenseForm" class="form-stack">
        <div class="form-row">
          <label class="field">
            <span>Date</span>
            <input type="date" class="input" id="expDate" value="${todayISO()}" required />
          </label>
          <label class="field">
            <span>Amount</span>
            <input type="number" class="input" id="expAmount" min="0.01" step="0.01" placeholder="0.00" required />
          </label>
        </div>

        <label class="field">
          <span>Payee / Vendor</span>
          <input type="text" class="input" id="expPayee" placeholder="e.g. Adobe, Amazon, Electric Co." required />
        </label>

        <div class="form-row">
          <label class="field">
            <span>Expense Account (Debit)</span>
            <select class="input" id="expCategory">
              ${expAccounts.map((a) => `<option value="${a.id}">${esc(a.code)} — ${esc(a.name)}</option>`).join("")}
            </select>
          </label>
          <label class="field">
            <span>Paid From (Credit)</span>
            <select class="input" id="expCashAcc">
              ${cashAccounts
                .map(
                  (a) =>
                    `<option value="${a.id}" ${a.id === "acc_bank" ? "selected" : ""}>${esc(a.code)} — ${esc(a.name)}</option>`
                )
                .join("")}
            </select>
          </label>
        </div>

        <label class="field">
          <span>Description</span>
          <input type="text" class="input" id="expDesc" placeholder="Brief note" required />
        </label>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="cancelExpBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">Save Expense</button>
        </div>
      </form>
    `, { small: true });

    document.getElementById("cancelExpBtn").addEventListener("click", closeModal);
    document.getElementById("expenseForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const amount = round2(Number(document.getElementById("expAmount").value));
      if (amount <= 0) return toast("Amount must be greater than zero.", "error");

      const ex = {
        id: uid("exp"),
        date: document.getElementById("expDate").value,
        payee: document.getElementById("expPayee").value.trim(),
        expenseAccountId: document.getElementById("expCategory").value,
        cashAccountId: document.getElementById("expCashAcc").value,
        description: document.getElementById("expDesc").value.trim(),
        amount,
      };
      state.expenses.push(ex);

      postJournalEntry({
        date: ex.date,
        source: "Expense",
        sourceId: ex.id,
        memo: `Expense — ${ex.payee}: ${ex.description}`,
        lines: [
          { accountId: ex.expenseAccountId, description: ex.description, debit: ex.amount, credit: 0 },
          { accountId: ex.cashAccountId, description: `Paid to ${ex.payee}`, debit: 0, credit: ex.amount },
        ],
      });

      saveState();
      closeModal();
      renderAll();
      toast(`Expense (${fmtMoney(ex.amount)}) recorded.`);
    });
  }

  document.getElementById("newExpenseBtn").addEventListener("click", openExpenseModal);
  document.getElementById("quickExpenseBtn").addEventListener("click", openExpenseModal);

  document.getElementById("expensesTableBody").addEventListener("click", (e) => {
    const delBtn = e.target.closest("[data-exp-del]");
    if (!delBtn) return;
    const ex = state.expenses.find((x) => x.id === delBtn.dataset.expDel);
    if (!ex) return;
    if (!confirm(`Delete expense "${ex.payee}" (${fmtMoney(ex.amount)})?`)) return;
    state.expenses = state.expenses.filter((x) => x.id !== ex.id);
    removeJournalBySource("Expense", ex.id);
    saveState();
    renderAll();
    toast("Expense deleted.");
  });

  // ---------- ACCOUNTS & ACCOUNT DETAILED STATEMENT ----------
  function renderAccountsView() {
    const listPanel = document.getElementById("accountsListPanel");
    const detailPanel = document.getElementById("accountDetailPanel");

    if (selectedAccountDetailId) {
      listPanel.classList.add("hidden");
      detailPanel.classList.remove("hidden");
      renderAccountDetail(selectedAccountDetailId);
      return;
    }

    listPanel.classList.remove("hidden");
    detailPanel.classList.add("hidden");

    const stats = computeAccountStats();
    const byType = (t) =>
      Object.values(stats)
        .filter((s) => s.account.type === t)
        .reduce((sum, s) => sum + s.balance, 0);

    document.getElementById("accountSummaryStrip").innerHTML = `
      <div class="strip-item"><div class="label">Total Assets</div><div class="val">${fmtMoney(byType("Asset"))}</div></div>
      <div class="strip-item"><div class="label">Total Liabilities</div><div class="val">${fmtMoney(byType("Liability"))}</div></div>
      <div class="strip-item"><div class="label">Equity</div><div class="val">${fmtMoney(byType("Equity"))}</div></div>
      <div class="strip-item"><div class="label">Revenue</div><div class="val" style="color:var(--success)">${fmtMoney(byType("Revenue"))}</div></div>
      <div class="strip-item"><div class="label">Expenses</div><div class="val" style="color:var(--danger)">${fmtMoney(byType("Expense"))}</div></div>
    `;

    const query = document.getElementById("accountSearch").value.trim().toLowerCase();
    const typeFilter = document.getElementById("accountTypeFilter").value;

    const list = Object.values(stats)
      .filter((s) => {
        if (typeFilter !== "all" && s.account.type !== typeFilter) return false;
        if (query && !`${s.account.code} ${s.account.name}`.toLowerCase().includes(query)) return false;
        return true;
      })
      .sort((a, b) => a.account.code.localeCompare(b.account.code));

    document.getElementById("accountsTableBody").innerHTML = list
      .map(
        (s) => `
        <tr>
          <td><strong>${esc(s.account.code)}</strong></td>
          <td>
            <button class="btn-link" data-acc-detail="${s.account.id}">${esc(s.account.name)}</button>
          </td>
          <td><span class="badge badge-${s.account.type.toLowerCase()}">${esc(s.account.type)}</span></td>
          <td>${esc(s.account.normal)}</td>
          <td class="num">${fmtMoney(s.debits)}</td>
          <td class="num">${fmtMoney(s.credits)}</td>
          <td class="num"><strong>${fmtMoney(s.balance)}</strong></td>
          <td class="actions-col">
            <button class="btn btn-secondary btn-xs" data-acc-detail="${s.account.id}">View Details</button>
          </td>
        </tr>`
      )
      .join("");
  }

  document.getElementById("accountSearch").addEventListener("input", renderAccountsView);
  document.getElementById("accountTypeFilter").addEventListener("change", renderAccountsView);

  document.getElementById("accountsTableBody").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-acc-detail]");
    if (!btn) return;
    selectedAccountDetailId = btn.dataset.accDetail;
    renderAccountsView();
  });

  document.getElementById("backToAccountsBtn").addEventListener("click", () => {
    selectedAccountDetailId = null;
    renderAccountsView();
  });

  function getAccountStatementRows(accountId) {
    const acc = getAccount(accountId);
    if (!acc) return { acc: null, rows: [], totalDr: 0, totalCr: 0, ending: 0 };

    const entries = [...state.journalEntries].sort((a, b) =>
      a.date !== b.date ? a.date.localeCompare(b.date) : a.entryNumber.localeCompare(b.entryNumber)
    );

    let running = 0;
    let totalDr = 0;
    let totalCr = 0;
    const rows = [];

    entries.forEach((je) => {
      je.lines.forEach((line) => {
        if (line.accountId !== accountId) return;
        const dr = round2(line.debit || 0);
        const cr = round2(line.credit || 0);
        totalDr = round2(totalDr + dr);
        totalCr = round2(totalCr + cr);
        running =
          acc.normal === "Debit"
            ? round2(running + dr - cr)
            : round2(running + cr - dr);

        rows.push({
          date: je.date,
          entryNumber: je.entryNumber,
          source: je.source,
          memo: line.description ? `${je.memo} — ${line.description}` : je.memo,
          debit: dr,
          credit: cr,
          running,
        });
      });
    });

    return { acc, rows, totalDr, totalCr, ending: running };
  }

  function renderAccountDetail(accountId) {
    const switcher = document.getElementById("accountDetailSwitcher");
    switcher.innerHTML = [...state.accounts]
      .sort((a, b) => a.code.localeCompare(b.code))
      .map(
        (a) =>
          `<option value="${a.id}" ${a.id === accountId ? "selected" : ""}>${esc(a.code)} — ${esc(a.name)} (${esc(a.type)})</option>`
      )
      .join("");

    const { acc, rows, totalDr, totalCr, ending } = getAccountStatementRows(accountId);
    if (!acc) return;

    document.getElementById("accountDetailCard").innerHTML = `
      <div class="statement-header">
        <div>
          <span class="badge badge-${acc.type.toLowerCase()}">${esc(acc.type)} &middot; Normal ${esc(acc.normal)}</span>
          <h2 style="margin:6px 0 2px">${esc(acc.code)} — ${esc(acc.name)}</h2>
          <p class="muted-text">Detailed Account Activity &amp; Running Balance</p>
        </div>
        <div style="text-align:right">
          <div class="muted-text" style="font-size:12px">Current Balance</div>
          <div style="font-size:24px;font-weight:800">${fmtMoney(ending)}</div>
        </div>
      </div>

      <div class="statement-kpis">
        <div class="strip-item"><div class="label">Transactions</div><div class="val">${rows.length}</div></div>
        <div class="strip-item"><div class="label">Total Debits</div><div class="val">${fmtMoney(totalDr)}</div></div>
        <div class="strip-item"><div class="label">Total Credits</div><div class="val">${fmtMoney(totalCr)}</div></div>
        <div class="strip-item"><div class="label">Net Balance</div><div class="val">${fmtMoney(ending)}</div></div>
      </div>

      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Date</th>
              <th>Entry #</th>
              <th>Source</th>
              <th>Description</th>
              <th class="num">Debit</th>
              <th class="num">Credit</th>
              <th class="num">Running Balance</th>
            </tr>
          </thead>
          <tbody>
            ${
              rows.length
                ? rows
                    .map(
                      (r) => `
                  <tr>
                    <td>${esc(r.date)}</td>
                    <td><span class="badge badge-neutral">${esc(r.entryNumber)}</span></td>
                    <td>${esc(r.source)}</td>
                    <td>${esc(r.memo)}</td>
                    <td class="num debit-text">${r.debit ? fmtMoney(r.debit) : "—"}</td>
                    <td class="num credit-text">${r.credit ? fmtMoney(r.credit) : "—"}</td>
                    <td class="num"><strong>${fmtMoney(r.running)}</strong></td>
                  </tr>`
                    )
                    .join("")
                : `<tr><td colspan="7"><div class="empty-state">No transactions posted to this account yet.</div></td></tr>`
            }
          </tbody>
          ${
            rows.length
              ? `<tfoot>
                  <tr>
                    <td colspan="4">Totals</td>
                    <td class="num">${fmtMoney(totalDr)}</td>
                    <td class="num">${fmtMoney(totalCr)}</td>
                    <td class="num">${fmtMoney(ending)}</td>
                  </tr>
                </tfoot>`
              : ""
          }
        </table>
      </div>
    `;
  }

  document.getElementById("accountDetailSwitcher").addEventListener("change", (e) => {
    selectedAccountDetailId = e.target.value;
    renderAccountDetail(selectedAccountDetailId);
  });

  document.getElementById("printAccountDetailBtn").addEventListener("click", () => window.print());
  document.getElementById("exportAccountDetailCsvBtn").addEventListener("click", () => {
    if (!selectedAccountDetailId) return;
    const { acc, rows } = getAccountStatementRows(selectedAccountDetailId);
    const lines = [
      ["Date", "Entry #", "Source", "Description", "Debit", "Credit", "Running Balance"],
      ...rows.map((r) => [r.date, r.entryNumber, r.source, r.memo, r.debit, r.credit, r.running]),
    ];
    downloadFile(
      `account_${acc.code}_${acc.name.replace(/\s+/g, "_")}.csv`,
      lines.map((row) => row.map(toCsvCell).join(",")).join("\n"),
      "text/csv"
    );
  });

  document.getElementById("newAccountBtn").addEventListener("click", () => {
    openModal("Add Account to Chart of Accounts", `
      <form id="newAccountForm" class="form-stack">
        <div class="form-row">
          <label class="field">
            <span>Account Code</span>
            <input type="text" class="input" id="accCode" placeholder="e.g. 5700" required />
          </label>
          <label class="field">
            <span>Account Type</span>
            <select class="input" id="accType">
              <option value="Asset">Asset (Debit normal)</option>
              <option value="Liability">Liability (Credit normal)</option>
              <option value="Equity">Equity (Credit normal)</option>
              <option value="Revenue">Revenue (Credit normal)</option>
              <option value="Expense" selected>Expense (Debit normal)</option>
            </select>
          </label>
        </div>
        <label class="field">
          <span>Account Name</span>
          <input type="text" class="input" id="accName" placeholder="e.g. Travel & Lodging" required />
        </label>
        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="cancelAccBtn">Cancel</button>
          <button type="submit" class="btn btn-primary">Create Account</button>
        </div>
      </form>
    `, { small: true });

    document.getElementById("cancelAccBtn").addEventListener("click", closeModal);
    document.getElementById("newAccountForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const code = document.getElementById("accCode").value.trim();
      const name = document.getElementById("accName").value.trim();
      const type = document.getElementById("accType").value;

      if (state.accounts.some((a) => a.code === code)) {
        return toast(`Account code ${code} already exists.`, "error");
      }

      state.accounts.push({
        id: uid("acc"),
        code,
        name,
        type,
        normal: normalBalanceForType(type),
      });
      saveState();
      closeModal();
      renderAll();
      toast(`Account ${code} — ${name} added.`);
    });
  });

  // ---------- GENERAL LEDGER & MANUAL DEBIT/CREDIT ----------
  let activeLedgerTab = "journal";

  document.getElementById("ledgerTabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-ledger-tab]");
    if (!btn) return;
    activeLedgerTab = btn.dataset.ledgerTab;
    document.querySelectorAll("#ledgerTabs .tab-btn").forEach((b) => b.classList.toggle("active", b === btn));
    document.getElementById("ledgerJournalTab").classList.toggle("hidden", activeLedgerTab !== "journal");
    document.getElementById("ledgerTrialBalanceTab").classList.toggle("hidden", activeLedgerTab !== "trial-balance");
    renderLedgerView();
  });

  function getFilteredLedgerEntries() {
    const query = document.getElementById("ledgerSearch").value.trim().toLowerCase();
    const accId = document.getElementById("ledgerAccountFilter").value;
    const source = document.getElementById("ledgerSourceFilter").value;
    const fromDate = document.getElementById("ledgerFromDate").value;
    const toDate = document.getElementById("ledgerToDate").value;

    return [...state.journalEntries]
      .filter((je) => {
        if (source !== "all" && je.source !== source) return false;
        if (fromDate && je.date < fromDate) return false;
        if (toDate && je.date > toDate) return false;
        if (accId !== "all" && !je.lines.some((l) => l.accountId === accId)) return false;
        if (query) {
          const lineText = je.lines
            .map((l) => `${(getAccount(l.accountId) || {}).name || ""} ${l.description}`)
            .join(" ");
          if (!`${je.entryNumber} ${je.memo} ${lineText}`.toLowerCase().includes(query)) return false;
        }
        return true;
      })
      .sort((a, b) =>
        b.date !== a.date ? b.date.localeCompare(a.date) : b.entryNumber.localeCompare(a.entryNumber)
      );
  }

  function renderLedgerView() {
    const accFilter = document.getElementById("ledgerAccountFilter");
    const prevAcc = accFilter.value;
    accFilter.innerHTML =
      `<option value="all">All Accounts</option>` +
      [...state.accounts]
        .sort((a, b) => a.code.localeCompare(b.code))
        .map((a) => `<option value="${a.id}">${esc(a.code)} — ${esc(a.name)}</option>`)
        .join("");
    if ([...accFilter.options].some((o) => o.value === prevAcc)) accFilter.value = prevAcc;

    if (activeLedgerTab === "journal") {
      const entries = getFilteredLedgerEntries();
      const tbody = document.getElementById("ledgerTableBody");
      if (!entries.length) {
        tbody.innerHTML = `<tr><td colspan="8"><div class="empty-state">No journal entries match your filter.</div></td></tr>`;
        return;
      }

      tbody.innerHTML = entries
        .map((je) =>
          je.lines
            .map((line, idx) => {
              const acc = getAccount(line.accountId);
              const first = idx === 0;
              return `
                <tr class="${first ? "ledger-entry-first" : ""}">
                  <td>${first ? esc(je.date) : ""}</td>
                  <td>${first ? `<span class="badge badge-neutral">${esc(je.entryNumber)}</span>` : ""}</td>
                  <td>${first ? esc(je.source) : ""}</td>
                  <td>
                    <button class="btn-link" data-jump-account="${line.accountId}">
                      ${esc(acc ? `${acc.code} — ${acc.name}` : line.accountId)}
                    </button>
                  </td>
                  <td>${esc(line.description ? `${je.memo} (${line.description})` : je.memo)}</td>
                  <td class="num debit-text">${line.debit ? fmtMoney(line.debit) : "—"}</td>
                  <td class="num credit-text">${line.credit ? fmtMoney(line.credit) : "—"}</td>
                  <td class="actions-col">
                    ${
                      first && je.source === "Manual"
                        ? `<button class="btn btn-ghost btn-xs" data-je-del="${je.id}" style="color:var(--danger)">Delete</button>`
                        : ""
                    }
                  </td>
                </tr>`;
            })
            .join("")
        )
        .join("");
    } else {
      // Trial Balance
      const stats = computeAccountStats();
      let totalDr = 0;
      let totalCr = 0;
      const rows = Object.values(stats)
        .filter((s) => s.debits > 0 || s.credits > 0)
        .sort((a, b) => a.account.code.localeCompare(b.account.code))
        .map((s) => {
          let drBal = 0;
          let crBal = 0;
          if (s.account.normal === "Debit") {
            if (s.balance >= 0) drBal = s.balance;
            else crBal = Math.abs(s.balance);
          } else {
            if (s.balance >= 0) crBal = s.balance;
            else drBal = Math.abs(s.balance);
          }
          totalDr = round2(totalDr + drBal);
          totalCr = round2(totalCr + crBal);
          return `
            <tr>
              <td><strong>${esc(s.account.code)}</strong></td>
              <td>${esc(s.account.name)}</td>
              <td><span class="badge badge-${s.account.type.toLowerCase()}">${esc(s.account.type)}</span></td>
              <td class="num">${drBal ? fmtMoney(drBal) : "—"}</td>
              <td class="num">${crBal ? fmtMoney(crBal) : "—"}</td>
            </tr>`;
        });

      const balanced = Math.abs(totalDr - totalCr) < 0.01;
      document.getElementById("trialBalanceStatusBadge").innerHTML = balanced
        ? `<span class="badge badge-paid">Balanced (Dr = Cr)</span>`
        : `<span class="badge badge-danger">Out of Balance</span>`;
      document.getElementById("trialBalanceTableBody").innerHTML =
        rows.join("") || `<tr><td colspan="5"><div class="empty-state">No balances yet.</div></td></tr>`;
      document.getElementById("trialBalanceTableFoot").innerHTML = `
        <tr>
          <td colspan="3">Total Trial Balance</td>
          <td class="num">${fmtMoney(totalDr)}</td>
          <td class="num">${fmtMoney(totalCr)}</td>
        </tr>`;
    }
  }

  ["ledgerSearch", "ledgerAccountFilter", "ledgerSourceFilter", "ledgerFromDate", "ledgerToDate"].forEach((id) => {
    document.getElementById(id).addEventListener("input", renderLedgerView);
    document.getElementById(id).addEventListener("change", renderLedgerView);
  });

  document.getElementById("ledgerTableBody").addEventListener("click", (e) => {
    const jump = e.target.closest("[data-jump-account]");
    if (jump) {
      selectedAccountDetailId = jump.dataset.jumpAccount;
      navigateTo("accounts");
      return;
    }

    const delBtn = e.target.closest("[data-je-del]");
    if (delBtn) {
      if (!confirm("Delete this manual journal entry?")) return;
      state.journalEntries = state.journalEntries.filter((j) => j.id !== delBtn.dataset.jeDel);
      saveState();
      renderAll();
      toast("Manual journal entry deleted.");
    }
  });

  function openManualJournalModal() {
    const sortedAccounts = [...state.accounts].sort((a, b) => a.code.localeCompare(b.code));
    const accountOptions = (selectedId) =>
      sortedAccounts
        .map(
          (a) =>
            `<option value="${a.id}" ${a.id === selectedId ? "selected" : ""}>${esc(a.code)} — ${esc(a.name)}</option>`
        )
        .join("");

    openModal("Manual Debit & Credit Journal Entry", `
      <form id="journalForm" class="form-stack">
        <div class="form-row">
          <label class="field">
            <span>Date</span>
            <input type="date" class="input" id="jeDate" value="${todayISO()}" required />
          </label>
          <label class="field">
            <span>Memo / Description</span>
            <input type="text" class="input" id="jeMemo" placeholder="e.g. Owner capital contribution or adjustment" required />
          </label>
        </div>

        <div class="line-items-box">
          <div class="journal-line-row line-item-header">
            <span>Account</span>
            <span>Line Memo</span>
            <span class="num">Debit</span>
            <span class="num">Credit</span>
            <span></span>
          </div>
          <div id="jeLinesContainer"></div>
          <button type="button" class="btn btn-secondary btn-xs" id="addJeLineBtn">+ Add Line</button>
          <div class="totals-box" id="jeBalanceStatus"></div>
        </div>

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" id="cancelJeBtn">Cancel</button>
          <button type="submit" class="btn btn-primary" id="submitJeBtn">Post Journal Entry</button>
        </div>
      </form>
    `);

    const container = document.getElementById("jeLinesContainer");

    function addRow(defaultAccId = "acc_bank", dr = "", cr = "") {
      const row = document.createElement("div");
      row.className = "journal-line-row";
      row.innerHTML = `
        <select class="input je-acc">${accountOptions(defaultAccId)}</select>
        <input type="text" class="input je-desc" placeholder="Optional note" />
        <input type="number" class="input je-dr num" min="0" step="0.01" placeholder="0.00" value="${dr}" />
        <input type="number" class="input je-cr num" min="0" step="0.01" placeholder="0.00" value="${cr}" />
        <button type="button" class="btn btn-ghost btn-xs je-remove">&times;</button>
      `;
      container.appendChild(row);
      updateBalance();
    }

    function updateBalance() {
      let dr = 0;
      let cr = 0;
      container.querySelectorAll(".journal-line-row").forEach((row) => {
        dr = round2(dr + (Number(row.querySelector(".je-dr").value) || 0));
        cr = round2(cr + (Number(row.querySelector(".je-cr").value) || 0));
      });
      const diff = round2(dr - cr);
      const ok = dr > 0 && Math.abs(diff) < 0.005;
      document.getElementById("jeBalanceStatus").innerHTML = `
        <div>Total Debits: <strong>${fmtMoney(dr)}</strong> &nbsp;|&nbsp; Total Credits: <strong>${fmtMoney(cr)}</strong></div>
        <div class="grand" style="color:${ok ? "var(--success)" : "var(--danger)"}">
          ${ok ? "Balanced (Ready to Post)" : `Difference: ${fmtMoney(Math.abs(diff))}`}
        </div>
      `;
    }

    addRow("acc_bank", "", "");
    addRow("acc_eq", "", "");

    container.addEventListener("input", (e) => {
      if (e.target.classList.contains("je-dr") && Number(e.target.value) > 0) {
        e.target.closest(".journal-line-row").querySelector(".je-cr").value = "";
      }
      if (e.target.classList.contains("je-cr") && Number(e.target.value) > 0) {
        e.target.closest(".journal-line-row").querySelector(".je-dr").value = "";
      }
      updateBalance();
    });

    container.addEventListener("click", (e) => {
      if (e.target.classList.contains("je-remove") && container.querySelectorAll(".journal-line-row").length > 2) {
        e.target.closest(".journal-line-row").remove();
        updateBalance();
      }
    });

    document.getElementById("addJeLineBtn").addEventListener("click", () => addRow("acc_exp_other"));
    document.getElementById("cancelJeBtn").addEventListener("click", closeModal);

    document.getElementById("journalForm").addEventListener("submit", (e) => {
      e.preventDefault();
      const lines = [];
      container.querySelectorAll(".journal-line-row").forEach((row) => {
        lines.push({
          accountId: row.querySelector(".je-acc").value,
          description: row.querySelector(".je-desc").value.trim(),
          debit: Number(row.querySelector(".je-dr").value) || 0,
          credit: Number(row.querySelector(".je-cr").value) || 0,
        });
      });

      try {
        postJournalEntry({
          date: document.getElementById("jeDate").value,
          source: "Manual",
          memo: document.getElementById("jeMemo").value.trim(),
          lines,
        });
        saveState();
        closeModal();
        renderAll();
        toast("Manual journal entry posted.");
      } catch (err) {
        toast(err.message, "error");
      }
    });
  }

  document.getElementById("newJournalEntryBtn").addEventListener("click", openManualJournalModal);
  document.getElementById("quickJournalBtn").addEventListener("click", openManualJournalModal);

  document.getElementById("exportLedgerCsvBtn").addEventListener("click", () => {
    const entries = getFilteredLedgerEntries();
    const rows = [["Date", "Entry #", "Source", "Account", "Memo", "Debit", "Credit"]];
    entries.forEach((je) => {
      je.lines.forEach((l) => {
        const acc = getAccount(l.accountId);
        rows.push([
          je.date,
          je.entryNumber,
          je.source,
          acc ? `${acc.code} - ${acc.name}` : l.accountId,
          l.description ? `${je.memo} (${l.description})` : je.memo,
          l.debit,
          l.credit,
        ]);
      });
    });
    downloadFile(
      `general_ledger_${todayISO()}.csv`,
      rows.map((r) => r.map(toCsvCell).join(",")).join("\n"),
      "text/csv"
    );
  });

  // ---------- PROFIT & LOSS ----------
  function getPnlRange() {
    const preset = document.getElementById("pnlPeriodPreset").value;
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();

    if (preset === "this-month") {
      const from = `${y}-${String(m + 1).padStart(2, "0")}-01`;
      const lastDay = new Date(y, m + 1, 0).getDate();
      return { from, to: `${y}-${String(m + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`, label: "This Month" };
    }
    if (preset === "last-month") {
      const d = new Date(y, m - 1, 1);
      const ly = d.getFullYear();
      const lm = d.getMonth();
      const lastDay = new Date(ly, lm + 1, 0).getDate();
      return {
        from: `${ly}-${String(lm + 1).padStart(2, "0")}-01`,
        to: `${ly}-${String(lm + 1).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
        label: "Last Month",
      };
    }
    if (preset === "this-year") {
      return { from: `${y}-01-01`, to: `${y}-12-31`, label: `Year ${y}` };
    }
    if (preset === "custom") {
      const from = document.getElementById("pnlFromDate").value || null;
      const to = document.getElementById("pnlToDate").value || null;
      return { from, to, label: `${from || "Start"} to ${to || "Present"}` };
    }
    return { from: null, to: null, label: "All Time" };
  }

  function renderPnlView() {
    const preset = document.getElementById("pnlPeriodPreset").value;
    document.getElementById("pnlFromDate").classList.toggle("hidden", preset !== "custom");
    document.getElementById("pnlToDate").classList.toggle("hidden", preset !== "custom");

    const range = getPnlRange();
    const stats = computeAccountStats(range.from, range.to);

    const revRows = Object.values(stats)
      .filter((s) => s.account.type === "Revenue" && s.balance !== 0)
      .sort((a, b) => a.account.code.localeCompare(b.account.code));
    const expRows = Object.values(stats)
      .filter((s) => s.account.type === "Expense" && s.balance !== 0)
      .sort((a, b) => a.account.code.localeCompare(b.account.code));

    const totalRev = round2(revRows.reduce((s, r) => s + r.balance, 0));
    const totalExp = round2(expRows.reduce((s, r) => s + r.balance, 0));
    const netProfit = round2(totalRev - totalExp);
    const margin = totalRev > 0 ? round2((netProfit / totalRev) * 100) : 0;

    document.getElementById("pnlSummaryStrip").innerHTML = `
      <div class="strip-item"><div class="label">Total Revenue</div><div class="val" style="color:var(--success)">${fmtMoney(totalRev)}</div></div>
      <div class="strip-item"><div class="label">Total Expenses</div><div class="val" style="color:var(--danger)">${fmtMoney(totalExp)}</div></div>
      <div class="strip-item"><div class="label">Net Profit / (Loss)</div><div class="val" style="color:${netProfit >= 0 ? "var(--success)" : "var(--danger)"}">${fmtMoney(netProfit)}</div></div>
      <div class="strip-item"><div class="label">Net Margin</div><div class="val">${margin}%</div></div>
    `;

    document.getElementById("pnlStatementCard").innerHTML = `
      <div class="statement-header">
        <div>
          <h2 style="margin:0">${esc(state.settings.companyName)}</h2>
          <div style="font-size:15px;font-weight:600;margin-top:2px">Profit &amp; Loss Statement (Income Statement)</div>
          <div class="muted-text">Period: ${esc(range.label)}</div>
        </div>
        <div class="muted-text" style="text-align:right;font-size:12px">Generated ${todayISO()}</div>
      </div>

      <div class="pnl-section">
        <div class="pnl-section-title">Operating Revenue</div>
        ${
          revRows.length
            ? revRows
                .map(
                  (r) => `
              <div class="pnl-row">
                <span>${esc(r.account.code)} &mdash; ${esc(r.account.name)}</span>
                <span class="num">${fmtMoney(r.balance)}</span>
              </div>`
                )
                .join("")
            : `<div class="pnl-row"><span class="muted-text">No revenue recorded in this period</span><span class="num">${fmtMoney(0)}</span></div>`
        }
        <div class="pnl-total-row">
          <span>Total Revenue</span>
          <span class="num">${fmtMoney(totalRev)}</span>
        </div>
      </div>

      <div class="pnl-section">
        <div class="pnl-section-title">Operating Expenses</div>
        ${
          expRows.length
            ? expRows
                .map(
                  (r) => `
              <div class="pnl-row">
                <span>${esc(r.account.code)} &mdash; ${esc(r.account.name)}</span>
                <span class="num">${fmtMoney(r.balance)}</span>
              </div>`
                )
                .join("")
            : `<div class="pnl-row"><span class="muted-text">No expenses recorded in this period</span><span class="num">${fmtMoney(0)}</span></div>`
        }
        <div class="pnl-total-row">
          <span>Total Expenses</span>
          <span class="num">${fmtMoney(totalExp)}</span>
        </div>
      </div>

      <div class="pnl-net-box ${netProfit < 0 ? "loss" : ""}">
        <span>${netProfit >= 0 ? "Net Profit" : "Net Loss"}</span>
        <span class="num">${fmtMoney(netProfit)}</span>
      </div>
    `;
  }

  ["pnlPeriodPreset", "pnlFromDate", "pnlToDate"].forEach((id) => {
    document.getElementById(id).addEventListener("change", renderPnlView);
  });

  document.getElementById("printPnlBtn").addEventListener("click", () => window.print());
  document.getElementById("exportPnlCsvBtn").addEventListener("click", () => {
    const range = getPnlRange();
    const stats = computeAccountStats(range.from, range.to);
    const lines = [["Section", "Code", "Account", "Amount"]];
    let rev = 0;
    let exp = 0;
    Object.values(stats)
      .filter((s) => s.account.type === "Revenue" && s.balance !== 0)
      .forEach((s) => {
        rev = round2(rev + s.balance);
        lines.push(["Revenue", s.account.code, s.account.name, s.balance]);
      });
    lines.push(["Revenue", "", "Total Revenue", rev]);
    Object.values(stats)
      .filter((s) => s.account.type === "Expense" && s.balance !== 0)
      .forEach((s) => {
        exp = round2(exp + s.balance);
        lines.push(["Expense", s.account.code, s.account.name, s.balance]);
      });
    lines.push(["Expense", "", "Total Expenses", exp]);
    lines.push(["Summary", "", "Net Profit / (Loss)", round2(rev - exp)]);

    downloadFile(
      `profit_and_loss_${todayISO()}.csv`,
      lines.map((r) => r.map(toCsvCell).join(",")).join("\n"),
      "text/csv"
    );
  });

  // ---------- SETTINGS & BACKUP ----------
  function renderSettingsView() {
    document.getElementById("setCompanyName").value = state.settings.companyName || "";
    document.getElementById("setCurrency").value = state.settings.currency || "$";
    document.getElementById("setCompanyEmail").value = state.settings.email || "";
    document.getElementById("setCompanyTaxId").value = state.settings.taxId || "";
    document.getElementById("setCompanyAddress").value = state.settings.address || "";
  }

  document.getElementById("settingsForm").addEventListener("submit", (e) => {
    e.preventDefault();
    state.settings.companyName = document.getElementById("setCompanyName").value.trim() || "My Company";
    state.settings.currency = document.getElementById("setCurrency").value;
    state.settings.email = document.getElementById("setCompanyEmail").value.trim();
    state.settings.taxId = document.getElementById("setCompanyTaxId").value.trim();
    state.settings.address = document.getElementById("setCompanyAddress").value.trim();
    saveState();
    renderAll();
    toast("Settings saved.");
  });

  document.getElementById("exportJsonBtn").addEventListener("click", () => {
    downloadFile(
      `ledgerflow_backup_${todayISO()}.json`,
      JSON.stringify(state, null, 2),
      "application/json"
    );
    toast("Backup exported.");
  });

  document.getElementById("importJsonInput").addEventListener("change", (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(reader.result);
        if (!parsed.accounts || !parsed.journalEntries) throw new Error("Invalid backup file.");
        state = parsed;
        saveState();
        renderAll();
        toast("Backup restored successfully.");
      } catch (err) {
        toast(err.message || "Failed to import backup.", "error");
      }
      e.target.value = "";
    };
    reader.readAsText(file);
  });

  document.getElementById("resetDemoDataBtn").addEventListener("click", () => {
    if (!confirm("Replace current data with sample demo data?")) return;
    state = createDemoState();
    saveState();
    renderAll();
    toast("Sample demo data loaded.");
  });

  document.getElementById("clearAllDataBtn").addEventListener("click", () => {
    if (!confirm("Clear all invoices, bills, payments, expenses, and journal entries?")) return;
    state = createEmptyState();
    saveState();
    renderAll();
    toast("All transactions cleared. Chart of Accounts preserved.");
  });

  // Initial Render
  renderAll();
})();
