import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Bot,
  Camera,
  Check,
  FilePlus2,
  ImagePlus,
  Loader2,
  RefreshCw,
  Sparkles,
  Trash2,
  X,
  ZoomIn,
} from 'lucide-react';
import type { TopicNoteImage } from '../types';
import {
  buildImageDataUrl,
  extractClipboardImageFiles,
  prepareNotePhotoImage,
} from '../utils/imageUtils';
import { extractNoteFromImage } from '../services/geminiService';
import {
  getAutoExtractNotesPref,
  setAutoExtractNotesPref,
} from '../services/noteImageStore';
import { MarkdownView } from './MarkdownView';

interface TopicNotePhotoGalleryProps {
  topicId: string;
  topicTitle: string;
  subjectName: string;
  images: TopicNoteImage[];
  model: string;
  cloudRulesMissing?: boolean;
  onAddImage: (item: TopicNoteImage) => void;
  onUpdateImage: (id: string, patch: Partial<TopicNoteImage>) => void;
  onDeleteImage: (id: string) => void;
  onAppendToMarkdownNote: (text: string) => void;
  onAskAiWithImage: (imageId: string) => void;
  onApiError: (msg: string | null) => void;
}

export const TopicNotePhotoGallery: React.FC<TopicNotePhotoGalleryProps> = ({
  topicId,
  topicTitle,
  subjectName,
  images,
  model,
  cloudRulesMissing = false,
  onAddImage,
  onUpdateImage,
  onDeleteImage,
  onAppendToMarkdownNote,
  onAskAiWithImage,
  onApiError,
}) => {
  const [autoExtract, setAutoExtract] = useState<boolean>(() => getAutoExtractNotesPref());
  const [processingFiles, setProcessingFiles] = useState(false);
  const [extractingId, setExtractingId] = useState<string | null>(null);
  const [localError, setLocalError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [lightboxId, setLightboxId] = useState<string | null>(null);
  const [captionDraft, setCaptionDraft] = useState('');

  const cameraInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const lightboxImage = lightboxId ? images.find((img) => img.id === lightboxId) ?? null : null;

  useEffect(() => {
    setCaptionDraft(lightboxImage?.caption ?? '');
  }, [lightboxImage?.id, lightboxImage?.caption]);

  const runExtractionForImage = async (img: TopicNoteImage) => {
    setExtractingId(img.id);
    onUpdateImage(img.id, { extractionStatus: 'pending', extractionError: undefined });

    const res = await extractNoteFromImage(
      {
        image: { mimeType: img.mimeType, data: img.dataBase64 },
        topicTitle,
        subjectName,
      },
      model
    );

    setExtractingId((curr) => (curr === img.id ? null : curr));

    if (!res.ok) {
      if (res.code === 'NO_API_KEY' || res.code === 'OFFLINE') {
        onUpdateImage(img.id, {
          extractionStatus: 'skipped',
          extractionError: res.message,
        });
      } else {
        onUpdateImage(img.id, {
          extractionStatus: 'error',
          extractionError: res.message,
        });
        onApiError(res.message);
      }
      return;
    }

    onApiError(null);
    const trimmedCaption = img.caption.trim();
    const shouldReplaceCaption =
      !trimmedCaption || trimmedCaption === 'Defter Notu' || trimmedCaption.startsWith('image');
    onUpdateImage(img.id, {
      extractedText: res.data.extractedText,
      caption: shouldReplaceCaption ? res.data.suggestedCaption : trimmedCaption,
      extractionStatus: 'ready',
      extractionError: undefined,
    });
  };

  const handleFilesSelected = async (files: File[]) => {
    if (files.length === 0) return;
    setLocalError(null);
    setProcessingFiles(true);

    const createdForExtraction: TopicNoteImage[] = [];

    for (const file of files.slice(0, 6)) {
      try {
        const prepared = await prepareNotePhotoImage(file);
        URL.revokeObjectURL(prepared.previewUrl);

        const now = new Date().toISOString();
        const rawBaseName = file.name.replace(/\.[^.]+$/, '').trim();
        const initialCaption =
          rawBaseName && !/^(image|img|photo|pxl|dsc|screenshot)/i.test(rawBaseName)
            ? rawBaseName.slice(0, 80)
            : 'Defter Notu';

        const item: TopicNoteImage = {
          id: `noteimg-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          topicId,
          mimeType: prepared.mimeType,
          dataBase64: prepared.data,
          width: prepared.width,
          height: prepared.height,
          caption: initialCaption,
          extractedText: '',
          extractionStatus: autoExtract ? 'pending' : 'skipped',
          createdAt: now,
          updatedAt: now,
        };

        onAddImage(item);
        if (autoExtract) {
          createdForExtraction.push(item);
        }
      } catch (err) {
        setLocalError(err instanceof Error ? err.message : 'Fotoğraf işlenemedi.');
      }
    }

    setProcessingFiles(false);

    for (const item of createdForExtraction) {
      await runExtractionForImage(item);
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const pasted = extractClipboardImageFiles(e.clipboardData);
    if (pasted.length > 0) {
      e.preventDefault();
      void handleFilesSelected(pasted);
    }
  };

  const handleToggleAutoExtract = () => {
    const next = !autoExtract;
    setAutoExtract(next);
    setAutoExtractNotesPref(next);
  };

  const handleCommitCaption = () => {
    if (!lightboxImage) return;
    const clean = captionDraft.trim().slice(0, 120) || 'Defter Notu';
    if (clean !== lightboxImage.caption) {
      onUpdateImage(lightboxImage.id, { caption: clean });
    }
  };

  return (
    <div
      onPaste={handlePaste}
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const dropped = Array.from(e.dataTransfer.files).filter((f) => f.type.startsWith('image/'));
        void handleFilesSelected(dropped);
      }}
      className={`rounded-2xl border p-3.5 transition-colors ${
        dragOver
          ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
          : 'border-[var(--line)] bg-[var(--surface)]'
      }`}
    >
      {/* Hidden inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          void handleFilesSelected(files);
        }}
        className="hidden"
        aria-label="Kamerayla not fotoğrafı çek"
      />
      <input
        ref={galleryInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        onChange={(e) => {
          const files = e.target.files ? Array.from(e.target.files) : [];
          e.target.value = '';
          void handleFilesSelected(files);
        }}
        className="hidden"
        aria-label="Galeriden not fotoğrafı yükle"
      />

      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--ink)]">
              Defter &amp; Not Fotoğrafları ({images.length})
            </h3>
            {processingFiles && (
              <span className="inline-flex items-center gap-1 text-[11px] text-[var(--accent)]">
                <Loader2 className="h-3 w-3 animate-spin" /> Sıkıştırılıyor...
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-[var(--muted)]">
            Telefondan çek veya PC&apos;de <kbd className="rounded border border-[var(--line)] px-1 font-mono-tech text-[10px]">Ctrl+V</kbd> yapıştır · Koç AI tüm okunan notları anında görür.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            role="switch"
            aria-checked={autoExtract}
            onClick={handleToggleAutoExtract}
            title="Fotoğraf eklendiğinde AI otomatik yazıya döküp Koç hafızasına ekler"
            className={`btn-tactile inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition whitespace-nowrap shrink-0 ${
              autoExtract
                ? 'border-[var(--sage)]/40 bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                : 'border-[var(--line)] bg-[var(--card)] text-[var(--muted)]'
            }`}
          >
            <Sparkles className="h-3 w-3" />
            <span>AI Oto-Oku: {autoExtract ? 'Açık' : 'Kapalı'}</span>
          </button>

          <button
            type="button"
            onClick={() => cameraInputRef.current?.click()}
            className="btn-tactile inline-flex items-center gap-1 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-2.5 py-1.5 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] whitespace-nowrap shrink-0"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>Kamera</span>
          </button>

          <button
            type="button"
            onClick={() => galleryInputRef.current?.click()}
            className="btn-primary inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold whitespace-nowrap shrink-0"
          >
            <ImagePlus className="h-3.5 w-3.5" />
            <span>Fotoğraf Ekle</span>
          </button>
        </div>
      </div>

      {localError && (
        <div className="mt-2.5 flex items-start gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-2.5 text-xs text-[var(--danger)]">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{localError}</span>
        </div>
      )}

      {images.length === 0 ? (
        <button
          type="button"
          onClick={() => galleryInputRef.current?.click()}
          className="mt-3 flex w-full flex-col items-center justify-center rounded-xl border border-dashed border-[var(--line-strong)] bg-[var(--card)]/60 px-4 py-5 text-center transition hover:border-[var(--accent)]"
        >
          <ImagePlus className="h-5 w-5 text-[var(--muted)]" />
          <span className="mt-1.5 text-xs font-medium text-[var(--ink)]">
            Bu konuya ait defter veya özet fotoğrafı ekle
          </span>
          <span className="mt-0.5 text-[11px] text-[var(--muted)]">
            Sürükle-bırak yapabilir, tıklayıp seçebilir veya Ctrl+V ile yapıştırabilirsin
          </span>
        </button>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
          {images.map((img) => {
            const imgUrl = buildImageDataUrl(img.mimeType, img.dataBase64);
            const isExtracting = img.extractionStatus === 'pending' || extractingId === img.id;
            return (
              <div
                key={img.id}
                className="group flex flex-col overflow-hidden rounded-xl border border-[var(--line)] bg-[var(--card)]"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-black/10">
                  <button
                    type="button"
                    onClick={() => setLightboxId(img.id)}
                    className="block h-full w-full focus:outline-none"
                    aria-label={`${img.caption} fotoğrafını büyüt`}
                  >
                    <img
                      src={imgUrl}
                      alt={img.caption || 'Konu not fotoğrafı'}
                      className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]"
                    />
                  </button>

                  {/* Status pill */}
                  <span
                    className={`pointer-events-none absolute top-1.5 left-1.5 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold backdrop-blur-sm ${
                      isExtracting
                        ? 'bg-amber-500/90 text-white'
                        : img.extractionStatus === 'ready'
                        ? 'bg-emerald-600/90 text-white'
                        : img.extractionStatus === 'error'
                        ? 'bg-rose-600/90 text-white'
                        : 'bg-zinc-900/75 text-zinc-100'
                    }`}
                  >
                    {isExtracting ? (
                      <>
                        <Loader2 className="h-2.5 w-2.5 animate-spin" /> Okunuyor
                      </>
                    ) : img.extractionStatus === 'ready' ? (
                      <>
                        <Check className="h-2.5 w-2.5" /> AI Okudu
                      </>
                    ) : img.extractionStatus === 'error' ? (
                      'Okunamadı'
                    ) : (
                      'Görsel'
                    )}
                  </span>

                  <button
                    type="button"
                    onClick={() => setLightboxId(img.id)}
                    aria-label="Tam ekran incele"
                    className="absolute right-1.5 bottom-1.5 rounded-lg bg-black/60 p-1.5 text-white opacity-0 transition group-hover:opacity-100 focus:opacity-100"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="flex items-center justify-between gap-1 px-2 py-1.5">
                  <button
                    type="button"
                    onClick={() => setLightboxId(img.id)}
                    className="min-w-0 flex-1 truncate text-left text-[11px] font-medium text-[var(--ink)] hover:text-[var(--accent)]"
                    title={img.caption}
                  >
                    {img.caption || 'Defter Notu'}
                  </button>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {img.extractionStatus !== 'ready' && !isExtracting && (
                      <button
                        type="button"
                        onClick={() => void runExtractionForImage(img)}
                        title="AI ile notu metne dök"
                        aria-label="AI ile notu metne dök"
                        className="rounded p-1 text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                      >
                        <Sparkles className="h-3 w-3" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onAskAiWithImage(img.id)}
                      title="Bu görseli Konu AI Asistanına sor"
                      aria-label="Bu görseli Konu AI Asistanına sor"
                      className="rounded p-1 text-[var(--sage)] hover:bg-[var(--sage-soft)]"
                    >
                      <Bot className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (lightboxId === img.id) setLightboxId(null);
                        onDeleteImage(img.id);
                      }}
                      title="Fotoğrafı sil"
                      aria-label="Fotoğrafı sil"
                      className="rounded p-1 text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {cloudRulesMissing && images.length > 0 && (
        <p className="mt-2 text-[10px] text-[var(--muted)]">
          Fotoğraflar bu cihazda güvenle saklanır ve okunan metin özetleri hesabınla senkronlanır. Fotoğrafların kendi kopyasını da cihazlar arasında eşitlemek için güncel Firestore kuralını yayınlaman gerekir.
        </p>
      )}

      {/* Lightbox Modal */}
      {lightboxImage && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6">
          <div
            className="fixed inset-0 bg-black/75 backdrop-blur-xs"
            onClick={() => setLightboxId(null)}
          />
          <div className="relative z-10 flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--card)] shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-[var(--line)] px-4 py-3">
              <input
                type="text"
                value={captionDraft}
                onChange={(e) => setCaptionDraft(e.target.value)}
                onBlur={handleCommitCaption}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleCommitCaption();
                }}
                aria-label="Fotoğraf başlığı"
                placeholder="Not başlığı ekle..."
                className="min-w-0 flex-1 rounded-lg border border-transparent bg-transparent px-2 py-1 text-sm font-semibold text-[var(--ink)] hover:border-[var(--line)] focus:border-[var(--accent)] focus:bg-[var(--surface)] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setLightboxId(null)}
                aria-label="Kapat"
                className="rounded-lg p-1.5 text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="grid min-h-0 flex-1 overflow-y-auto md:grid-cols-2">
              <div className="flex items-center justify-center bg-black/90 p-3">
                <img
                  src={buildImageDataUrl(lightboxImage.mimeType, lightboxImage.dataBase64)}
                  alt={lightboxImage.caption}
                  className="max-h-[65vh] w-auto rounded-lg object-contain"
                />
              </div>

              <div className="flex flex-col justify-between gap-4 p-4">
                <div className="space-y-2.5 overflow-y-auto">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                      AI Tarafından Okunan İçerik
                    </span>
                    <button
                      type="button"
                      disabled={
                        lightboxImage.extractionStatus === 'pending' ||
                        extractingId === lightboxImage.id
                      }
                      onClick={() => void runExtractionForImage(lightboxImage)}
                      className="btn-tactile inline-flex items-center gap-1 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-50"
                    >
                      <RefreshCw
                        className={`h-3 w-3 ${
                          lightboxImage.extractionStatus === 'pending' ||
                          extractingId === lightboxImage.id
                            ? 'animate-spin'
                            : ''
                        }`}
                      />
                      <span>{lightboxImage.extractedText ? 'Yeniden Oku' : 'AI ile Oku'}</span>
                    </button>
                  </div>

                  {lightboxImage.extractionStatus === 'pending' ||
                  extractingId === lightboxImage.id ? (
                    <div className="flex items-center gap-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 text-xs text-[var(--muted)]">
                      <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
                      <span>Görseldeki notlar, başlıklar ve şemalar çözümleniyor...</span>
                    </div>
                  ) : lightboxImage.extractedText.trim() ? (
                    <div className="max-h-[44vh] overflow-y-auto rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5 text-xs">
                      <MarkdownView content={lightboxImage.extractedText} />
                    </div>
                  ) : (
                    <div className="rounded-xl border border-dashed border-[var(--line)] bg-[var(--surface)] p-4 text-xs text-[var(--muted)]">
                      {lightboxImage.extractionError
                        ? lightboxImage.extractionError
                        : 'Henüz metin çıkarımı yapılmadı. "AI ile Oku" butonuna basarak bu görseli koçun ve arama alanının hafızasına ekleyebilirsin.'}
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      const idToAsk = lightboxImage.id;
                      setLightboxId(null);
                      onAskAiWithImage(idToAsk);
                    }}
                    className="btn-tactile inline-flex items-center gap-1.5 rounded-xl border border-[var(--sage)]/40 bg-[var(--sage-soft)] px-3 py-2 text-xs font-semibold text-[var(--sage-ink)]"
                  >
                    <Bot className="h-3.5 w-3.5" />
                    <span>Konu AI&apos;ya Sor</span>
                  </button>

                  {lightboxImage.extractedText.trim() && (
                    <button
                      type="button"
                      onClick={() => {
                        const header = `### 📷 ${lightboxImage.caption || 'Defter Notu'}`;
                        onAppendToMarkdownNote(`${header}\n\n${lightboxImage.extractedText.trim()}`);
                        setLightboxId(null);
                      }}
                      className="btn-primary inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold"
                    >
                      <FilePlus2 className="h-3.5 w-3.5" />
                      <span>Markdown Notuma Aktar</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
