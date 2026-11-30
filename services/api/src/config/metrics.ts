interface RouteMetric {
  count: number;
  errors: number;
  totalLatencyMs: number;
}

class MetricsRegistry {
  private startedAt = Date.now();
  private routes = new Map<string, RouteMetric>();
  private counters = new Map<string, number>();

  recordRequest(method: string, route: string, status: number, durationMs: number): void {
    const key = `${method.toUpperCase()} ${route}`;
    const existing = this.routes.get(key) ?? { count: 0, errors: 0, totalLatencyMs: 0 };
    existing.count += 1;
    if (status >= 400) existing.errors += 1;
    existing.totalLatencyMs += durationMs;
    this.routes.set(key, existing);
  }

  increment(name: string, by = 1): void {
    this.counters.set(name, (this.counters.get(name) ?? 0) + by);
  }

  snapshot() {
    const routes: Record<string, { count: number; errors: number; avgLatencyMs: number }> = {};
    for (const [key, val] of this.routes.entries()) {
      routes[key] = {
        count: val.count,
        errors: val.errors,
        avgLatencyMs: val.count > 0 ? Number((val.totalLatencyMs / val.count).toFixed(2)) : 0,
      };
    }
    const counters: Record<string, number> = {};
    for (const [k, v] of this.counters.entries()) {
      counters[k] = v;
    }
    return {
      uptimeSeconds: Math.floor((Date.now() - this.startedAt) / 1000),
      counters,
      routes,
    };
  }

  toPrometheus(): string {
    const snap = this.snapshot();
    const lines: string[] = [
      '# HELP fincore_uptime_seconds API process uptime in seconds',
      '# TYPE fincore_uptime_seconds gauge',
      `fincore_uptime_seconds ${snap.uptimeSeconds}`,
    ];
    for (const [name, val] of Object.entries(snap.counters)) {
      const safe = name.replace(/[^a-zA-Z0-9_]/g, '_');
      lines.push(`# TYPE fincore_${safe} counter`);
      lines.push(`fincore_${safe} ${val}`);
    }
    for (const [routeKey, val] of Object.entries(snap.routes)) {
      lines.push(`fincore_http_requests_total{route="${routeKey}"} ${val.count}`);
      lines.push(`fincore_http_errors_total{route="${routeKey}"} ${val.errors}`);
    }
    return lines.join('\n') + '\n';
  }
}

export const metrics = new MetricsRegistry();
