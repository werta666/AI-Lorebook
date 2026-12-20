import { Component, type ErrorInfo, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  onResetToShelf?: () => void;
}

interface State {
  error: Error | null;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error("[ErrorBoundary]", error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <div className="mx-auto my-12 max-w-lg rounded-2xl border border-[var(--lb-border)] bg-[var(--lb-surface)] p-6 text-center shadow-lg">
        <h2 className="sf-serif text-lg font-bold text-[var(--lb-ink)]">当前页面渲染异常</h2>
        <p className="mt-2 break-words text-xs leading-relaxed text-[var(--lb-ink-muted)]">
          {this.state.error.message || "发生了未预期的界面错误"}
        </p>
        <div className="mt-5 flex items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => this.setState({ error: null })}
            className="rounded-xl bg-[var(--lb-ai)] px-4 py-2 text-xs font-semibold text-white hover:bg-[var(--lb-ai-hover)]"
          >
            重新渲染
          </button>
          <button
            type="button"
            onClick={() => {
              this.setState({ error: null });
              this.props.onResetToShelf?.();
            }}
            className="rounded-xl border border-[var(--lb-border)] bg-[var(--lb-elevated)] px-4 py-2 text-xs font-medium text-[var(--lb-ink)] hover:border-[var(--lb-ai-border)]"
          >
            返回作品书架
          </button>
        </div>
      </div>
    );
  }
}
