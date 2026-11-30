'use client';

import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { AppShell } from '@/components/AppShell';
import { apiFetch } from '@/lib/api';
import { useAuth } from '@/components/Providers';

export default function OpsPage() {
  const { user } = useAuth();
  const qc = useQueryClient();
  const isStaff = user && user.role !== 'customer';

  const [reauthPwd, setReauthPwd] = useState('FinCoreDemo!2026');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const riskQuery = useQuery({
    queryKey: ['risk-alerts'],
    enabled: Boolean(isStaff && (user?.role === 'operations_analyst' || user?.role === 'finance_admin' || user?.role === 'platform_admin')),
    queryFn: () =>
      apiFetch<{
        disclaimer: string;
        alerts: Array<{
          id: string;
          customer_email: string;
          risk_score: string;
          severity: string;
          explanation: string;
          status: string;
          reference_code: string | null;
        }>;
      }>('/risk/alerts'),
  });

  const reconQuery = useQuery({
    queryKey: ['reconciliation'],
    enabled: Boolean(isStaff && user?.role !== 'support_agent'),
    queryFn: () =>
      apiFetch<{
        runs: Array<{
          id: string;
          status: string;
          total_checked: number;
          matched_count: number;
          mismatch_count: number;
          discrepancy_amount: string;
          created_at: string;
        }>;
        items: Array<{
          id: string;
          provider_event_id: string | null;
          expected_amount: string;
          provider_amount: string;
          match_status: string;
          notes: string;
          resolved: boolean;
        }>;
      }>('/reconciliation/runs'),
  });

  const auditQuery = useQuery({
    queryKey: ['audit-logs'],
    enabled: Boolean(isStaff),
    queryFn: () =>
      apiFetch<{
        logs: Array<{
          id: string;
          actor_email: string | null;
          actor_role: string | null;
          action: string;
          resource_type: string;
          outcome: string;
          created_at: string;
        }>;
      }>('/ops/audit-logs?limit=25'),
  });

  const failedJobsQuery = useQuery({
    queryKey: ['failed-jobs'],
    enabled: Boolean(isStaff && user?.role !== 'support_agent'),
    queryFn: () =>
      apiFetch<{
        failedJobs: Array<{ id: string; job_name: string; error_message: string; attempts: number; status: string }>;
      }>('/ops/jobs/failed'),
  });

  const reauthMut = useMutation({
    mutationFn: () =>
      apiFetch('/auth/reauth', { method: 'POST', body: JSON.stringify({ password: reauthPwd }) }),
    onSuccess: () => setStatusMsg('Sensitive-action reauthentication stamped for 5 minutes.'),
    onError: (e: unknown) => setStatusMsg(e instanceof Error ? e.message : 'Reauth failed'),
  });

  const runReconMut = useMutation({
    mutationFn: () => apiFetch('/reconciliation/run', { method: 'POST' }),
    onSuccess: () => {
      setStatusMsg('Reconciliation batch executed.');
      qc.invalidateQueries({ queryKey: ['reconciliation'] });
      qc.invalidateQueries({ queryKey: ['audit-logs'] });
    },
  });

  const simAlertMut = useMutation({
    mutationFn: () => apiFetch('/risk/simulate-velocity-alert', { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['risk-alerts'] }),
  });

  const updateAlertMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'INVESTIGATING' | 'DISMISSED' | 'ESCALATED' }) =>
      apiFetch(`/risk/alerts/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, reviewNotes: `Updated by ${user?.email}` }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['risk-alerts'] }),
  });

  return (
    <AppShell title="Operations, Risk Analytics & Reconciliation">
      {!isStaff ? (
        <div className="p-6 bg-white rounded-xl border border-slate-200 text-sm text-slate-700">
          Operations console requires a staff role (Support Agent, Operations Analyst, Finance Admin, or Platform Admin).
        </div>
      ) : (
        <div className="space-y-6">
          {statusMsg && (
            <div role="status" className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-900">
              {statusMsg}
            </div>
          )}

          {/* Reauth & Recon Toolbar */}
          <section className="p-5 bg-white rounded-xl border border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2">
              <input
                type="password"
                value={reauthPwd}
                onChange={(e) => setReauthPwd(e.target.value)}
                className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs"
              />
              <button
                type="button"
                onClick={() => reauthMut.mutate()}
                className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-semibold"
              >
                Reauthenticate Sensitive Session
              </button>
            </div>
            {user?.role !== 'support_agent' && (
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => simAlertMut.mutate()}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold"
                >
                  Simulate Velocity Risk Alert
                </button>
                <button
                  type="button"
                  onClick={() => runReconMut.mutate()}
                  className="px-3 py-1.5 rounded-lg bg-brand-600 text-white text-xs font-semibold"
                >
                  Run Settlement Reconciliation
                </button>
              </div>
            )}
          </section>

          {/* Risk Alerts */}
          {riskQuery.data && (
            <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-bold text-slate-900">FastAPI Risk Alerts</h2>
                <span className="text-[11px] px-2.5 py-1 rounded bg-amber-50 border border-amber-200 text-amber-900 font-medium">
                  {riskQuery.data.disclaimer}
                </span>
              </div>
              <div className="space-y-2.5">
                {riskQuery.data.alerts.map((a) => (
                  <div key={a.id} className="p-3.5 rounded-lg border border-slate-200 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-bold text-slate-900">
                        Score {a.risk_score} ({a.severity}) · {a.customer_email ?? 'Synthetic Customer'} ·{' '}
                        <span className="font-mono">{a.status}</span>
                      </p>
                      <p className="text-slate-600 mt-0.5">{a.explanation}</p>
                    </div>
                    <div className="flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateAlertMut.mutate({ id: a.id, status: 'INVESTIGATING' })}
                        className="px-2 py-1 rounded bg-sky-100 text-sky-800 font-semibold"
                      >
                        Investigate
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAlertMut.mutate({ id: a.id, status: 'ESCALATED' })}
                        className="px-2 py-1 rounded bg-rose-100 text-rose-800 font-semibold"
                      >
                        Escalate
                      </button>
                      <button
                        type="button"
                        onClick={() => updateAlertMut.mutate({ id: a.id, status: 'DISMISSED' })}
                        className="px-2 py-1 rounded bg-slate-100 text-slate-700 font-semibold"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Reconciliation Runs */}
          {reconQuery.data && (
            <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
              <h2 className="text-base font-bold text-slate-900">Provider Settlement Reconciliation</h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                {reconQuery.data.runs.slice(0, 4).map((r) => (
                  <div key={r.id} className="p-3 rounded-lg bg-slate-50 border border-slate-200">
                    <p className="font-bold">
                      Status: {r.status} · Checked: {r.total_checked}
                    </p>
                    <p className="text-slate-600">
                      Matched: {r.matched_count} · Mismatches: {r.mismatch_count} · Discrepancy: ${Number(r.discrepancy_amount).toFixed(2)}
                    </p>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* Immutable Audit Logs & Failed Jobs */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-base font-bold text-slate-900 mb-3">Immutable Audit Trail</h2>
              <div className="space-y-2 max-h-72 overflow-y-auto text-xs">
                {auditQuery.data?.logs.map((l) => (
                  <div key={l.id} className="p-2.5 rounded border border-slate-100 bg-slate-50 flex justify-between gap-2">
                    <div>
                      <span className="font-mono font-bold text-slate-900">{l.action}</span>
                      <p className="text-slate-500">
                        {l.actor_email ?? 'system'} ({l.actor_role ?? 'system'}) · {l.resource_type}
                      </p>
                    </div>
                    <span
                      className={`h-fit px-2 py-0.5 rounded font-semibold ${
                        l.outcome === 'SUCCESS' ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'
                      }`}
                    >
                      {l.outcome}
                    </span>
                  </div>
                ))}
              </div>
            </section>

            <section className="bg-white rounded-xl border border-slate-200 p-5">
              <h2 className="text-base font-bold text-slate-900 mb-3">Background Worker Dead-Letter Queue</h2>
              {failedJobsQuery.data?.failedJobs.length === 0 ? (
                <p className="text-xs text-slate-500">Zero failed jobs in dead-letter queue.</p>
              ) : (
                <div className="space-y-2 text-xs">
                  {failedJobsQuery.data?.failedJobs.map((j) => (
                    <div key={j.id} className="p-3 rounded border border-rose-200 bg-rose-50">
                      <p className="font-bold">{j.job_name} ({j.status})</p>
                      <p className="text-rose-700">{j.error_message}</p>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </AppShell>
  );
}
