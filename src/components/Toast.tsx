export interface ToastData {
  id: number;
  message: string;
  tone?: "default" | "success" | "error";
  actionLabel?: string;
  onAction?: () => void;
}

interface ToastProps {
  toast: ToastData | null;
}

export function Toast({ toast }: ToastProps) {
  if (!toast) return null;

  const toneStyle =
    toast.tone === "error"
      ? "bg-red-600 text-white border-red-500/40"
      : toast.tone === "success"
        ? "bg-zinc-900 dark:bg-zinc-100 text-white dark:text-zinc-900 border-zinc-800 dark:border-zinc-200"
        : "bg-zinc-900 dark:bg-[#23232A] text-white dark:text-zinc-100 border-zinc-700/60 dark:border-white/10";

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-14 z-50 flex justify-center px-3">
      <div
        className={`pointer-events-auto flex items-center gap-2.5 px-3 py-1.5 rounded-lg border shadow-lg text-[12.5px] font-medium ${toneStyle}`}
      >
        <span>{toast.message}</span>
        {toast.actionLabel && toast.onAction && (
          <button
            type="button"
            onClick={toast.onAction}
            className="text-indigo-300 dark:text-indigo-400 hover:underline font-semibold ml-0.5"
          >
            {toast.actionLabel}
          </button>
        )}
      </div>
    </div>
  );
}
