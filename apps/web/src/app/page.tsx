import Link from 'next/link';
import {
  Activity,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Database,
  FileSpreadsheet,
  Lock,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from 'lucide-react';

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#070b14] text-slate-100 flex flex-col">
      <div className="bg-amber-400 text-slate-950 text-xs font-semibold text-center py-1.5 px-4 border-b border-amber-500">
        SIMULATED DIGITAL BANKING ENVIRONMENT — EDUCATIONAL SANDBOX ONLY · NO REAL FUNDS OR BANKING CREDENTIALS
      </div>

      <header className="max-w-6xl w-full mx-auto px-6 py-5 flex items-center justify-between border-b border-slate-800/70">
        <div className="flex items-center gap-2.5 text-lg font-bold tracking-tight">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-brand-500 to-emerald-500 text-xs font-extrabold shadow-lg shadow-brand-500/20">
            FC
          </span>
          <div>
            <span>FinCore</span>
            <span className="ml-2 text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold align-middle">
              v1.0.1 SANDBOX
            </span>
          </div>
        </div>
        <nav className="flex items-center gap-3">
          <Link
            href="/dashboard"
            className="hidden sm:inline-flex px-3.5 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800/70 transition"
          >
            Dashboard
          </Link>
          <Link
            href="/ops"
            className="hidden sm:inline-flex px-3.5 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800/70 transition"
          >
            Ops Console
          </Link>
          <Link
            href="/login"
            className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-sm font-semibold text-white transition shadow-lg shadow-brand-600/20"
          >
            Launch App
          </Link>
        </nav>
      </header>

      <main className="max-w-6xl w-full mx-auto px-6 py-12 lg:py-16 space-y-16 flex-1">
        {/* Hero Split */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-semibold bg-sky-500/10 text-sky-300 border border-sky-500/25">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
              Project 02 · FinTech / Digital Banking Architecture
            </span>
            <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-[1.12]">
              Simulated Digital Wallet, Double-Entry Ledger &amp; Payment Processing Platform
            </h1>
            <p className="text-slate-300 text-base sm:text-lg leading-relaxed max-w-2xl">
              Full-stack financial architecture pairing Next.js App Router, Express.js, PostgreSQL immutable ledger
              triggers, idempotent retry queues, and a Python FastAPI exact Decimal &amp; risk analytics engine.
            </p>
            <div className="flex flex-wrap gap-3 pt-1">
              <Link
                href="/login"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-sm font-semibold shadow-lg shadow-brand-600/25 transition"
              >
                Sign In / Switch Roles <ArrowRight className="h-4 w-4" />
              </Link>
              <Link
                href="/dashboard"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-100 text-sm font-semibold border border-slate-700 transition"
              >
                Customer Dashboard
              </Link>
              <Link
                href="/ops"
                className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-100 text-sm font-semibold border border-slate-700 transition"
              >
                Operations &amp; Risk Console
              </Link>
            </div>
          </div>

          {/* Interactive-style Preview Card */}
          <div className="lg:col-span-5">
            <div className="rounded-2xl bg-gradient-to-br from-slate-900 via-slate-900 to-[#0e1b36] border border-slate-700/80 p-6 shadow-2xl space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-slate-400 font-semibold">
                    Live Ledger Preview
                  </p>
                  <p className="text-sm font-bold text-white mt-0.5">Alice Morgan · Checking</p>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-semibold">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  DEBITS == CREDITS
                </span>
              </div>

              <div className="p-4 rounded-xl bg-slate-950/70 border border-slate-800 space-y-1">
                <p className="text-xs text-slate-400">Available Virtual Balance</p>
                <p className="text-3xl font-extrabold tracking-tight text-white tabular-nums">$35,000.00</p>
                <p className="text-[11px] font-mono text-slate-500">FC-USD-10000001 · NUMERIC(19,4)</p>
              </div>

              <div className="space-y-2 text-xs">
                <p className="text-[11px] uppercase tracking-wider text-slate-500 font-semibold">
                  Sample Balanced Posting Legs
                </p>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-800/60 border border-slate-800">
                  <span className="font-mono text-rose-300">DEBIT Treasury Funding</span>
                  <span className="font-mono font-semibold text-white tabular-nums">-$25,000.00</span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-800/60 border border-slate-800">
                  <span className="font-mono text-emerald-300">CREDIT Customer Wallet</span>
                  <span className="font-mono font-semibold text-white tabular-nums">+$25,000.00</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Architecture Pillars */}
        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5 hover:border-slate-700 transition">
            <div className="h-10 w-10 rounded-xl bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
              <Database className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-white">Immutable Double-Entry Ledger</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              PostgreSQL NUMERIC(19,4) accounts with row-ordered pessimistic locking, append-only ledger triggers, and
              deferred balance-check constraints.
            </p>
          </div>
          <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5 hover:border-slate-700 transition">
            <div className="h-10 w-10 rounded-xl bg-sky-500/15 text-sky-400 flex items-center justify-center">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-white">RBAC, MFA &amp; Reauth Security</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              Five enforced roles (Customer, Support Agent, Operations Analyst, Finance Admin, Platform Admin), session
              revocation, PIN confirmation, and audit logs.
            </p>
          </div>
          <div className="p-6 rounded-2xl bg-slate-900/90 border border-slate-800 space-y-2.5 hover:border-slate-700 transition">
            <div className="h-10 w-10 rounded-xl bg-amber-500/15 text-amber-400 flex items-center justify-center">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <h2 className="text-base font-bold text-white">Python Decimal &amp; Risk Engine</h2>
            <p className="text-sm text-slate-400 leading-relaxed">
              FastAPI service executing exact ROUND_HALF_EVEN calculations, statement checksums, reconciliation matching,
              and decision-support risk scoring.
            </p>
          </div>
        </section>

        {/* Workspace Links */}
        <section className="p-6 rounded-2xl bg-slate-900/60 border border-slate-800">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
            <div>
              <h2 className="text-base font-bold text-white">Workspace Modules</h2>
              <p className="text-xs text-slate-400">Explore each operational interface after choosing a demo role.</p>
            </div>
            <Link href="/login" className="text-xs font-semibold text-sky-400 hover:text-sky-300">
              Switch Role / Credentials →
            </Link>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
            {[
              { label: 'Frontend Dashboard', desc: 'Balances, invariant & notifications', url: '/dashboard', icon: Wallet },
              { label: 'Transfers & Idempotency', desc: 'Fee preview, PIN >= $500 & replays', url: '/transfers', icon: ArrowLeftRight },
              { label: 'SimulatedPay & Webhooks', desc: 'Intents & HMAC signature lab', url: '/payments', icon: CreditCard },
              { label: 'Disputes & Refunds', desc: 'Raise tickets & atomic reversals', url: '/disputes', icon: ShieldAlert },
              { label: 'Statements & CSV Export', desc: 'Decimal reports & SHA-256 hash', url: '/statements', icon: FileSpreadsheet },
              { label: 'Operations, Risk & Recon', desc: 'Alerts, DLQ retries & account freezes', url: '/ops', icon: Activity },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Link
                  key={item.url}
                  href={item.url}
                  className="flex items-start gap-3 p-3.5 rounded-xl bg-slate-800/70 hover:bg-slate-800 border border-slate-700/80 hover:border-brand-500/50 transition group"
                >
                  <div className="p-2 rounded-lg bg-slate-900 text-emerald-400 group-hover:text-sky-300 shrink-0">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="font-semibold text-white">{item.label}</p>
                    <p className="text-xs text-slate-400 mt-0.5">{item.desc}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      </main>
    </div>
  );
}
