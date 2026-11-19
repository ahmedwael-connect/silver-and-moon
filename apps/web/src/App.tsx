import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { type ReactElement, useMemo } from "react";
import { RouterProvider } from "react-router-dom";
import { Toaster } from "sonner";
import { createAppRouter } from "./app/router.js";
import { AppErrorBoundary } from "./components/state/AppErrorBoundary.js";

export function App(): ReactElement {
  const queryClient = useMemo(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            retry: false,
          },
        },
      }),
    [],
  );
  const router = useMemo(() => createAppRouter(), []);

  return (
    <AppErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
        <Toaster position="bottom-right" />
      </QueryClientProvider>
    </AppErrorBoundary>
  );
}
