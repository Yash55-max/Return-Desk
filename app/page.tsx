import Link from "next/link";
import {
  ArrowRight,
  CheckCircle2,
  FileSearch,
  Scale,
  ScanEye,
  ShieldAlert,
  ShieldCheck,
  UserRound,
} from "lucide-react";

const PIPELINE_STAGES = [
  {
    name: "Intake & Verification",
    detail: "Order lookup, invoice validation, and perceptual duplicate-image check.",
    Icon: FileSearch,
  },
  {
    name: "Policy Eligibility",
    detail: "Return window, warranty term, category rules, and serial verification.",
    Icon: Scale,
  },
  {
    name: "Visual Inspection",
    detail: "Automated damage analysis, severity scoring, and claim-to-photo matching.",
    Icon: ScanEye,
  },
  {
    name: "Fraud Scoring",
    detail: "Weighted risk signals across duplicates, history patterns, and invoices.",
    Icon: ShieldAlert,
  },
  {
    name: "Disposition & Report",
    detail: "Net-value ranking across restock, refurbish, repair, or recycle with staff brief.",
    Icon: CheckCircle2,
  },
];

export default function HomePage() {
  return (
    <div className="space-y-6 py-2">
      <section className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
          Smart returns and refund triage
        </h1>
        <p className="max-w-[65ch] text-sm leading-6 text-ink-secondary">
          ReturnDesk separates customer self-service submissions from internal retailer operations. Sign in to the portal matching your role.
        </p>
      </section>

      {/* Dual-portal launcher */}
      <section className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <div className="flex flex-col justify-between rounded-md border border-rule bg-surface p-6">
          <div className="space-y-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-accent-soft text-accent-ink">
              <UserRound className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-ink">Customer Portal</h2>
              <p className="mt-1.5 max-w-[52ch] text-sm leading-6 text-ink-secondary">
                Sign in with your customer account to request a return, upload product inspection photos, and track eligibility and resolution status.
              </p>
            </div>
            <ul className="space-y-1.5 text-xs text-ink-secondary">
              <li>• Scoped strictly to your own orders and claims</li>
              <li>• Live step-by-step submission progress</li>
              <li>• Plain-language policy references and next steps</li>
            </ul>
          </div>

          <div className="mt-6">
            <Link
              href="/customer/login"
              className="inline-flex h-10 items-center gap-2 rounded-sm bg-accent px-4 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              Customer sign in
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <div className="flex flex-col justify-between rounded-md border border-rule bg-surface p-6">
          <div className="space-y-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-sm bg-surface-muted text-ink">
              <ShieldCheck className="h-5 w-5" strokeWidth={1.8} />
            </span>
            <div>
              <h2 className="text-lg font-semibold text-ink">Retailer Portal</h2>
              <p className="mt-1.5 max-w-[52ch] text-sm leading-6 text-ink-secondary">
                Sign in with a staff operations account to triage flagged returns, inspect fraud weights and duplicate-image matches, and approve or override dispositions.
              </p>
            </div>
            <ul className="space-y-1.5 text-xs text-ink-secondary">
              <li>• Full risk scoring, dHash matches, and audit weights</li>
              <li>• Net-value comparison across restock, refurbish, repair, recycle</li>
              <li>• Approve, override, or escalate cases with notes</li>
            </ul>
          </div>

          <div className="mt-6">
            <Link
              href="/retailer/login"
              className="inline-flex h-10 items-center gap-2 rounded-sm bg-surface-muted px-4 text-sm font-semibold text-ink transition-colors hover:bg-rule"
            >
              Retailer sign in
              <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </section>

      {/* Five-stage pipeline summary */}
      <section className="rounded-md border border-rule bg-surface">
        <div className="border-b border-rule px-6 py-3.5">
          <h2 className="text-sm font-semibold text-ink">Five-stage inspection pipeline</h2>
        </div>
        <div className="grid grid-cols-1 divide-y divide-rule md:grid-cols-5 md:divide-x md:divide-y-0">
          {PIPELINE_STAGES.map((stage, idx) => {
            const Icon = stage.Icon;
            return (
              <div key={stage.name} className="space-y-2 p-5">
                <div className="flex items-center justify-between text-ink-tertiary">
                  <span className="font-mono text-xs font-medium tabular-nums">
                    {idx + 1}/5
                  </span>
                  <Icon className="h-4 w-4 text-accent-ink" strokeWidth={1.75} />
                </div>
                <h3 className="text-sm font-semibold text-ink">{stage.name}</h3>
                <p className="text-xs leading-5 text-ink-secondary">{stage.detail}</p>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
