import { Archive, Inbox } from "lucide-react";
import type { Message, MessageStatus } from "../types/message";
import { MessageItem } from "./MessageItem";

interface MessageListProps {
  messages: Message[];
  activeTab: MessageStatus;
  selectedIds: Set<string>;
  quickShortcut: string;
  onToggleCheck: (id: string) => void;
  onCopySingle: (message: Message) => void;
  onUpdate: (id: string, content: string) => Promise<void>;
  onArchiveToggle: (message: Message) => void;
  onDelete: (message: Message) => void;
}

export function MessageList({
  messages,
  activeTab,
  selectedIds,
  quickShortcut,
  onToggleCheck,
  onCopySingle,
  onUpdate,
  onArchiveToggle,
  onDelete,
}: MessageListProps) {
  if (messages.length === 0) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center px-6 text-center text-zinc-400 dark:text-zinc-500">
        {activeTab === "inbox" ? (
          <>
            <Inbox className="w-8 h-8 mb-2.5 opacity-45" strokeWidth={1.5} />
            <p className="text-[13px] font-medium text-zinc-500 dark:text-zinc-400">
              Inbox 还是空的
            </p>
            <p className="mt-1 text-[12px] text-zinc-400 dark:text-zinc-500">
              在上方输入想法，或按{" "}
              <kbd className="px-1.5 py-0.5 rounded bg-zinc-200/70 dark:bg-white/[0.07] text-zinc-600 dark:text-zinc-300 font-mono text-[11px]">
                {quickShortcut || "快捷键"}
              </kbd>{" "}
              随时记录
            </p>
          </>
        ) : (
          <>
            <Archive className="w-8 h-8 mb-2.5 opacity-45" strokeWidth={1.5} />
            <p className="text-[13px] font-medium text-zinc-500 dark:text-zinc-400">
              暂无已归档留言
            </p>
            <p className="mt-1 text-[12px] text-zinc-400 dark:text-zinc-500">
              处理完的留言归档后会保存在这里
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto">
      {messages.map((message) => (
        <MessageItem
          key={message.id}
          message={message}
          checked={selectedIds.has(message.id)}
          onToggleCheck={onToggleCheck}
          onCopySingle={onCopySingle}
          onUpdate={onUpdate}
          onArchiveToggle={onArchiveToggle}
          onDelete={onDelete}
        />
      ))}
    </div>
  );
}
