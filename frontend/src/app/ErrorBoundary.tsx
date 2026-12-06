import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "../lib/i18n";
import { Button } from "../design/ui";

interface ErrorBoundaryState {
  hasError: boolean;
}

export class ErrorBoundary extends Component<
  { children: ReactNode },
  ErrorBoundaryState
> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error("Frontend rendering failed:", error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="grid min-h-screen place-items-center bg-page p-6 text-foreground">
          <div className="grid max-w-md justify-items-center gap-4 text-center">
            <h1 className="text-xl font-bold">{i18n.t("errors.generic")}</h1>
            <Button onClick={() => window.location.reload()}>
              {i18n.t("errors.reload")}
            </Button>
          </div>
        </main>
      );
    }
    return this.props.children;
  }
}
