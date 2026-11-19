import { Component, type ReactNode } from "react";
import { ErrorState } from "./ErrorState";

interface Props {
  children: ReactNode;
}

interface State {
  error: unknown;
}

export class AppErrorBoundary extends Component<Props, State> {
  override state: State = { error: null };

  static getDerivedStateFromError(error: unknown): State {
    return { error };
  }

  override componentDidCatch(): void {
    // Handled via ErrorState UI without exposing raw stack traces.
  }

  override render(): ReactNode {
    if (this.state.error !== null) {
      return (
        <main className="flex min-h-screen items-center justify-center p-6">
          <ErrorState error={this.state.error} onRetry={() => this.setState({ error: null })} />
        </main>
      );
    }
    return this.props.children;
  }
}
