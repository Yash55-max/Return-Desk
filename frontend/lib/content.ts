export const landingNav = {
  menus: [
    {
      label: "Features",
      items: [
        { label: "Invoice Verification", href: "/#features" },
        { label: "Damage Inspection", href: "/#features" },
        { label: "Fraud Scoring", href: "/#analytics" },
      ],
    },
    {
      label: "Workflow",
      items: [
        { label: "Invoice Gate", href: "/#workflow" },
        { label: "Policy Rules", href: "/#standards" },
        { label: "Dual Portals", href: "/#workflow" },
      ],
    },
  ],
  links: [
    { label: "Rules", href: "/#standards" },
    { label: "Recovery", href: "/#analytics" },
    { label: "Portals", href: "/#workflow" },
  ],
};

export const heroContent = {
  titleLine1: "A clearer and",
  titleLine2: "verified way to",
  boxedPhrase: "handle returns",
  sub: "Upload an invoice and product photo. ReturnDesk checks the invoice against the order database, inspects visible damage, flags fraud signals, and routes cases for staff review.",
  primaryCta: "Customer Sign In",
  primaryHref: "/customer/login",
  secondaryCta: "Retailer Portal",
  secondaryHref: "/retailer/login",
};

export const featureTabs = [
  {
    id: "invoice",
    title: "Invoice check",
    body: "Reads the invoice number, serial/IMEI, item name, and total paid from your PDF, PNG, JPG, or TXT file. Wrong or missing invoices are stopped right away before the rest of the check runs.",
    badge: "Gate 0",
    metric: "Field-by-field",
    previewTitle: "Sample Check · Invoice vs. DB",
    rows: [
      { label: "Invoice #", val: "INV-2026-1219-02", ok: true },
      { label: "Total Paid", val: "₹40,120.00", ok: true },
      { label: "Serial / IMEI", val: "356789012345671", ok: true },
      { label: "Product", val: "Nothing Phone (2)", ok: true },
    ],
    image: "/demo/invoice-ORD-1041.png",
  },
  {
    id: "vision",
    title: "AI photo damage check",
    body: "Sends your product photos to Google Gemini to check damage type, how bad it is (0–10), missing parts, and whether the photo matches the invoice item and your note. Uses a safe backup check if the AI is down.",
    badge: "Stage 3",
    metric: "0–10 severity",
    previewTitle: "Sample Check · Condition",
    rows: [
      { label: "Damage Type", val: "Crack (Display)", ok: true },
      { label: "Severity", val: "6 / 10 (sample)", ok: true },
      { label: "Claim Match", val: "Consistent", ok: true },
      { label: "Product Match", val: "Matched Invoice", ok: true },
    ],
    image: "/demo/phone-cracked.png",
  },
  {
    id: "fraud",
    title: "Duplicate & fraud checks",
    body: "Scores fraud risk using smart photo fingerprints (to catch reused photos) along with checks for reused serial numbers, wrong-item photos, mismatching notes, and quick high-value returns.",
    badge: "Stage 4",
    metric: "0–100 score",
    previewTitle: "Example Signal Weights",
    rows: [
      { label: "DUPLICATE_IMAGE", val: "dHash <= 8 (+40)", ok: false },
      { label: "INVOICE_PRODUCT_MISMATCH", val: "Swap (+40)", ok: false },
      { label: "CLAIM_PHOTO_MISMATCH", val: "Intact (+25)", ok: false },
      { label: "DUPLICATE_SERIAL", val: "Reuse (+35)", ok: false },
    ],
    image: "/demo/phone-cracked-dup.png",
  },
  {
    id: "policy",
    title: "Return policy checks",
    body: "Runs clear return window, warranty, item type, and damage-report rules saved in PostgreSQL, then ranks restock, refurbish, repair, and recycle by expected money recovered.",
    badge: "Stage 5",
    metric: "Rule-based",
    previewTitle: "Sample Check · Policy Rules",
    rows: [
      { label: "Return Window", val: "7–10 days (config)", ok: true },
      { label: "Damage Window", val: "48h guideline", ok: true },
      { label: "Return Option", val: "Category rule", ok: true },
      { label: "Reply Target", val: "48h reply / 30d", ok: true },
    ],
    image: "/demo/tablet-intact.png",
  },
];

export const standardsTiles = [
  { name: "Return Windows", detail: "Configurable per category (e.g. 7–10 days)" },
  { name: "48h Damage Check", detail: "Routes late damage reports to manual review" },
  { name: "Category Rules", detail: "Electronics & hygiene restriction flags" },
  { name: "Warranty & Serial", detail: "IMEI/serial lookup & warranty term check" },
  { name: "Invoice Parsing", detail: "Extracts PDF text via pypdf; images via Gemini Vision" },
];

export const analyticsBars = [
  { label: "Repair", pct: 88, value: "Ranked #1 (example)", color: "bg-lavender" },
  { label: "Refurbish & Resell", pct: 68, value: "Ranked #2 (example)", color: "bg-mint" },
  { label: "Restock", pct: 46, value: "Ranked #3 (example)", color: "bg-[#6f7b6e]" },
  { label: "Recycle", pct: 24, value: "Salvage (example)", color: "bg-[#434c43]" },
];

export const footerColumns = {
  Portals: [
    { label: "Customer Sign In", href: "/customer/login" },
    { label: "Customer Register", href: "/customer/register" },
    { label: "Customer Portal", href: "/customer" },
    { label: "Retailer Sign In", href: "/retailer/login" },
    { label: "Retailer Register", href: "/retailer/register" },
    { label: "Retailer Queue", href: "/retailer" },
  ],
  Platform: [
    { label: "Invoice Check", href: "/#features" },
    { label: "Photo Check", href: "/#features" },
    { label: "Fraud Score", href: "/#analytics" },
    { label: "Next-Step Picker", href: "/#analytics" },
  ],
  Rules: [
    { label: "Return Windows", href: "/#standards" },
    { label: "How It Works", href: "/#workflow" },
    { label: "Recovery Comparison", href: "/#analytics" },
  ],
};
