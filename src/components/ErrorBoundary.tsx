import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'An unexpected error occurred.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    console.error('Application ErrorBoundary caught:', error, info);
  }

  render() {
    if (this.state.hasError) {
      let friendlyMessage = this.state.message;
      if (this.state.message.includes('Quota exceeded')) {
        friendlyMessage =
          'Daily Firestore free-tier quota was reached. Quotas automatically reset at midnight Pacific time.';
      } else if (this.state.message.startsWith('{')) {
        friendlyMessage =
          'A database sync permission error occurred. Please sign out and sign back in with your verified household Google account.';
      }

      return (
        <div className="min-h-screen bg-[#06080D] flex items-center justify-center p-6">
          <div className="max-w-md w-full bg-[#0C1018] border border-white/[0.08] rounded-2xl p-6 space-y-4">
            <div className="flex items-center gap-2.5 text-rose-400">
              <AlertTriangle className="w-5 h-5 shrink-0" />
              <h1 className="text-lg font-semibold text-slate-100">Something went wrong</h1>
            </div>
            <p className="text-sm text-slate-400 leading-relaxed">{friendlyMessage}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-950 bg-emerald-500 hover:bg-emerald-400 rounded-lg transition-colors"
            >
              <RotateCcw className="w-4 h-4" />
              Reload Application
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
