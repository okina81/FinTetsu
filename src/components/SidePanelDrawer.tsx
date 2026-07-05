import { SidePanelContent } from '@/components/SidePanelContent';

/**
 * lg 未満で使う、右からスライドインするサイドパネルのドロワー（実装タスク 1）。
 * 中身は SidePanelContent を共有し、デスクトップの aside と同じ内容を表示する。
 * 背景オーバーレイをタップするか ✕ ボタンで閉じる。
 */
export function SidePanelDrawer({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-40 flex justify-end lg:hidden">
      {/* 外側タップで閉じる背景オーバーレイ */}
      <button
        type="button"
        aria-label="閉じる"
        onClick={onClose}
        className="absolute inset-0 touch-none bg-midnight-navy/70 backdrop-blur-sm"
      />
      <aside
        className="animate-drawer-in relative flex h-full w-[82vw] max-w-80 shrink-0 flex-col gap-4 overflow-y-auto bg-blueberry-700 p-4 shadow-pop-lg"
        aria-label="サイド情報パネル"
      >
        <div className="flex shrink-0 items-center justify-between">
          <h2 className="font-display text-base text-finance-gold">
            📋 情報パネル
          </h2>
          <button
            type="button"
            aria-label="閉じる"
            onClick={onClose}
            className="flex h-10 w-10 items-center justify-center rounded-full bg-blueberry-600 text-lg text-smoke-gray transition hover:text-off-white active:translate-y-0.5"
          >
            ✕
          </button>
        </div>
        <SidePanelContent />
      </aside>
    </div>
  );
}
