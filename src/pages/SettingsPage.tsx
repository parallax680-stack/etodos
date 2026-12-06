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
  ChevronRight,
  X,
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

type SettingsPanel = 'cloud' | 'ai' | 'pwa' | 'exams' | 'backup' | 'sources' | null;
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
  const [openPanel, setOpenPanel] = useState<SettingsPanel>(null);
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
    a.download = `ales-ags-kokpit-yedek-${new Date().toISOString().slice(0, 10)}.json`;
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

  const togglePanel = (key: Exclude<SettingsPanel, null>) => {
    setOpenPanel((prev) => (prev === key ? null : key));
  };

  const CARDS: Array<{
    key: Exclude<SettingsPanel, null>;
    title: string;
    subtitle: string;
    meta: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    {
      key: 'cloud',
      title: 'Bulut Senkronizasyonu',
      subtitle: 'Telefon ve bilgisayardan aynı verilerle anlık çalış.',
      meta: user ? (syncStatus === 'syncing' ? 'Eşitleniyor' : 'Bağlı') : 'Yerel',
      icon: Cloud,
    },
    {
      key: 'ai',
      title: 'Gemini AI & API Anahtarı',
      subtitle: 'Kişisel API anahtarı, bağlantı kontrolü ve görev bazlı model seçimi.',
      meta: savedApiKey ? settings.geminiModels.summary.replace(/^gemini-/, '') : 'Anahtar Yok',
      icon: Sparkles,
    },
    {
      key: 'pwa',
      title: 'Telefon & PWA Kurulumu',
      subtitle: 'Ana ekrana ekleme, bildirim izni ve çevrimdışı mod.',
      meta: isInstalled ? 'Kurulu' : 'Rehber',
      icon: Smartphone,
    },
    {
      key: 'exams',
      title: 'Sınav Tarihleri & Görünüm',
      subtitle: 'ALES/1, MEB-AGS-P1 tarihleri, tema ve ÖABT modülü.',
      meta: settings.theme === 'dark' ? 'Koyu' : 'Açık',
      icon: CalendarDays,
    },
    {
      key: 'backup',
      title: 'Yedekleme & Veri Yönetimi',
      subtitle: 'JSON yedek al, geri yükle veya verileri sıfırla.',
      meta: 'JSON',
      icon: Database,
    },
    {
      key: 'sources',
      title: 'Resmî Müfredat Kaynakları',
      subtitle: '2027 ÖSYM sınav takvimi ve MEB-AGS konu ağırlıkları.',
      meta: `${curriculum.sources.length} kaynak`,
      icon: FileText,
    },
  ];

  return (
    <div className="min-w-0 space-y-6">
      <div>
        <h2 className="text-[30px] leading-tight font-bold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
          Ayarlar
        </h2>
        <p className="mt-1 text-xs text-[#6c6358] dark:text-[#a69b8d]">
          Düzenlemek istediğin kategoriye tıkla.
        </p>
      </div>

      {/* Unified Click-to-Open Hub */}
      <div className="grid min-w-0 gap-3 sm:grid-cols-2">
        {CARDS.map((card) => {
          const Icon = card.icon;
          const isOpen = openPanel === card.key;
          return (
            <button
              key={card.key}
              type="button"
              onClick={() => togglePanel(card.key)}
              aria-expanded={isOpen}
              className={`flex flex-col justify-between rounded-2xl border p-4 text-left transition ${
                isOpen
                  ? 'border-[#b84a27] bg-[#b84a27]/[0.06] dark:border-[#e07a52] dark:bg-[#e07a52]/[0.09]'
                  : 'border-[#e4dac8] bg-[#fffdf8] hover:border-[#b84a27]/45 dark:border-[#302923] dark:bg-[#1f1a17] dark:hover:border-[#e07a52]/45'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <Icon className="h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                <span className="font-mono-tech text-[11px] font-semibold text-[#b84a27] dark:text-[#e07a52]">
                  {card.meta}
                </span>
              </div>
              <div className="mt-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                    {card.title}
                  </span>
                  <ChevronRight
                    className={`h-4 w-4 shrink-0 text-[#6c6358] transition-transform dark:text-[#a69b8d] ${
                      isOpen ? 'rotate-90 text-[#b84a27] dark:text-[#e07a52]' : ''
                    }`}
                  />
                </div>
                <p className="mt-1 text-xs text-[#6c6358] dark:text-[#a69b8d]">{card.subtitle}</p>
              </div>
            </button>
          );
        })}
      </div>

      {/* 0. Cloud Sync Panel */}
      {openPanel === 'cloud' && (
        <section className="space-y-4 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
              Çoklu Cihaz Bulut Senkronizasyonu (Firebase)
            </h3>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {user ? (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl bg-[#2d6a4f]/10 p-3 text-xs text-[#2d6a4f] dark:bg-[#52b788]/12 dark:text-[#52b788]">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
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
                className="inline-flex items-center gap-1.5 rounded-xl border border-[#d7cab6] px-3.5 py-2 text-xs font-semibold text-[#231f1b] transition hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:text-[#f4ede3] dark:hover:bg-[#29231e]"
              >
                <LogOut className="h-3.5 w-3.5" />
                Google Hesabından Çıkış Yap
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-start gap-2.5 rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-3.5 text-xs text-[#5a5147] dark:border-[#2d2620] dark:bg-[#181411] dark:text-[#b5a99a]">
                <Smartphone className="mt-0.5 h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                <div>
                  <div className="font-semibold text-[#231f1b] dark:text-[#f4ede3]">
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
                className="inline-flex items-center gap-2 rounded-xl bg-[#b84a27] px-4 py-2.5 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] disabled:opacity-60 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
              >
                {signingIn ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Cloud className="h-3.5 w-3.5" />
                )}
                {signingIn ? 'Bağlanıyor...' : 'Google ile Giriş Yap ve Senkronize Et'}
              </button>
            </div>
          )}

          {authError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
              {authError}
            </div>
          )}
        </section>
      )}

      {/* 0.25 Gemini AI & Smart Model Router */}
      {openPanel === 'ai' && (
        <section className="min-w-0 space-y-4 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-4 sm:p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
              <h3 className="truncate text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                Gemini AI ve Akıllı Model Yönlendirici
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Manual BYOK API Key Box */}
          <div className="space-y-3 rounded-xl border border-[#e6d5b8] bg-[#f9f1e2] p-3.5 text-xs text-[#5d4323] dark:border-[#493a27] dark:bg-[#261f16] dark:text-[#e5cfa9]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                <KeyRound className="h-4 w-4 shrink-0 text-[#b84a27] dark:text-[#e07a52]" />
                <span>Kişisel Gemini API Anahtarı (Elle Giriş)</span>
              </div>
              <span
                className={`font-mono-tech inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                  savedApiKey
                    ? 'bg-[#2d6a4f]/15 text-[#2d6a4f] dark:bg-[#52b788]/20 dark:text-[#52b788]'
                    : 'bg-[#b84a27]/15 text-[#b84a27] dark:bg-[#e07a52]/20 dark:text-[#e07a52]'
                }`}
              >
                {savedApiKey ? 'Tarayıcıda Kayıtlı' : 'Anahtar Girilmedi'}
              </span>
            </div>

            <p className="leading-relaxed opacity-90">
              Otomatik sunucu anahtarı kapalıdır; her kullanıcı kendi Gemini API anahtarını girer. Girdiğin anahtar yalnızca bu tarayıcıda (<code className="font-mono-tech">localStorage</code>) saklanır; bulut senkronizasyonuna ve JSON yedeklerine dahil edilmez.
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
                  className="font-mono-tech w-full rounded-xl border border-[#d7cab6] bg-[#fffdf8] py-2 pr-10 pl-3 text-xs text-[#231f1b] placeholder:text-[#8b8072] focus:border-[#b84a27] focus:outline-none dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3] dark:placeholder:text-[#7c7265] dark:focus:border-[#e07a52]"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey((prev) => !prev)}
                  aria-label={showApiKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1 text-[#6c6358] transition hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
                >
                  {showApiKey ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                </button>
              </div>

              <a
                href="https://aistudio.google.com/apikey"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#d7cab6] bg-[#fffdf8] px-3 py-2 text-xs font-semibold text-[#b84a27] transition hover:border-[#b84a27] dark:border-[#3e352d] dark:bg-[#181411] dark:text-[#e07a52] dark:hover:border-[#e07a52]"
              >
                API Anahtarı Al
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            {apiKeyNotice && (
              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#2d6a4f] dark:text-[#52b788]">
                <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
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
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-[#231f1b] px-4 py-2 text-xs font-semibold text-[#fffdf8] transition hover:bg-[#38312a] disabled:opacity-60 sm:min-h-0 dark:bg-[#e07a52] dark:text-[#151210] dark:hover:bg-[#eb8d68]"
            >
              {checkingModels ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              {checkingModels ? 'Doğrulanıyor ve Taranıyor...' : 'Kaydet ve Modelleri Kontrol Et'}
            </button>

            {savedApiKey && (
              <button
                type="button"
                onClick={handleClearApiKey}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-rose-500/30 bg-rose-500/5 px-3.5 py-2 text-xs font-semibold text-rose-700 transition hover:bg-rose-500/15 sm:min-h-0 dark:text-rose-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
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
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3.5 py-2 text-xs font-semibold text-[#5a5147] transition hover:bg-[#ebe2d2] sm:min-h-0 dark:border-[#3e352d] dark:bg-[#181411] dark:text-[#b5a99a] dark:hover:bg-[#29231e]"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Varsayılana Dön
            </button>
          </div>

          {/* Thinking Depth Selector (LOW / MEDIUM / HIGH / AUTO) */}
          <div className="space-y-2 rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-3.5 dark:border-[#2d2620] dark:bg-[#181411]">
            <div className="flex flex-wrap items-center justify-between gap-1.5">
              <span className="text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                AI Düşünme Derinliği (Doğruluk / Hız Dengesi)
              </span>
              <span className="font-mono-tech text-[10px] font-semibold text-[#b84a27] uppercase dark:text-[#e07a52]">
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
                    className={`rounded-xl border px-2.5 py-2 text-left transition ${
                      active
                        ? 'border-[#b84a27] bg-[#b84a27]/12 text-[#231f1b] dark:border-[#e07a52] dark:bg-[#e07a52]/15 dark:text-[#f4ede3]'
                        : 'border-[#e4dac8] bg-[#fffdf8] text-[#5a5147] hover:border-[#b84a27]/45 dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#b5a99a]'
                    }`}
                  >
                    <div className="text-[11px] font-bold">{opt.title}</div>
                    <div className="mt-0.5 text-[10px] leading-snug opacity-80">{opt.desc}</div>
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
                  ? 'border-[#2d6a4f]/25 bg-[#2d6a4f]/10 text-[#2d6a4f] dark:border-[#52b788]/30 dark:bg-[#52b788]/12 dark:text-[#52b788]'
                  : 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              }`}
            >
              {modelCheckResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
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
                className="block text-[11px] font-semibold text-[#5a5147] dark:text-[#b5a99a]"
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
                className={`font-mono-tech mt-1 w-full rounded-xl border bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] focus:outline-none dark:bg-[#151210] dark:text-[#f4ede3] ${
                  assignTarget === 'summary'
                    ? 'border-[#b84a27] dark:border-[#e07a52]'
                    : 'border-[#d7cab6] dark:border-[#3e352d]'
                }`}
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="ai-model-planner"
                className="block text-[11px] font-semibold text-[#5a5147] dark:text-[#b5a99a]"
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
                className={`font-mono-tech mt-1 w-full rounded-xl border bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] focus:outline-none dark:bg-[#151210] dark:text-[#f4ede3] ${
                  assignTarget === 'planner'
                    ? 'border-[#b84a27] dark:border-[#e07a52]'
                    : 'border-[#d7cab6] dark:border-[#3e352d]'
                }`}
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="ai-model-explain"
                className="block text-[11px] font-semibold text-[#5a5147] dark:text-[#b5a99a]"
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
                className={`font-mono-tech mt-1 w-full rounded-xl border bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] focus:outline-none dark:bg-[#151210] dark:text-[#f4ede3] ${
                  assignTarget === 'explain'
                    ? 'border-[#b84a27] dark:border-[#e07a52]'
                    : 'border-[#d7cab6] dark:border-[#3e352d]'
                }`}
              />
            </div>
          </div>

          {/* Quick Assign Presets for All Tasks */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] font-medium text-[#6c6358] dark:text-[#a69b8d]">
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
                  className={`font-mono-tech rounded-lg border px-2.5 py-1 text-[11px] font-medium transition ${
                    allMatch
                      ? 'border-[#b84a27] bg-[#b84a27]/12 text-[#b84a27] dark:border-[#e07a52] dark:bg-[#e07a52]/15 dark:text-[#e07a52]'
                      : 'border-[#e4dac8] bg-[#f8f3e9] text-[#5a5147] hover:border-[#b84a27]/45 dark:border-[#302923] dark:bg-[#181411] dark:text-[#b5a99a]'
                  }`}
                >
                  {preset}
                </button>
              );
            })}
          </div>

          {/* Live Discovered Models List */}
          {modelCheckResult?.ok && modelCheckResult.models.length > 0 && (
            <div className="space-y-2.5 rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-3.5 dark:border-[#2d2620] dark:bg-[#181411]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  Erişilebilen Modeller (tıkla ve ata):
                </span>
                <div className="inline-flex items-center gap-1 rounded-lg bg-[#efe7d8] p-0.5 text-[10px] font-semibold dark:bg-[#231e1a]">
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
                      className={`rounded-md px-2 py-0.5 transition ${
                        assignTarget === target.id
                          ? 'bg-[#b84a27] text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]'
                          : 'text-[#6c6358] dark:text-[#a69b8d]'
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
                      className={`font-mono-tech rounded-lg border px-2 py-1 text-[11px] transition ${
                        isUsed
                          ? 'border-[#2d6a4f]/45 bg-[#2d6a4f]/12 font-semibold text-[#2d6a4f] dark:border-[#52b788]/50 dark:bg-[#52b788]/15 dark:text-[#52b788]'
                          : 'border-[#e4dac8] bg-[#fffdf8] text-[#5a5147] hover:border-[#b84a27]/45 hover:text-[#231f1b] dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#b5a99a] dark:hover:text-[#f4ede3]'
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
        <section className="space-y-4 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
              Telefon & PWA Kurulum Rehberi
            </h3>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-3.5 dark:border-[#2d2620] dark:bg-[#181411]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  1. Ana Ekrana Ekleme
                </span>
                <span className="font-mono-tech text-[11px] font-semibold text-[#b84a27] dark:text-[#e07a52]">
                  {isInstalled ? 'Kurulu' : 'Tarayıcı'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#5a5147] dark:text-[#b5a99a]">
                <strong>Android (Chrome):</strong> Sağ üst menü → <em>Uygulamayı yükle / Ana ekrana ekle</em>.
                <br />
                <strong>iPhone (Safari):</strong> Alt çubuk <em>Paylaş</em> → <em>Ana Ekrana Ekle</em>.
              </p>
              <div className="mt-3">
                <PWAInstallButton compact />
              </div>
            </div>

            <div className="rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-3.5 dark:border-[#2d2620] dark:bg-[#181411]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  <Bell className="h-3.5 w-3.5 text-[#b84a27] dark:text-[#e07a52]" />
                  2. Bildirim İzni
                </span>
                <span className="font-mono-tech text-[11px] font-semibold text-[#b84a27] dark:text-[#e07a52]">
                  {notifPermission === 'granted'
                    ? 'İzinli'
                    : notifPermission === 'denied'
                    ? 'Engelli'
                    : notifPermission === 'unsupported'
                    ? 'Yok'
                    : 'Bekliyor'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#5a5147] dark:text-[#b5a99a]">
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
                  className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-[#b84a27] px-3 py-1.5 text-[11px] font-semibold text-[#fffdf8] transition hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210]"
                >
                  <Bell className="h-3 w-3" />
                  Bildirim İzni Ver
                </button>
              )}
            </div>

            <div className="rounded-xl border border-[#ece3d3] bg-[#f8f3e9] p-3.5 dark:border-[#2d2620] dark:bg-[#181411]">
              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[#231f1b] dark:text-[#f4ede3]">
                  {isOnline ? (
                    <Wifi className="h-3.5 w-3.5 text-[#2d6a4f] dark:text-[#52b788]" />
                  ) : (
                    <WifiOff className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  )}
                  3. Çevrimdışı Çalışma
                </span>
                <span className="font-mono-tech text-[11px] font-semibold text-[#2d6a4f] dark:text-[#52b788]">
                  {isOnline ? 'Çevrimiçi' : 'Çevrimdışı'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] leading-relaxed text-[#5a5147] dark:text-[#b5a99a]">
                Service Worker ve yerel önbellek aktif: internet kesildiğinde kronometre, notlar ve plan çalışmaya devam eder; bağlantı gelince Firebase ile otomatik eşitlenir.
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 1. Exam Dates & Appearance */}
      {openPanel === 'exams' && (
        <section className="space-y-4 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
              Sınav Tarihleri ve Görünüm
            </h3>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                htmlFor="set-ales-date"
                className="block text-xs font-semibold text-[#6c6358] dark:text-[#a69b8d]"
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
                className="font-mono-tech mt-1 w-full rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
              />
            </div>

            <div>
              <label
                htmlFor="set-ags-date"
                className="block text-xs font-semibold text-[#6c6358] dark:text-[#a69b8d]"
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
                className="font-mono-tech mt-1 w-full rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
              />
            </div>

            <div>
              <label
                htmlFor="set-theme"
                className="block text-xs font-semibold text-[#6c6358] dark:text-[#a69b8d]"
              >
                Görünüm Teması
              </label>
              <select
                id="set-theme"
                value={settings.theme}
                onChange={(e) => onUpdateSettings({ theme: e.target.value as 'light' | 'dark' })}
                className="mt-1 w-full rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
              >
                <option value="light">Sıcak Kağıt (Açık)</option>
                <option value="dark">Koyu Espresso</option>
              </select>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-[#ece3d3] pt-3 dark:border-[#2d2620]">
            <div>
              <div className="text-xs font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                ÖABT Alan Modülü (P2 Branşları)
              </div>
              <p className="text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                MEB-AGS-P1 (Görsel İletişim Tasarımı) için kapalı tutulur.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={settings.oabtEnabled}
              onClick={() => onUpdateSettings({ oabtEnabled: !settings.oabtEnabled })}
              className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer items-center rounded-full transition-colors ${
                settings.oabtEnabled ? 'bg-[#b84a27] dark:bg-[#e07a52]' : 'bg-[#d7cab6] dark:bg-[#3e352d]'
              }`}
            >
              <span
                className={`inline-block h-4 w-4 transform rounded-full bg-[#fffdf8] shadow-xs transition-transform ${
                  settings.oabtEnabled ? 'translate-x-5' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
        </section>
      )}

      {/* 3. JSON Backup & Data */}
      {openPanel === 'backup' && (
        <section className="space-y-3 rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
              Yedekleme ve Veri Yönetimi
            </h3>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={handleExportJson}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-semibold text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210]"
            >
              <Download className="h-3.5 w-3.5" />
              JSON Yedek İndir
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-4 py-2 text-xs font-semibold text-[#231f1b] hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:bg-[#181411] dark:text-[#f4ede3] dark:hover:bg-[#29231e]"
            >
              <Upload className="h-3.5 w-3.5" />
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
              className="rounded-xl border border-[#d7cab6] px-4 py-2 text-xs font-semibold text-[#5a5147] hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:text-[#b5a99a] dark:hover:bg-[#29231e]"
            >
              Müfredatı Varsayılana Sıfırla
            </button>

            <button
              type="button"
              onClick={() => setConfirmAction('clear_data')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/30 px-4 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-500/10 dark:text-rose-400"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Çalışma Verilerini Temizle
            </button>
          </div>

          {backupMsg && (
            <p className="text-xs font-medium text-[#2d6a4f] dark:text-[#52b788]">{backupMsg}</p>
          )}
        </section>
      )}

      {/* 4. Curriculum Sources */}
      {openPanel === 'sources' && (
        <section className="rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-5 dark:border-[#302923] dark:bg-[#1f1a17]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
                Resmî Müfredat Kaynakları
              </h3>
              <span className="font-mono-tech text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
                Sürüm {curriculum.version} · {curriculum.lastUpdated}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpenPanel(null)}
              aria-label="Paneli kapat"
              className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 divide-y divide-[#efe7d8] dark:divide-[#2c251f]">
            {curriculum.sources.map((src) => (
              <div key={src.id} className="py-3 text-xs first:pt-1 last:pb-0">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-[#231f1b] dark:text-[#f4ede3]">
                    {src.title} ({src.organization} · {src.year})
                  </span>
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-semibold text-[#b84a27] hover:underline dark:text-[#e07a52]"
                  >
                    Resmî Belge <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
                <p className="mt-1 text-[#6c6358] dark:text-[#a69b8d]">{src.note}</p>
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
