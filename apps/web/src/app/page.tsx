import Link from 'next/link';
import { ArrowRight, CheckCircle2, Database, Lock, ShieldCheck } from 'lucide-react';

export default function HomePage() {
  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <div className="bg-amber-400 text-slate-950 text-xs font-semibold text-center py-1.5 px-4">
        SIMULATED DIGITAL BANKING ENVIRONMENT — EDUCATIONAL SANDBOX ONLY · NO REAL FUNDS OR BANKING CREDENTIALS
      </div>

      <header className="max-w-6xl mx-auto px-6 py-6 flex items-center justify-between">
        <div className="flex items-center gap-2.5 text-xl font-bold">
          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-500 text-sm font-extrabold">
            FC
          </span>
          FinCore
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/login"
            className="px-4 py-2 rounded-lg bg-brand-600 hover:bg-brand-500 text-sm font-semibold text-white transition"
          >
            Launch App
          </Link>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-6 py-12 space-y-12">
        <section className="max-w-3xl space-y-5">
          <span className="inline-block px-3 py-1 rounded-full text-xs font-semibold bg-sky-500/10 text-sky-300 border border-sky-500/30">
            Project 02 · FinTech / Digital Banking Architecture
          </span>
          <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white">
            Simulated Digital Wallet, Double-Entry Ledger & Payment Processing Platform
          </h1>
          <p className="text-slate-300 text-lg leading-relaxed">
            Built across Next.js App Router, Express.js, PostgreSQL immutable ledger triggers, Redis/BullMQ recovery queues, and a Python FastAPI Decimal &amp; risk analytics microservice.
          </p>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              href="/login"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-brand-600 hover:bg-brand-500 text-white font-semibold"
            >
              Sign In / Switch Roles <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold border border-slate-700"
            >
              Customer Dashboard
            </Link>
            <Link
              href="/ops"
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold border border-slate-700"
            >
              Operations &amp; Risk Console
            </Link>
          </div>
        </section>

        <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <Database className="h-6 w-6 text-emerald-400" />
            <h2 className="text-lg font-bold">Immutable Double-Entry Ledger</h2>
            <p className="text-sm text-slate-400">
              PostgreSQL NUMERIC(19,4) accounts with row-ordered pessimistic locking, append-only ledger triggers, and deferred balance-check constraints.
            </p>
          </div>
          <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <Lock className="h-6 w-6 text-sky-400" />
            <h2 className="text-lg font-bold">RBAC, MFA &amp; Reauth Security</h2>
            <p className="text-sm text-slate-400">
              Five enforced roles (Customer, Support Agent, Operations Analyst, Finance Admin, Platform Admin), session revocation, PIN confirmation, and audit logs.
            </p>
          </div>
          <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-2">
            <ShieldCheck className="h-6 w-6 text-amber-400" />
            <h2 className="text-lg font-bold">Python Decimal &amp; Risk Engine</h2>
            <p className="text-sm text-slate-400">
              FastAPI service executing exact ROUND_HALF_EVEN calculations, statement checksums, reconciliation matching, and decision-support risk scoring.
            </p>
          </div>
        </section>

        <section className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800">
          <h2 className="text-lg font-bold mb-4">Quick Links (Localhost Workspace)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-sm">
            {[
              { label: 'Frontend Dashboard', url: '/dashboard' },
              { label: 'Transfers & Idempotency', url: '/transfers' },
              { label: 'SimulatedPay & Webhooks', url: '/payments' },
              { label: 'Disputes & Refunds', url: '/disputes' },
              { label: 'Statements & CSV Export', url: '/statements' },
              { label: 'Operations, Risk & Reconciliation', url: '/ops' },
            ].map((item) => (
              <Link
                key={item.url}
                href={item.url}
                className="flex items-center gap-2 p-3 rounded-lg bg-slate-800/80 hover:bg-slate-800 border border-slate-700"
              >
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>{item.label}</span>
              </Link>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
