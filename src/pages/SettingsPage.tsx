import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Upload,
  Trash2,
  ExternalLink,
  CalendarDays,
  Database,
  FileText,
  Cloud,
  LogOut,
  Loader2,
  Smartphone,
  Bell,
  Wifi,
  WifiOff,
  Sparkles,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  AlertCircle,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';
import {
  AppSettings,
  CurriculumData,
  FullBackupPayload,
  GeminiModelConfig,
  UserAppState,
} from '../types';
import { buildBackupPayload, DEFAULT_SETTINGS, validateBackupPayload } from '../utils/storage';
import { getTodayISO } from '../utils/dateUtils';
import { ConfirmModal } from '../components/ConfirmModal';
import { PWAInstallButton } from '../components/PWAInstallButton';
import { useFirebaseAuth } from '../contexts/FirebaseContext';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  fetchAvailableAiModels,
  AiModelsCheckResult,
  getUserGeminiApiKey,
  setUserGeminiApiKey,
  clearUserGeminiApiKey,
  getAiThinkingPreference,
  setAiThinkingPreference,
  AiThinkingPreference,
} from '../services/geminiService';

interface SettingsPageProps {
  curriculum: CurriculumData;
  userState: UserAppState;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onRestoreBackup: (payload: FullBackupPayload) => void;
  onResetCurriculum: () => void;
  onClearUserData: () => void;
}

type SettingsPanel = 'ai' | 'cloud' | 'exams' | 'backup' | 'pwa' | 'sources';
type ModelSlotKey = keyof GeminiModelConfig;

const QUICK_MODEL_PRESETS = [
  'gemini-3.6-flash',
  'gemini-3.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.8-flash',
];

