import { create } from 'zustand';

/** Never put a secret or an item's title in a toast: the screen may be shared. */
type Toast = { message: string; action?: { label: string; run: () => void } };

const useToast = create<{ toast: Toast | null }>(() => ({ toast: null }));
let timer: ReturnType<typeof setTimeout> | undefined;

export function showToast(message: string, action?: Toast['action']): void {
  useToast.setState({ toast: action ? { message, action } : { message } });
  clearTimeout(timer);
  timer = setTimeout(hide, action ? 8000 : 4000);
}
const hide = () => useToast.setState({ toast: null });

export function Toaster() {
  const toast = useToast((state) => state.toast);
  return (
    <div
      role="status"
      className="pointer-events-none fixed inset-x-4 bottom-20 z-30 md:bottom-4 flex justify-center"
    >
      {toast && (
        <div className="pointer-events-auto flex min-h-12 items-center gap-4 rounded-xl border border-line bg-overlay px-4 py-2 shadow-lg shadow-black/40 motion-safe:animate-rise">
          <span>{toast.message}</span>
          {toast.action && (
            <button
              type="button"
              className="min-h-9 rounded-lg px-2 font-semibold text-accent hover:underline"
              onClick={() => {
                toast.action?.run();
                hide();
              }}
            >
              {toast.action.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
