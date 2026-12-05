import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
  details: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '', details: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    let parsedMessage = error.message || 'An unexpected error occurred.';
    let details = '';
    try {
      const parsed = JSON.parse(error.message);
      if (parsed && parsed.error) {
        parsedMessage = parsed.error;
        details = `${parsed.operationType?.toUpperCase() || 'OP'} on ${parsed.path || 'unknown'}`;
      }
    } catch {
      // Plain error message
    }
    return {
      hasError: true,
      message: parsedMessage,
      details,
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-white border border-slate-200 rounded-xl p-6 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="p-2.5 rounded-lg bg-red-50 text-red-700 shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-semibold text-slate-900">
                  Unable to complete operation
                </h2>
                <p className="mt-1 text-sm text-slate-600 break-words">
                  {this.state.message}
                </p>
                {this.state.details && (
                  <p className="mt-2 text-xs font-mono text-slate-500">
                    {this.state.details}
                  </p>
                )}
              </div>
            </div>
            <div className="mt-5 flex justify-end">
              <button
                type="button"
                onClick={() => {
                  this.setState({ hasError: false, message: '', details: '' });
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-[#0B162C] hover:bg-[#132444] rounded-lg transition-colors whitespace-nowrap"
              >
                <RotateCcw className="w-4 h-4" />
                Recover View
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
