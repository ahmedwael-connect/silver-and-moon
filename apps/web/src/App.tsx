import type { HealthResponse } from "@erp/shared";
import { useQuery } from "@tanstack/react-query";
import type { ReactElement } from "react";

async function fetchHealth(): Promise<HealthResponse> {
  const response = await fetch("/health");
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  return (await response.json()) as HealthResponse;
}

export function App(): ReactElement {
  const { data, isLoading, isError, error } = useQuery({
    queryKey: ["health"],
    queryFn: fetchHealth,
  });

  return (
    <main className="flex min-h-screen items-center justify-center p-6">
      <section className="w-full max-w-md rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
        <h1 className="text-lg font-semibold text-slate-900">ERP Platform</h1>
        <div className="mt-4 text-sm text-slate-700">
          {isLoading && <p>Checking system status...</p>}
          {isError && (
            <p className="text-red-600">
              Error: {error instanceof Error ? error.message : "Unknown error"}
            </p>
          )}
          {data && (
            <p className="font-mono" data-testid="health-status">
              API: {data.status}, DB: {data.db}
            </p>
          )}
        </div>
      </section>
    </main>
  );
}
