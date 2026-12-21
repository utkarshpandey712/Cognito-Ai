export type Role = 'user' | 'assistant';

export interface AttachmentMeta {
  id: string;
  kind: 'pdf' | 'image';
  name: string;
  mimeType: string;
  size?: number;
  previewUrl?: string;
  chars?: number;
}

export interface WebSource {
  title: string;
  url: string;
  snippet?: string;
}

export interface Message {
  id: string;
  role: Role;
  content: string;
  createdAt: number;
  provider?: string;
  model?: string;
  tokensIn?: number;
  tokensOut?: number;
  error?: boolean;
  attachments?: AttachmentMeta[];
  sources?: WebSource[];
}

export interface Conversation {
  id: string;
  title: string;
  messages: Message[];
  pinned: boolean;
  createdAt: number;
  updatedAt: number;
}

export type Theme = 'dark' | 'light';

export interface ModelInfo {
  id: string;
  label: string;
}

export interface ProviderCatalog {
  id: string;
  label: string;
  configured: boolean;
  ok: boolean;
  error: string | null;
  default_model: string | null;
  models: ModelInfo[];
}

export interface User {
  id: string;
  email: string;
  display_name: string | null;
  role: string;
}

export interface ChatMessageIn {
  role: Role;
  content: string;
}

export interface UploadPdfResponse {
  filename: string;
  chars: number;
  pdf_context: string;
}

export interface ChatStreamRequest {
  provider: string;
  model: string;
  messages: ChatMessageIn[];
  conversation_id?: string | null;
  web_search?: boolean;
  pdf_context?: string | null;
  pdf_filename?: string | null;
  image_base64?: string | null;
  mime_type?: string | null;
}
