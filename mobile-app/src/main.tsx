import { Component, StrictMode, type ErrorInfo, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import "./index.css";
import App from "./App";
import { setStoredSessionId, setStoredUser } from "./lib/storage";

interface ErrorBoundaryState {
  error: Error | null;
}

class ErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("AutoLink UI error:", error, info.componentStack);
  }

  async handleReset() {
    await Promise.allSettled([setStoredSessionId(null), setStoredUser(null)]);
    window.location.reload();
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="flex h-full flex-col items-center justify-center bg-[#09090b] p-6 text-center text-white">
        <h1 className="text-lg font-bold text-red-400">Something went wrong</h1>
        <p className="mt-2 max-w-sm break-words text-xs text-neutral-300">
          {this.state.error.message || "Unexpected application error."}
        </p>
        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-black"
          >
            Reload
          </button>
          <button
            type="button"
            onClick={() => void this.handleReset()}
            className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-semibold text-white"
          >
            Clear session &amp; reload
          </button>
        </div>
      </div>
    );
  }
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
