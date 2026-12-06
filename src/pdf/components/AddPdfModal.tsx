import React, { useRef, useState } from 'react';
import { FileUp, ShieldCheck, X } from 'lucide-react';
import { db, enqueueSync } from '../db/database';
import type { PdfMeta, PdfType } from '../types/models';
import { computeBlobSha256, createSyncId } from '../utils/hash';
import { inspectPdfPageCount, PdfPasswordRequiredError } from '../utils/pdfEngine';

const COMMON_SUBJECTS = [
  'Matematik',
  'Geometri',
  'Türkçe',
  'Fizik',
  'Kimya',
  'Biyoloji',
  'Tarih',
  'Coğrafya',
  'Felsefe',
  'İngilizce',
  'Genel',
];

interface AddPdfModalProps {
  isOpen: boolean;
  targetMissingPdf?: PdfMeta | null;
  onClose: () => void;
  onAdded: (pdf: PdfMeta) => void;
}

export const AddPdfModal: React.FC<AddPdfModalProps> = ({
  isOpen,
  targetMissingPdf = null,
  onClose,
  onAdded,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState(targetMissingPdf?.title ?? '');
  const [subject, setSubject] = useState(targetMissingPdf?.subject ?? 'Matematik');
  const [pdfType, setPdfType] = useState<PdfType>(targetMissingPdf?.pdfType ?? 'soru');
  const [needsPassword, setNeedsPassword] = useState(false);
  const [pdfPassword, setPdfPassword] = useState('');
  const [isProcessing, setIsProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  React.useEffect(() => {
    if (isOpen) {
      setSelectedFile(null);
      setTitle(targetMissingPdf?.title ?? '');
      setSubject(targetMissingPdf?.subject ?? 'Matematik');
      setPdfType(targetMissingPdf?.pdfType ?? 'soru');
      setNeedsPassword(false);
      setPdfPassword('');
      setError(null);
      setStatusMessage(null);
    }
  }, [isOpen, targetMissingPdf]);

  if (!isOpen) return null;

  const handleFilePick = (file: File | null) => {
    setError(null);
    setNeedsPassword(false);
    setPdfPassword('');
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      setError('Lütfen yalnızca PDF (.pdf) formatında bir dosya seçin.');
      return;
    }
    setSelectedFile(file);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ').trim());
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!selectedFile) {
      setError('Lütfen bir PDF dosyası seçin.');
      return;
    }
    if (!title.trim()) {
      setError('PDF adı boş bırakılamaz.');
      return;
    }
    if (!subject.trim()) {
      setError('Ders adı boş bırakılamaz.');
      return;
    }

    setIsProcessing(true);
    try {
      setStatusMessage('SHA-256 özeti hesaplanıyor...');
      const sha256 = await computeBlobSha256(selectedFile);

      setStatusMessage('PDF sayfa sayısı okunuyor...');
      const pageCount = await inspectPdfPageCount(selectedFile, pdfPassword || undefined);

      const now = Date.now();

      // Store binary file locally ONLY (never synced to Firestore)
      await db.pdfBlobs.put({
        sha256,
        blob: selectedFile,
        fileName: selectedFile.name,
        fileSize: selectedFile.size,
        addedAt: now,
      });

      // Check if linking to an existing synced PDF record (either explicitly targeted or matched via SHA-256)
      const matchedBySha = await db.pdfs.where('sha256').equals(sha256).first();
      let savedMeta: PdfMeta;

      if (targetMissingPdf) {
        // If user attached file to a remote-only card, link its sha256 so local file opens seamlessly
        if (targetMissingPdf.sha256 !== sha256) {
          await db.pdfBlobs.put({
            sha256: targetMissingPdf.sha256,
            blob: selectedFile,
            fileName: selectedFile.name,
            fileSize: selectedFile.size,
            addedAt: now,
          });
        }
        savedMeta = {
          ...targetMissingPdf,
          pageCount: pageCount || targetMissingPdf.pageCount,
          lastOpenedAt: now,
          clientUpdatedAt: now,
          deleted: false,
        };
        await db.pdfs.put(savedMeta);
        await enqueueSync('pdfs', savedMeta.id);
      } else if (matchedBySha) {
        savedMeta = {
          ...matchedBySha,
          title: title.trim(),
          subject: subject.trim(),
          pdfType,
          pageCount,
          deleted: false,
          lastOpenedAt: now,
          clientUpdatedAt: now,
        };
        await db.pdfs.put(savedMeta);
        await enqueueSync('pdfs', savedMeta.id);
      } else {
        savedMeta = {
          id: createSyncId('pdf'),
          sha256,
          title: title.trim(),
          subject: subject.trim(),
          pdfType,
          pageCount,
          lastPage: 1,
          answerKeyPage: 0,
          lastOpenedAt: now,
          deleted: false,
          clientUpdatedAt: now,
        };
        await db.pdfs.put(savedMeta);
        await enqueueSync('pdfs', savedMeta.id);
      }

      onAdded(savedMeta);
      onClose();
    } catch (err) {
      if (err instanceof PdfPasswordRequiredError) {
        setNeedsPassword(true);
        setError(err.message);
      } else {
        console.error('PDF ekleme hatası:', err);
        setError('PDF dosyası okunamadı. Dosyanın bozuk olmadığından emin olun.');
      }
    } finally {
      setIsProcessing(false);
      setStatusMessage(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 backdrop-blur-xs sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-pdf-modal-title"
    >
      <div className="max-h-[92dvh] w-full max-w-lg overflow-y-auto rounded-t-3xl border border-slate-200 bg-white p-6 shadow-xl sm:rounded-2xl [@media(max-height:560px)]:p-4 dark:border-neutral-800 dark:bg-neutral-900">
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-slate-300 sm:hidden dark:bg-neutral-700" />
        <div className="flex items-center justify-between gap-4">
          <h2 id="add-pdf-modal-title" className="text-lg font-semibold text-slate-900 dark:text-white">
            {targetMissingPdf ? 'Eksik PDF Dosyasını Ekle' : 'Yeni PDF Ekle'}
          </h2>
          <button
            type="button"
            aria-label="PDF ekleme penceresini kapat"
            onClick={onClose}
            className="inline-flex h-11 w-11 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:text-neutral-400 dark:hover:bg-neutral-800"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-4 [@media(max-height:560px)]:mt-2.5 [@media(max-height:560px)]:space-y-3">
          {targetMissingPdf && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/50 dark:text-amber-200">
              <strong>{targetMissingPdf.title}</strong> diğer cihazınızdan senkronlandı. Bu cihazda okumak için PDF dosyasını seçin; notlarınız ve yer imleriniz otomatik eşleşecektir.
            </p>
          )}

          <div>
            <label htmlFor="pdf-file-input" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              PDF Dosyası
            </label>
            <input
              id="pdf-file-input"
              ref={fileInputRef}
              type="file"
              accept=".pdf,application/pdf"
              onChange={(e) => handleFilePick(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="mt-1.5 flex min-h-[88px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-4 text-center hover:border-blue-500 hover:bg-blue-50/40 transition-colors dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-blue-400"
            >
              <FileUp className="h-6 w-6 text-blue-700 dark:text-blue-400" />
              <span className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {selectedFile ? selectedFile.name : 'Cihazdan PDF dosyası seçin'}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {selectedFile
                  ? `${(selectedFile.size / (1024 * 1024)).toFixed(2)} MB`
                  : '25-75 MB büyük taranmış PDF dosyaları desteklenir'}
              </span>
            </button>
          </div>

          {needsPassword && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900/60 dark:bg-amber-950/40">
              <label
                htmlFor="pdf-password-input"
                className="block text-xs font-semibold text-amber-900 dark:text-amber-200"
              >
                PDF Parolası
              </label>
              <input
                id="pdf-password-input"
                type="password"
                value={pdfPassword}
                onChange={(e) => setPdfPassword(e.target.value)}
                placeholder="Parola korumalı PDF için şifreyi girin"
                autoComplete="off"
                className="mt-1.5 min-h-[42px] w-full rounded-xl border border-amber-300 bg-white px-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none dark:border-amber-800 dark:bg-slate-900 dark:text-white"
              />
              <p className="mt-1 text-[11px] text-amber-800 dark:text-amber-300">
                Parola yalnızca bu cihazda sayfa sayısını okumak için kullanılır; kaydedilmez.
              </p>
            </div>
          )}

          <div>
            <label htmlFor="pdf-title-input" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
              Kitap / Not Adı
            </label>
            <input
              id="pdf-title-input"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Örn: TYT Matematik Soru Bankası"
              maxLength={200}
              disabled={Boolean(targetMissingPdf)}
              className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="pdf-subject-input" className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                Ders
              </label>
              <input
                id="pdf-subject-input"
                list="common-subjects-list"
                type="text"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                maxLength={80}
                disabled={Boolean(targetMissingPdf)}
                className="mt-1.5 min-h-[44px] w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <datalist id="common-subjects-list">
                {COMMON_SUBJECTS.map((s) => (
                  <option key={s} value={s} />
                ))}
              </datalist>
            </div>

            <div>
              <span className="block text-sm font-medium text-slate-700 dark:text-slate-200">
                PDF Türü
              </span>
              <div className="mt-1.5 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
                <button
                  type="button"
                  disabled={Boolean(targetMissingPdf)}
                  onClick={() => setPdfType('konu')}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    pdfType === 'konu'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Konu
                </button>
                <button
                  type="button"
                  disabled={Boolean(targetMissingPdf)}
                  onClick={() => setPdfType('soru')}
                  className={`min-h-[38px] rounded-lg px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap ${
                    pdfType === 'soru'
                      ? 'bg-white text-slate-900 shadow-xs dark:bg-slate-700 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-300'
                  }`}
                >
                  Soru
                </button>
              </div>
            </div>
          </div>

          <div className="flex items-start gap-2 rounded-xl bg-slate-50 p-3 text-xs text-slate-600 dark:bg-slate-800/60 dark:text-slate-300">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            <span>
              PDF dosyası asla buluta yüklenmez; yalnızca bu cihazda saklanır. Diğer cihazlarınızla SHA-256 özeti üzerinden eşleştirilir.
            </span>
          </div>

          {error && (
            <p role="alert" className="text-sm font-medium text-red-600 dark:text-red-400">
              {error}
            </p>
          )}

          {statusMessage && (
            <p className="text-sm text-blue-700 dark:text-blue-400">{statusMessage}</p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={isProcessing}
              className="min-h-[44px] rounded-xl border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={isProcessing}
              className="min-h-[44px] rounded-xl bg-blue-700 px-5 py-2 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors"
            >
              {isProcessing ? 'İşleniyor...' : targetMissingPdf ? 'Dosyayı Eşleştir' : 'Kütüphaneye Ekle'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
