import React from 'react';
import { RefreshCw } from 'lucide-react';
import { MascotOwl } from './MascotOwl';

interface AppErrorBoundaryState {
  hasError: boolean;
}

export class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  AppErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(): AppErrorBoundaryState {
    return { hasError: true };
  }

  override componentDidCatch(_error: Error, _info: React.ErrorInfo): void {
    // Keep classroom screen graceful instead of crashing to a blank page
  }

  private handleReload = () => {
    window.location.reload();
  };

  override render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-[#FFFDF7] p-6">
          <div className="max-w-md w-full rounded-3xl bg-white border-2 border-amber-300 shadow-xl p-6 text-center space-y-4">
            <div className="flex justify-center">
              <MascotOwl mood="thinking" size={84} />
            </div>
            <h1 className="text-xl font-black text-slate-800">
              Küçük bir aksaklık oldu!
            </h1>
            <p className="text-sm font-bold text-slate-600 leading-relaxed">
              Kaşif Baykuş haritayı yeniden düzenlemeye hazır. Aşağıdaki butona tıklayarak
              kaldığın yerden güvenle devam edebilirsin.
            </p>
            <button
              type="button"
              onClick={this.handleReload}
              className="btn-3d inline-flex items-center justify-center gap-2 px-5 py-3 rounded-2xl bg-sky-500 hover:bg-sky-600 border-sky-700 text-white font-black text-sm cursor-pointer"
            >
              <RefreshCw className="w-4 h-4" />
              <span>Haritayı Yenile</span>
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
