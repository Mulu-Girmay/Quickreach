import { Component, type ErrorInfo, type ReactNode } from "react";
import i18n from "../lib/i18n";
import { Button } from "../design/ui";
import { Link } from "react-router-dom";
import { WifiOff, RefreshCw } from "lucide-react";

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
        <main className="grid min-h-screen place-items-center bg-surface p-4 text-foreground">
          <section className="grid w-full max-w-lg justify-items-center gap-3 rounded-2xl border border-border bg-page p-6 text-center shadow-sm sm:p-9">
            <span className="grid h-14 w-14 place-items-center rounded-full bg-[var(--color-danger-bg)] text-alert"><WifiOff size={24} /></span>
            <h1 className="text-xl font-bold">Something went wrong</h1>
            <p className="max-w-sm text-sm leading-6 text-muted">QuickReach could not display this page. Retry it, or return home and try again.</p>
            <div className="mt-2 flex w-full flex-col gap-2 sm:flex-row"><Button className="min-h-11 flex-1" onClick={() => window.location.reload()}><RefreshCw size={15} className="mr-2" />{i18n.t("errors.reload")}</Button><Link className="inline-flex min-h-11 flex-1 items-center justify-center rounded-md border border-border px-4 text-sm font-semibold" to="/">Return home</Link></div>
          </section>
        </main>
      );
    }
    return this.props.children;
  }
}
