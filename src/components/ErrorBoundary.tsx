import React from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: React.ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Beklenmeyen bir hata oluştu.',
    };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Uygulama hatası:', error, info);
  }

  render() {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let displayDetail = this.state.errorMessage;
    try {
      const parsed = JSON.parse(this.state.errorMessage);
      if (parsed && typeof parsed.error === 'string') {
        displayDetail = parsed.error.includes('Quota exceeded')
          ? 'Günlük ücretsiz bulut okuma/yazma kotası doldu. Kota yarın sıfırlanacaktır.'
          : parsed.error;
      }
    } catch {
      // Plain error message
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f1e7] p-6 text-[#231f1b] dark:bg-[#151210] dark:text-[#f4ede3]">
        <div className="w-full max-w-md rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-6 text-center shadow-sm dark:border-[#302923] dark:bg-[#1f1a17]">
          <AlertTriangle className="mx-auto h-8 w-8 text-[#b84a27] dark:text-[#e07a52]" />
          <h1 className="font-editorial mt-3 text-base font-bold">
            Bir senkronizasyon veya ekran hatası oluştu
          </h1>
          <p className="mt-2 break-words text-xs text-[#6c6358] dark:text-[#a69b8d]">
            {displayDetail}
          </p>
          <button
            type="button"
            onClick={() => window.location.reload()}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Uygulamayı Yenile
          </button>
        </div>
      </div>
    );
  }
}
