import { useEffect, useRef, useState } from 'react';
import {
  ArrowUp,
  FileText,
  Globe,
  Image as ImageIcon,
  Mic,
  Paperclip,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import { sendMessage, stopGeneration } from '../../hooks/useChat';
import { uploadPdf } from '../../lib/api';
import { useApp } from '../../store/useApp';
import { useSettings } from '../../styles/SettingsContext';

type ComposerProps = {
  onGenerateImage?: (prompt: string) => Promise<void> | void;
};

type PdfAttachment = {
  filename: string;
  chars: number;
  context: string;
};

export function Composer({ onGenerateImage }: ComposerProps) {
  const [text, setText] = useState('');
  const [imageMode, setImageMode] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [generatingImage, setGeneratingImage] = useState(false);
  const [uploadingPdf, setUploadingPdf] = useState(false);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  const [pdfAttachment, setPdfAttachment] = useState<PdfAttachment | null>(null);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string | null>(null);

  const streaming = useApp((s) => s.streamingId !== null);
  const setComposerContext = useApp((s: any) => s.setComposerContext);
  const busy = streaming || generatingImage || uploadingPdf;

  const ref = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const { settings } = useSettings();

  useEffect(() => {
    setComposerContext?.({
      webSearch,
      pdfContext: pdfAttachment?.context ?? null,
      pdfFilename: pdfAttachment?.filename ?? null,
      imageFile,
    });
  }, [setComposerContext, webSearch, pdfAttachment, imageFile]);

  useEffect(() => {
    return () => {
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    };
  }, [imagePreviewUrl]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    const enterToSend = settings?.enterToSend ?? true;
    if (enterToSend && e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void submit();
    }
  };

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 200) + 'px';
  }, [text]);

  const clearPdf = () => {
    setPdfAttachment(null);
    setAttachmentError(null);
  };

  const clearImage = () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setImagePreviewUrl(null);
    setImageFile(null);
    setAttachmentError(null);
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAttachmentError(null);
    const isPdf =
      file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');

    if (isPdf) {
      setUploadingPdf(true);
      try {
        const res = await uploadPdf(file);
        setPdfAttachment({
          filename: res.filename || file.name,
          chars: res.chars,
          context: res.pdf_context,
        });
      } catch (err) {
        setAttachmentError(
          err instanceof Error ? err.message : 'Failed to upload PDF.'
        );
      } finally {
        setUploadingPdf(false);
      }
      return;
    }

    const content = await file.text().catch(() => '');
    const snippet = content
      ? `\n\n[Attached file: ${file.name}]\n${content.slice(0, 4000)}`
      : `\n\n[Attached file: ${file.name}]`;
    setText((prev) => `${prev}${snippet}`.trim());
  };

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setAttachmentError(null);
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);

    setImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
  };

  const handleVoiceInput = () => {
    const SR =
      (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SR) {
      setAttachmentError('Voice input is not supported in this browser.');
      return;
    }
    setAttachmentError(null);
    try {
      const rec = new SR();
      rec.lang = 'en-US';
      rec.interimResults = false;
      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        if (transcript) {
          setText((prev) => (prev ? `${prev} ${transcript}` : transcript));
        }
      };
      rec.onerror = () => {
        setAttachmentError('Could not capture voice input. Check mic permission.');
      };
      rec.start();
    } catch {
      setAttachmentError('Voice input failed to start.');
    }
  };

  const submit = async () => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    const isSlashImage = trimmed.toLowerCase().startsWith('/image ');
    const shouldGenerateImage = imageMode || isSlashImage;
    const cleanPrompt = isSlashImage ? trimmed.slice(7).trim() : trimmed;

    if (shouldGenerateImage) {
      if (!cleanPrompt) return;
      if (!onGenerateImage) {
        console.error('onGenerateImage prop is missing in Composer');
        return;
      }

      setText('');
      setGeneratingImage(true);
      try {
        await onGenerateImage(cleanPrompt);
      } finally {
        setGeneratingImage(false);
      }
      return;
    }

    const payload = {
      webSearch,
      pdfContext: pdfAttachment?.context ?? null,
      pdfFilename: pdfAttachment?.filename ?? null,
      imageFile,
    };

    await (sendMessage as (msg: string, opts?: typeof payload) => Promise<void> | void)(
      trimmed,
      payload
    );

    setText('');
    clearPdf();
    clearImage();
  };

  return (
    <div className="mx-auto w-full max-w-3xl px-3 pb-[max(1rem,env(safe-area-inset-bottom))] sm:px-4">
      <div className="rounded-3xl border border-line bg-panel/95 p-2 shadow-xl shadow-black/15 backdrop-blur focus-within:border-main/30">
        {imageMode && (
          <div className="mx-2 mt-1 flex items-center justify-between rounded-xl bg-elev px-3 py-1 text-xs text-main">
            <span>Image Generation Mode active — describe the picture you want</span>
            <button
              type="button"
              onClick={() => setImageMode(false)}
              className="font-medium underline hover:opacity-80"
            >
              Chat mode
            </button>
          </div>
        )}

        {(pdfAttachment || imageFile || uploadingPdf || attachmentError) && (
          <div className="mx-2 mt-1.5 flex flex-wrap items-center gap-2">
            {uploadingPdf && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-elev px-2.5 py-1 text-xs text-muted">
                <FileText size={14} />
                Extracting PDF…
              </span>
            )}

            {pdfAttachment && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-elev px-2.5 py-1 text-xs text-main">
                <FileText size={14} className="text-main" />
                <span className="max-w-[220px] truncate">{pdfAttachment.filename}</span>
                <span className="text-muted">({pdfAttachment.chars} chars)</span>
                <button
                  type="button"
                  onClick={clearPdf}
                  aria-label="Remove PDF"
                  className="ml-0.5 text-muted hover:text-main"
                >
                  <X size={13} />
                </button>
              </span>
            )}

            {imageFile && (
              <span className="inline-flex items-center gap-1.5 rounded-xl bg-elev px-2 py-1 text-xs text-main">
                {imagePreviewUrl && (
                  <img
                    src={imagePreviewUrl}
                    alt={imageFile.name}
                    className="h-5 w-5 rounded object-cover"
                  />
                )}
                <span className="max-w-[180px] truncate">{imageFile.name}</span>
                <button
                  type="button"
                  onClick={clearImage}
                  aria-label="Remove image"
                  className="ml-0.5 text-muted hover:text-main"
                >
                  <X size={13} />
                </button>
              </span>
            )}

            {attachmentError && (
              <span className="text-xs text-amber-500">{attachmentError}</span>
            )}
          </div>
        )}

        <textarea
          ref={ref}
          rows={1}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={imageMode ? 'Describe an image to generate…' : 'Message Cognito AI…'}
          aria-label="Message"
          onKeyDown={handleKeyDown}
          style={{
            color: 'rgb(var(--main))',
            WebkitTextFillColor: 'rgb(var(--main))',
          }}
          className="max-h-52 w-full resize-none bg-transparent px-3 py-2 text-[15px] text-[#26140c] caret-orange-600 outline-none placeholder:text-stone-500 dark:text-[#f7f3ef] dark:caret-orange-400 dark:placeholder:text-stone-400"
        />

        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex min-w-0 items-center gap-0.5 overflow-x-auto">
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,.md,.csv,.json,.pdf"
              className="hidden"
              onChange={handleFileChange}
            />
            <input
              ref={imageInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              className="hidden"
              onChange={handleImageChange}
            />
            <button
              type="button"
              className="btn-icon shrink-0"
              title="Attach PDF or text file"
              aria-label="Attach file"
              onClick={() => fileInputRef.current?.click()}
            >
              <Paperclip size={18} />
            </button>
            <button
              type="button"
              className={`btn-icon shrink-0 ${imageFile ? 'bg-elev text-main' : ''}`}
              title="Attach image for analysis"
              aria-label="Attach image"
              onClick={() => imageInputRef.current?.click()}
            >
              <ImageIcon size={18} />
            </button>
            <button
              type="button"
              className={`btn-icon shrink-0 ${webSearch ? 'bg-elev text-main' : ''}`}
              title="Toggle web research"
              aria-label="Toggle web research"
              aria-pressed={webSearch}
              onClick={() => setWebSearch((prev) => !prev)}
            >
              <Globe size={18} />
            </button>
            <button
              type="button"
              className={`btn-icon shrink-0 ${imageMode ? 'bg-elev text-main' : ''}`}
              title="Generate image mode"
              aria-label="Generate image mode"
              aria-pressed={imageMode}
              onClick={() => setImageMode((prev) => !prev)}
            >
              <Sparkles size={18} />
            </button>
            <button
              type="button"
              className="btn-icon shrink-0"
              title="Voice input"
              aria-label="Voice input"
              onClick={handleVoiceInput}
            >
              <Mic size={18} />
            </button>
          </div>

          {streaming ? (
            <button
              type="button"
              onClick={stopGeneration}
              title="Stop generating"
              aria-label="Stop generating"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-stone-900 text-stone-50 hover:bg-stone-800 dark:bg-[#1c1917] dark:text-[#f5f5f4] dark:hover:bg-[#292524]"
            >
              <Square size={14} fill="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void submit()}
              disabled={!text.trim() || busy}
              title={imageMode ? 'Generate image' : 'Send'}
              aria-label={imageMode ? 'Generate image' : 'Send'}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-line bg-stone-900 text-stone-50 transition hover:bg-stone-800 disabled:opacity-40 dark:bg-[#1c1917] dark:text-[#f5f5f4] dark:hover:bg-[#292524]"
            >
              <ArrowUp size={18} />
            </button>
          )}
        </div>
      </div>
      <p className="mt-2 text-center text-xs text-muted">
        AI can make mistakes. Verify important information.
      </p>
    </div>
  );
}