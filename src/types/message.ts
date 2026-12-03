export type MessageStatus = "inbox" | "archived";

export interface Message {
  id: string;
  content: string;
  created_at: string;
  updated_at: string;
  status: MessageStatus;
}

export interface ImportResult {
  imported: number;
  skipped: number;
  failed: number;
}