export const SettingsPage: React.FC<SettingsPageProps> = ({
  curriculum,
  userState,
  onUpdateSettings,
  onRestoreBackup,
  onResetCurriculum,
  onClearUserData,
}) => {
  const { settings } = userState;
  const { user, signingIn, authError, syncStatus, lastSyncedAt, signInWithGoogle, signOutUser } =
    useFirebaseAuth();
  const { isInstalled } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [notifPermission, setNotifPermission] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported'
  );
  const [openPanel, setOpenPanel] = useState<SettingsPanel>('ai');
  const [backupMsg, setBackupMsg] = useState<string | null>(null);
  const [pendingRestore, setPendingRestore] = useState<FullBackupPayload | null>(null);
  const [confirmAction, setConfirmAction] = useState<'reset_curriculum' | 'clear_data' | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Gemini AI Model Router & BYOK API Key state
  const [savedApiKey, setSavedApiKey] = useState<string>(() => getUserGeminiApiKey());
  const [apiKeyInput, setApiKeyInput] = useState<string>(() => getUserGeminiApiKey());
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeyNotice, setApiKeyNotice] = useState<string | null>(null);
  const [thinkingPref, setThinkingPref] = useState<AiThinkingPreference>(() =>
    getAiThinkingPreference()
  );
  const [checkingModels, setCheckingModels] = useState(false);
  const [modelCheckResult, setModelCheckResult] = useState<AiModelsCheckResult | null>(null);
  const [assignTarget, setAssignTarget] = useState<ModelSlotKey | 'all'>('all');

  const handleThinkingPrefChange = (level: AiThinkingPreference) => {
    setThinkingPref(level);
    setAiThinkingPreference(level);
  };

  const handleSaveAndCheckApiKey = async () => {
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setApiKeyNotice(null);
      setModelCheckResult({
        ok: false,
        count: 0,
        totalFound: 0,
        models: [],
        defaultModel: 'gemini-3.6-flash',
        message: 'Lütfen önce kendi Gemini API anahtarını (AQ.... veya AIza...) gir.',
      });
      return;
    }

    setUserGeminiApiKey(trimmed);
    setSavedApiKey(trimmed);
    setApiKeyInput(trimmed);
    setApiKeyNotice('API anahtarın yalnızca bu tarayıcıya kaydedildi.');

    setCheckingModels(true);
    const result = await fetchAvailableAiModels(trimmed);
    setModelCheckResult(result);
    setCheckingModels(false);
  };

  const handleClearApiKey = () => {
    clearUserGeminiApiKey();
    setSavedApiKey('');
    setApiKeyInput('');
    setShowApiKey(false);
    setModelCheckResult(null);
    setApiKeyNotice('Kayıtlı API anahtarı bu tarayıcıdan silindi.');
  };

  const updateModelSlot = (slot: ModelSlotKey, value: string) => {
    onUpdateSettings({
      geminiModels: {
        ...settings.geminiModels,
        [slot]: value,
      },
    });
  };

  const assignModelToAll = (modelName: string) => {
    onUpdateSettings({
      geminiModels: {
        summary: modelName,
        planner: modelName,
        explain: modelName,
      },
    });
  };

  const handlePickAvailableModel = (modelName: string) => {
    if (assignTarget === 'all') {
      assignModelToAll(modelName);
    } else {
      updateModelSlot(assignTarget, modelName);
    }
  };

  const handleExportJson = () => {
    const payload = buildBackupPayload(curriculum, userState);
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ales-ags-kokpit-yedek-${getTodayISO()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setBackupMsg('Tüm verilerin JSON olarak indirildi.');
  };

  const handleImportJson = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const validation = validateBackupPayload(parsed);
      if (!validation.valid) {
        setBackupMsg(`Hata: ${validation.error}`);
        return;
      }
      setPendingRestore(validation.data);
    } catch {
      setBackupMsg('Hata: Seçilen dosya geçerli bir JSON değil.');
    } finally {
      e.target.value = '';
    }
  };

  const SETTINGS_TABS: Array<{
    key: SettingsPanel;
    label: string;
    badge?: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'ai',
      label: 'Gemini AI',
      badge: savedApiKey ? 'Aktif' : 'Eksik',
      icon: Sparkles,
    },
    {
      key: 'cloud',
      label: 'Bulut Senkron',
      badge: user ? (syncStatus === 'syncing' ? '...' : 'Bağlı') : 'Yerel',
      icon: Cloud,
    },
    {
      key: 'exams',
      label: 'Sınav & Tema',
      icon: CalendarDays,
    },
    {
      key: 'backup',
      label: 'Yedekleme',
      icon: Database,
    },
    {
      key: 'pwa',
      label: 'Uygulama (PWA)',
      badge: isInstalled ? 'Kurulu' : undefined,
      icon: Smartphone,
    },
    {
      key: 'sources',
      label: 'Kaynaklar',
      badge: String(curriculum.sources.length),
      icon: FileText,
    },
  ];

  return (
    <div className="animate-panel-enter min-w-0 space-y-6">
      <header>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--ink)] sm:text-[32px]">
          Koç Ayarları
        </h2>
        <p className="mt-1 text-xs text-[var(--muted)] sm:text-[13px]">
          Gemini API anahtarını, çoklu cihaz bulut senkronizasyonunu ve sınav hedeflerini buradan yönet.
        </p>
      </header>

      {/* Clean Horizontal Segmented Tab Bar (Replaces 6 Identical Launcher Cards) */}
      <div
        role="tablist"
        aria-label="Koç ayar kategorileri"
        className="flex flex-wrap gap-1 rounded-xl border border-[var(--line)] bg-[var(--card)] p-1"
      >
        {SETTINGS_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = openPanel === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => setOpenPanel(tab.key)}
              className={`btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                  : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.badge && (
                <span
                  className={`font-mono-tech text-[10px] ${
                    isActive
                      ? 'opacity-80'
                      : tab.key === 'ai' && !savedApiKey
                      ? 'text-[var(--accent)]'
                      : 'text-[var(--muted)]'
                  }`}
                >
                  · {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* 0. Cloud Sync Panel */}
      {openPanel === 'cloud' && (
        <section className="coach-card space-y-4 p-5">
          <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
            Çoklu Cihaz Bulut Senkronizasyonu (Firebase)
          </h3>

          {user ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--sage)]/25 bg-[var(--sage-soft)] p-3.5 text-xs text-[var(--sage-ink)]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <div className="min-w-0">
                  <div className="font-semibold">
                    Bağlı hesap: {user.displayName || user.email}
                  </div>
                  <p className="mt-0.5 opacity-90">
                    Notların, konu ilerlemen, haftalık planın, test kayıtların ve kronometre verilerin bulutta anlık senkronize ediliyor. Telefonundan aynı Google hesabıyla girdiğinde tüm verilerin otomatik gelir.
                  </p>
                  {lastSyncedAt && (
                    <p className="font-mono-tech mt-1 text-[11px] opacity-80">
                      Son eşitleme: {new Date(lastSyncedAt).toLocaleTimeString('tr-TR')}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => void signOutUser()}
                className="btn-tactile inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--line-strong)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Google Hesabından Çıkış Yap
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5 text-xs text-[var(--muted)]">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
                <div>
                  <div className="font-semibold text-[var(--ink)]">
                    Şu an yalnızca bu cihazda (yerel) kayıt tutuluyor
                  </div>
                  <p className="mt-1 leading-relaxed">
                    Google hesabınla giriş yaptığında bu cihazdaki mevcut verilerin otomatik olarak buluta aktarılır. Ardından telefonundan veya başka bir bilgisayardan aynı hesapla girdiğinde tüm notların ve planların anlık eşitlenir.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void signInWithGoogle()}
                disabled={signingIn}
                className="btn-primary inline-flex min-h-[40px] items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-60"
              >
                {signingIn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Cloud className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                {signingIn ? 'Bağlanıyor...' : 'Google ile Giriş Yap ve Senkronize Et'}
              </button>
            </div>
          )}

          {authError && (
            <div className="rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] p-3 text-xs text-[var(--danger)]">
              {authError}
            </div>
          )}
        </section>
      )}

      {/* 0.25 Gemini AI & Smart Model Router */}
      {openPanel === 'ai' && (
        <section className="coach-card min-w-0 space-y-4 p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <h3 className="font-editorial truncate text-base font-semibold text-[var(--ink)]">
                Gemini AI ve Model Yönlendirici
              </h3>
            </div>
            <span
              className={`font-mono-tech inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                savedApiKey
                  ? 'bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                  : 'bg-[var(--accent-soft)] text-[var(--accent)]'
              }`}
            >
              {savedApiKey ? 'Tarayıcıda Kayıtlı' : 'Anahtar Girilmedi'}
            </span>
          </div>

          {/* Manual BYOK API Key Box */}
          <div className="space-y-3 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4 text-xs text-[var(--muted)]">
            <div className="flex items-center gap-2 font-semibold text-[var(--ink)]">
              <KeyRound className="h-4 w-4 shrink-0 text-[var(--accent)]" aria-hidden="true" />
              <span>Kişisel Gemini API Anahtarı (Tek Anahtar · Hem Koç Hem PDF)</span>
            </div>

            <p className="leading-relaxed">
              Otomatik sunucu anahtarı kapalıdır; kendi Gemini API anahtarını girdiğinde hem Sınav Koçu hem Soru &amp; PDF AI çözücü aynı anahtarla çalışır. Anahtarın yalnızca bu tarayıcıda (<code className="font-mono-tech">localStorage</code>) saklanır.
            </p>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <div className="relative min-w-0 flex-1">
                <input
                  id="user-gemini-api-key"
                  type={showApiKey ? 'text' : 'password'}
                  value={apiKeyInput}
                  onChange={(e) => {
                    setApiKeyInput(e.target.value);
                    if (apiKeyNotice) setApiKeyNotice(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void handleSaveAndCheckApiKey();
                    }
                  }}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="AQ.... veya AIza... (Google AI Studio API anahtarını yapıştır)"
                  aria-label="Kişisel Gemini API Anahtarı"
                  className="font-mono-tech min-h-[40px] w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] py-2 pr-10 pl-3 text-xs text-[var(--ink)] placeholder:text-[var(--muted)] outline-none focus:border-[var(--accent)]"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((prev) => !prev)}
                  aria-label={showApiKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
                  className="btn-tactile absolute top-1/2 right-1.5 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                >
                  {showApiKey ? <EyeOff className="h-3.5 w-3.5" aria-hidden="true" /> : <Eye className="h-3.5 w-3.5" aria-hidden="true" />}
                </button>
              </div>

              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="btn-tactile inline-flex min-h-[40px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                API Anahtarı Al
                <ExternalLink className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
              </a>
            </div>

            {apiKeyNotice && (
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--sage)]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{apiKeyNotice}</span>
              </div>
            )}
          </div>

          {/* Action Row */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSaveAndCheckApiKey()}
              disabled={checkingModels}
              className="btn-primary inline-flex min-h-[40px] items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-60"
            >
              {checkingModels ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {checkingModels ? 'Doğrulanıyor ve Taranıyor...' : 'Kaydet ve Modelleri Kontrol Et'}
            </button>

            {savedApiKey && (
              <button
                type="button"
                onClick={handleClearApiKey}
                className="btn-tactile inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2 text-xs font-semibold text-[var(--danger)]"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Anahtarı Sil
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                onUpdateSettings({
                  geminiModels: { ...DEFAULT_SETTINGS.geminiModels },
                });
                handleThinkingPrefChange('auto');
              }}
              className="btn-tactile inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Varsayılana Dön
            </button>
          </div>

          {/* Thinking Depth Selector */}
          <div className="space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-xs font-semibold text-[var(--ink)]">
                AI Düşünme Derinliği
              </span>
              <span className="font-mono-tech text-[10px] font-semibold text-[var(--accent)] uppercase">
                {thinkingPref === 'auto'
                  ? 'Akıllı (Görsel: HIGH · Plan: MED · Koç: LOW)'
                  : `Sabit: ${thinkingPref.toUpperCase()}`}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(
                [
                  {
                    id: 'auto',
                    title: 'Akıllı (Önerilen)',
                    desc: 'Soruda HIGH, planda MEDIUM, koçta LOW',
                  },
                  {
                    id: 'low',
                    title: 'Hızlı (LOW)',
                    desc: 'En hızlı yanıt, kısa sohbetler',
                  },
                  {
                    id: 'medium',
                    title: 'Dengeli (MEDIUM)',
                    desc: 'Orta hız, dikkatli analiz',
                  },
                  {
                    id: 'high',
                    title: 'Derin (HIGH)',
                    desc: 'Maksimum doğruluk, zor sorular',
                  },
                ] as const
              ).map((opt) => {
                const active = thinkingPref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleThinkingPrefChange(opt.id)}
                    className={`btn-tactile rounded-lg border px-2.5 py-2 text-left ${
                      active
                        ? 'border-[var(--ink)] bg-[var(--card)] text-[var(--ink)]'
                        : 'border-[var(--line)] bg-[var(--card)]/70 text-[var(--muted)] hover:border-[var(--line-strong)]'
                    }`}
                  >
                    <div className="text-[11px] font-semibold">{opt.title}</div>
                    <div className="mt-0.5 text-[10px] leading-snug opacity-85">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Connection Status */}
          {modelCheckResult && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                modelCheckResult.ok
                  ? 'border-[var(--sage)]/25 bg-[var(--sage-soft)] text-[var(--sage-ink)]'
                  : 'border-[var(--danger)]/30 bg-[var(--danger-soft)] text-[var(--danger)]'
              }`}
            >
              {modelCheckResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              )}
              <span className="font-medium">
                {modelCheckResult.ok
                  ? `Bağlantı başarılı! Kendi API anahtarında ${modelCheckResult.count} adet sohbet/analiz modeli bulundu.`
                  : modelCheckResult.message}
              </span>
            </div>
          )}

          {/* 3 Task-Based Model Router Inputs */}
          <div className="grid min-w-0 gap-3 sm:grid-cols-3">
            <div className="min-w-0">
              <label
                htmlFor="ai-model-summary"
                className="block text-[11px] font-semibold text-[var(--muted)]"
              >
                Konu Sohbeti &amp; Test Analizi
              </label>
              <input
                id="ai-model-summary"
                type="text"
                value={settings.geminiModels.summary}
                onFocus={() => setAssignTarget('summary')}
                onChange={(e) => updateModelSlot('summary', e.target.value)}
                placeholder="gemini-3.6-flash"
                className={`font-mono-tech mt-1 w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none ${
                  assignTarget === 'summary'
                    ? 'border-[var(--accent)]'
                    : 'border-[var(--line-strong)]'
                }`}
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="ai-model-planner"
                className="block text-[11px] font-semibold text-[var(--muted)]"
              >
                Haftalık Plan &amp; AI Koç
              </label>
              <input
                id="ai-model-planner"
                type="text"
                value={settings.geminiModels.planner}
                onFocus={() => setAssignTarget('planner')}
                onChange={(e) => updateModelSlot('planner', e.target.value)}
                placeholder="gemini-3.6-flash"
                className={`font-mono-tech mt-1 w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none ${
                  assignTarget === 'planner'
                    ? 'border-[var(--accent)]'
                    : 'border-[var(--line-strong)]'
                }`}
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="ai-model-explain"
                className="block text-[11px] font-semibold text-[var(--muted)]"
              >
                Soru Fotoğrafı &amp; Basit Anlatım
              </label>
              <input
                id="ai-model-explain"
                type="text"
                value={settings.geminiModels.explain}
                onFocus={() => setAssignTarget('explain')}
                onChange={(e) => updateModelSlot('explain', e.target.value)}
                placeholder="gemini-3.6-flash"
                className={`font-mono-tech mt-1 w-full rounded-lg border bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none ${
                  assignTarget === 'explain'
                    ? 'border-[var(--accent)]'
                    : 'border-[var(--line-strong)]'
                }`}
              />
            </div>
          </div>

          {/* Quick Assign Presets for All Tasks */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[var(--muted)]">
              Hızlı Alternatif Ata (tüm görevler):
            </span>
            {QUICK_MODEL_PRESETS.map((preset) => {
              const allMatch =
                settings.geminiModels.summary === preset &&
                settings.geminiModels.planner === preset &&
                settings.geminiModels.explain === preset;
              return (
                <button
                  key={preset}
                  type="button"
                  onClick={() => assignModelToAll(preset)}
                  className={`btn-tactile font-mono-tech rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                    allMatch
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          {/* Live Discovered Models List */}
          {modelCheckResult?.ok && modelCheckResult.models.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  Erişilebilen Modeller (tıkla ve ata):
                </span>
                <div className="inline-flex items-center gap-1 rounded-md bg-[var(--bg)] p-0.5 text-[10px] font-semibold">
                  {(
                    [
                      { id: 'all', label: 'Tümü' },
                      { id: 'summary', label: 'Sohbet' },
                      { id: 'planner', label: 'Plan' },
                      { id: 'explain', label: 'Görsel' },
                    ] as const
                  ).map((target) => (
                    <button
                      key={target.id}
                      type="button"
                      onClick={() => setAssignTarget(target.id)}
                      className={`btn-tactile rounded px-2 py-0.5 ${
                        assignTarget === target.id
                          ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                          : 'text-[var(--muted)]'
                      }`}
                    >
                      {target.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {modelCheckResult.models.map((modelId) => {
                  const isUsed =
                    settings.geminiModels.summary === modelId ||
                    settings.geminiModels.planner === modelId ||
                    settings.geminiModels.explain === modelId;
                  return (
                    <button
                      key={modelId}
                      type="button"
                      onClick={() => handlePickAvailableModel(modelId)}
                      className={`btn-tactile font-mono-tech rounded-md border px-2 py-1 text-[11px] ${
                        isUsed
                          ? 'border-[var(--sage)]/45 bg-[var(--sage-soft)] font-semibold text-[var(--sage-ink)]'
                          : 'border-[var(--line)] bg-[var(--card)] text-[var(--muted)] hover:border-[var(--line-strong)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {modelId}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </section>
      )}

      {/* 0.5 PWA Mobile Setup & Guide */}
      {openPanel === 'pwa' && (
        <section className="coach-card space-y-4 p-5">
          <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
            Telefon &amp; PWA Kurulum Rehberi
          </h3>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[var(--ink)]">
                  1. Ana Ekrana Ekleme
                </span>
                <span className="font-mono-tech text-[11px] font-semibold text-[var(--accent)]">
                  {isInstalled ? 'Kurulu' : 'Tarayıcı'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
                <strong>Android (Chrome):</strong> Sağ üst menü → <em>Uygulamayı yükle / Ana ekrana ekle</em>.
                <br />
                <strong>iPhone (Safari):</strong> Alt çubuk <em>Paylaş</em> → <em>Ana Ekrana Ekle</em>.
              </p>
              <div className="mt-3">
                <PWAInstallButton compact />
              </div>
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  <Bell className="h-3.5 w-3.5 text-[var(--accent)]" aria-hidden="true" />
                  2. Bildirim İzni
                </span>
                <span className="font-mono-tech text-[11px] font-semibold text-[var(--accent)]">
                  {notifPermission === 'granted'
                    ? 'İzinli'
                    : notifPermission === 'denied'
                    ? 'Engelli'
                    : notifPermission === 'unsupported'
                    ? 'Yok'
                    : 'Bekliyor'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
                iPhone’da bildirimler yalnızca uygulamayı <strong>Ana Ekrana</strong> ekleyip oradan açtığında etkinleşir.
              </p>
              {notifPermission !== 'unsupported' && notifPermission !== 'granted' && (
                <button
                  type="button"
                  onClick={async () => {
                    if (typeof window === 'undefined' || !('Notification' in window)) return;
                    const result = await Notification.requestPermission();
                    setNotifPermission(result);
                  }}
                  className="btn-primary mt-3 inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold"
                >
                  <Bell className="h-3 w-3" aria-hidden="true" />
                  Bildirim İzni Ver
                </button>
              )}
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-semibold text-[var(--ink)]">
                  {isOnline ? (
                    <Wifi className="h-3.5 w-3.5 text-[var(--sage)]" aria-hidden="true" />
                  ) : (
                    <WifiOff className="h-3.5 w-3.5 text-[var(--amber)]" aria-hidden="true" />
                  )}
                  3. Çevrimdışı Çalışma
                </span>
                <span className="font-mono-tech text-[11px] font-semibold text-[var(--sage)]">
                  {isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[var(--muted)]">
                Service Worker ve yerel önbellek aktif: internet kesildiğinde kronometre, notlar ve plan çalışmaya devam eder; bağlantı gelince Firebase ile otomatik eşitlenir.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 1. Exam Dates & Appearance */}
      {openPanel === 'exams' && (
        <section className="coach-card space-y-4 p-5">
          <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
            Sınav Tarihleri ve Görünüm
          </h3>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="set-ales-date"
                className="block text-xs font-semibold text-[var(--muted)]"
              >
                2027 ALES/1 Tarihi
              </label>
              <input
                id="set-ales-date"
                type="date"
                value={settings.alesDate}
                onChange={(e) =>
                  onUpdateSettings({ alesDate: e.target.value, alesDateEstimated: true })
                }
                className="font-mono-tech mt-1 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="set-ags-date"
                className="block text-xs font-semibold text-[var(--muted)]"
              >
                2027 MEB-AGS-P1 Tarihi
              </label>
              <input
                id="set-ags-date"
                type="date"
                value={settings.agsDate}
                onChange={(e) =>
                  onUpdateSettings({ agsDate: e.target.value, agsDateEstimated: true })
                }
                className="font-mono-tech mt-1 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            <div>
              <label
                htmlFor="set-theme"
                className="block text-xs font-semibold text-[var(--muted)]"
              >
                Görünüm Teması
              </label>
              <select
                id="set-theme"
                value={settings.theme}
                onChange={(e) => onUpdateSettings({ theme: e.target.value as 'light' | 'dark' })}
                className="mt-1 w-full rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              >
                <option value="light">Elera Açık (Bento)</option>
                <option value="dark">Meyalab Koyu (Obsidian)</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[var(--line)] pt-3">
            <div>
              <div className="text-xs font-semibold text-[var(--ink)]">
                ÖABT Alan Modülü (P2 Branşları)
              </div>
              <p className="text-[11px] text-[var(--muted)]">
                MEB-AGS-P1 (Görsel İletişim Tasarımı) için kapalı tutulur.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.oabtEnabled}
              onClick={() => onUpdateSettings({ oabtEnabled: !settings.oabtEnabled })}
              className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.oabtEnabled ? 'bg-[var(--cta-bg)]' : 'bg-[var(--line-strong)]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-[var(--card)] transition-transform ${
                  settings.oabtEnabled ? 'translate-x-6' : 'translate-x-1'
                }`}
              />
            </button>
          </div>
        </section>
      )}

      {/* 3. JSON Backup & Data */}
      {openPanel === 'backup' && (
        <section className="coach-card space-y-3 p-5">
          <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
            Yedekleme ve Veri Yönetimi
          </h3>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="btn-primary inline-flex min-h-[38px] items-center gap-1.5 px-4 py-2 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              JSON Yedek İndir
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="btn-tactile inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-4 py-2 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--hover)]"
            >
              <Upload className="h-3.5 w-3.5" aria-hidden="true" />
              JSON Yedekten Yükle
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json"
              onChange={handleImportJson}
              className="hidden"
            />

            <button
              type="button"
              onClick={() => setConfirmAction('reset_curriculum')}
              className="btn-tactile min-h-[38px] rounded-lg border border-[var(--line-strong)] px-4 py-2 text-xs font-semibold text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
            >
              Müfredatı Varsayılana Sıfırla
            </button>

            <button
              type="button"
              onClick={() => setConfirmAction('clear_data')}
              className="btn-tactile inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--danger)]/30 px-4 py-2 text-xs font-semibold text-[var(--danger)] hover:bg-[var(--danger-soft)]"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              Çalışma Verilerini Temizle
            </button>
          </div>

          {backupMsg && (
            <p className="text-xs font-medium text-[var(--sage)]">{backupMsg}</p>
          )}
        </section>
      )}

      {/* 4. Curriculum Sources */}
      {openPanel === 'sources' && (
        <section className="coach-card p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-editorial text-base font-semibold text-[var(--ink)]">
              Resmî Müfredat Kaynakları
            </h3>
            <span className="font-mono-tech text-[11px] text-[var(--muted)]">
              Sürüm {curriculum.version} · {curriculum.lastUpdated}
            </span>
          </div>
          <div className="mt-3 divide-y divide-[var(--line)]">
            {curriculum.sources.map((src) => (
              <div key={src.id} className="py-3 text-xs first:pt-1 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[var(--ink)]">
                    {src.title} ({src.organization} · {src.year})
                  </span>
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[var(--accent)] hover:underline"
                  >
                    Resmî Belge <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </div>
                <p className="mt-1 text-[var(--muted)]">{src.note}</p>
              </div>
            ))}
          </div>
        </section>
      )}

      <ConfirmModal
        open={Boolean(pendingRestore)}
        title="Yedek geri yüklensin mi?"
        message={`Seçilen yedek dosyası (${pendingRestore?.exportedAt.slice(0, 10) ?? ''}) mevcut ilerleme, test kayıtları ve notlarının üzerine yazılacak.`}
        confirmLabel="Geri Yükle"
        onCancel={() => setPendingRestore(null)}
        onConfirm={() => {
          if (pendingRestore) {
            onRestoreBackup(pendingRestore);
            setBackupMsg('Yedek başarıyla geri yüklendi.');
          }
          setPendingRestore(null);
        }}
      />

      <ConfirmModal
        open={confirmAction === 'reset_curriculum'}
        title="Müfredat varsayılana sıfırlansın mı?"
        message="Resmî müfredat listesi yenilenecek; kişisel notların, test sonuçların ve çalışma sürelerin korunacak."
        confirmLabel="Sıfırla"
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          onResetCurriculum();
          setBackupMsg('Müfredat varsayılan haline güncellendi.');
          setConfirmAction(null);
        }}
      />

      <ConfirmModal
        open={confirmAction === 'clear_data'}
        title="Tüm çalışma verileri temizlensin mi?"
        message="Tüm konu ilerlemelerin, test kayıtların, notların ve haftalık planların kalıcı olarak silinecek."
        confirmLabel="Temizle"
        danger
        onCancel={() => setConfirmAction(null)}
        onConfirm={() => {
          onClearUserData();
          setBackupMsg('Tüm kullanıcı çalışma verileri temizlendi.');
          setConfirmAction(null);
        }}
      />
    </div>
  );
};
