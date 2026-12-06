import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Cloud,
  CloudOff,
  ExternalLink,
  Eye,
  EyeOff,
  HardDrive,
  KeyRound,
  Loader2,
  LogIn,
  LogOut,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Sun,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  getStorageUsageSummary,
  requestPersistentStorage,
} from '../db/database';
import type { SyncStateSnapshot } from '../firebase/syncService';
import type { ThemeMode, UserSettings, WrongPenaltyRule } from '../types/models';
import {
  DEFAULT_AI_MODEL,
  QUICK_AI_MODEL_PRESETS,
  clearUserGeminiApiKey,
  fetchAvailableAiModels,
  getAiThinkingPreference,
  getPreferredAiModel,
  getUserGeminiApiKey,
  setAiThinkingPreference,
  setPreferredAiModel,
  setUserGeminiApiKey,
  type AiModelsCheckResult,
  type AiThinkingPreference,
} from '../utils/aiSettingsClient';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsViewProps {
  user: User | null;
  settings: UserSettings;
  theme: ThemeMode;
  syncState: SyncStateSnapshot;
  isOnline: boolean;
  onSignIn: () => Promise<void>;
  onSignOut: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onUpdateSettings: (patch: Partial<Omit<UserSettings, 'id'>>) => Promise<void>;
  onChangeTheme: (theme: ThemeMode) => void;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  user,
  settings,
  theme,
  syncState,
  isOnline,
  onSignIn,
  onSignOut,
  onSyncNow,
  onUpdateSettings,
  onChangeTheme,
}) => {
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [storageStats, setStorageStats] = useState<{
    localPdfCount: number;
    localPdfBytes: number;
  }>({ localPdfCount: 0, localPdfBytes: 0 });
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // BYOK Gemini API & AI Model/Thinking Preferences (localStorage only)
  const [savedApiKey, setSavedApiKey] = useState<string>(() => getUserGeminiApiKey());
  const [apiKeyInput, setApiKeyInput] = useState<string>(() => getUserGeminiApiKey());
  const [showApiKey, setShowApiKey] = useState(false);
  const [apiKeyNotice, setApiKeyNotice] = useState<string | null>(null);
  const [selectedModel, setSelectedModel] = useState<string>(() => getPreferredAiModel());
  const [thinkingPref, setThinkingPref] = useState<AiThinkingPreference>(() =>
    getAiThinkingPreference()
  );
  const [checkingModels, setCheckingModels] = useState(false);
  const [modelCheckResult, setModelCheckResult] = useState<AiModelsCheckResult | null>(null);

  const handleSaveAndCheckApiKey = async () => {
    const trimmed = apiKeyInput.trim();
    if (!trimmed) {
      setApiKeyNotice(null);
      setModelCheckResult({
        ok: false,
        count: 0,
        models: [],
        defaultModel: DEFAULT_AI_MODEL,
        message: 'Lütfen önce kendi Gemini API anahtarını (AQ... veya AIza...) gir.',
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

  const handleModelChange = (model: string) => {
    setSelectedModel(model);
    setPreferredAiModel(model);
  };

  const handleThinkingChange = (pref: AiThinkingPreference) => {
    setThinkingPref(pref);
    setAiThinkingPreference(pref);
  };

  useEffect(() => {
    void requestPersistentStorage().then((r) => setPersisted(r.persisted));
    void getStorageUsageSummary().then((s) =>
      setStorageStats({
        localPdfCount: s.localPdfCount,
        localPdfBytes: s.localPdfBytes,
      })
    );
  }, []);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setAuthBusy(true);
    try {
      await onSignIn();
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Google ile giriş tamamlanamadı.'
      );
    } finally {
      setAuthBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h2 className="text-xl font-bold text-slate-900 dark:text-white">
          Ayarlar ve Senkronizasyon
        </h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Hesap senkronizasyonu, net hesaplama kuralı, görünüm ve cihaz içi depolama yönetimi.
        </p>
      </div>

      {/* Kişisel Gemini API Anahtarı & Yapay Zeka Ayarları */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              <Sparkles className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Gemini AI &amp; Kişisel API Anahtarı
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Her kullanıcı kendi API anahtarını girer. Anahtar yalnızca bu cihazın tarayıcısında (<code className="font-mono">localStorage</code>) saklanır; bulut senkronizasyonuna asla gönderilmez.
              </p>
            </div>
          </div>

          <span
            className={`inline-flex items-center rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${
              savedApiKey
                ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300'
                : 'bg-amber-50 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
            }`}
          >
            {savedApiKey ? 'Tarayıcıda Kayıtlı' : 'Anahtar Girilmedi'}
          </span>
        </div>

        <div className="space-y-3 border-t border-slate-100 pt-4 dark:border-slate-800">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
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
                className="min-h-[42px] w-full rounded-xl border border-slate-300 bg-slate-50 py-2 pr-10 pl-9 font-mono text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowApiKey((v) => !v)}
                aria-label={showApiKey ? 'Anahtarı gizle' : 'Anahtarı göster'}
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 dark:text-slate-400 dark:hover:bg-slate-700"
              >
                {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <a
              href="https://aistudio.google.com/apikey"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 text-xs font-semibold text-blue-700 hover:border-blue-600 hover:bg-blue-50 dark:border-slate-700 dark:bg-slate-800 dark:text-blue-300 dark:hover:bg-slate-700"
            >
              <span>API Anahtarı Al</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>

          {apiKeyNotice && (
            <div className="flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{apiKeyNotice}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleSaveAndCheckApiKey()}
              disabled={checkingModels}
              className="inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-xs font-semibold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {checkingModels ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>{checkingModels ? 'Doğrulanıyor...' : 'Kaydet ve Modelleri Kontrol Et'}</span>
            </button>

            {savedApiKey && (
              <button
                type="button"
                onClick={handleClearApiKey}
                className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 text-xs font-semibold text-red-700 hover:bg-red-100 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Anahtarı Sil</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                handleModelChange(DEFAULT_AI_MODEL);
                handleThinkingChange('auto');
              }}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-300 px-3.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Varsayılana Dön</span>
            </button>
          </div>

          {modelCheckResult && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                modelCheckResult.ok
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/35 dark:text-emerald-300'
                  : 'border-red-200 bg-red-50 text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300'
              }`}
            >
              {modelCheckResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span className="font-medium">
                {modelCheckResult.ok
                  ? `Bağlantı başarılı! Kendi API anahtarında ${modelCheckResult.count} adet aktif model bulundu.`
                  : modelCheckResult.message}
              </span>
            </div>
          )}

          {/* Düşünme Derinliği Seçici */}
          <div className="space-y-2 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                AI Düşünme Derinliği (Hız / Doğruluk Dengesi)
              </span>
              <span className="font-mono text-[10px] font-semibold text-blue-700 uppercase dark:text-blue-300">
                {thinkingPref === 'auto'
                  ? 'Akıllı (Soru Çözümünde HIGH)'
                  : `Sabit: ${thinkingPref.toUpperCase()}`}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {(
                [
                  { id: 'auto', title: 'Akıllı (Önerilen)', desc: 'Soruda HIGH, sohbette MED' },
                  { id: 'low', title: 'Hızlı (LOW)', desc: 'En hızlı yanıt' },
                  { id: 'medium', title: 'Dengeli (MEDIUM)', desc: 'Orta hız ve kontrol' },
                  { id: 'high', title: 'Derin (HIGH)', desc: 'Maksimum dikkat, eksiksiz okuma' },
                ] as const
              ).map((opt) => {
                const active = thinkingPref === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => handleThinkingChange(opt.id)}
                    className={`rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      active
                        ? 'border-blue-700 bg-blue-50 text-blue-950 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-100'
                        : 'border-slate-200 bg-white text-slate-700 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300'
                    }`}
                  >
                    <div className="text-[11px] font-semibold">{opt.title}</div>
                    <div className="mt-0.5 text-[10px] opacity-80">{opt.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Model Seçimi + Otomatik Yedek Bilgisi */}
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <label
                htmlFor="preferred-ai-model"
                className="text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Tercih Edilen Model <span className="font-normal text-slate-500">(yoğunlukta otomatik yedek devreye girer)</span>
              </label>
              <input
                id="preferred-ai-model"
                type="text"
                value={selectedModel}
                onChange={(e) => handleModelChange(e.target.value)}
                placeholder={DEFAULT_AI_MODEL}
                className="w-full rounded-xl border border-slate-300 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-900 focus:border-blue-600 focus:outline-none sm:w-56 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {QUICK_AI_MODEL_PRESETS.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleModelChange(preset)}
                  className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] transition-colors ${
                    selectedModel === preset
                      ? 'border-blue-700 bg-blue-50 font-semibold text-blue-800 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-200'
                      : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {preset}
                </button>
              ))}
            </div>

            {modelCheckResult?.ok && modelCheckResult.models.length > 0 && (
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-950/60">
                <p className="mb-2 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  Hesabındaki Erişilebilir Modeller (tıkla ve seç):
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {modelCheckResult.models.map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleModelChange(m)}
                      className={`rounded-lg border px-2 py-1 font-mono text-[11px] transition-colors ${
                        selectedModel === m
                          ? 'border-emerald-600 bg-emerald-50 font-semibold text-emerald-800 dark:border-emerald-500 dark:bg-emerald-950/50 dark:text-emerald-300'
                          : 'border-slate-200 bg-white text-slate-600 hover:border-blue-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Google Auth & Cloud Firestore Sync */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">
              {isOnline ? <Cloud className="h-5 w-5" /> : <CloudOff className="h-5 w-5" />}
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Google Hesabı ve Cihazlar Arası Senkronizasyon
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Yalnızca notlar, işaretlemeler, testler, yanlış koordinatları ve çalışma süreleri senkronlanır. PDF dosyaları asla buluta yüklenmez.
              </p>
            </div>
          </div>
        </div>

        {user ? (
          <div className="space-y-4 border-t border-slate-100 pt-4 dark:border-slate-800">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  {user.displayName || 'Google Kullanıcısı'}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {user.email} · Bekleyen değişiklik: <span className="font-mono tabular-nums">{syncState.pendingCount}</span>
                  {syncState.lastSyncedAt
                    ? ` · Son senkron: ${new Date(syncState.lastSyncedAt).toLocaleTimeString('tr-TR', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}`
                    : ''}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={!isOnline || syncState.status === 'syncing'}
                  onClick={() => void onSyncNow()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-4 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  <RefreshCw className={`h-4 w-4 ${syncState.status === 'syncing' ? 'animate-spin' : ''}`} />
                  <span>{syncState.status === 'syncing' ? 'Senkronlanıyor...' : 'Şimdi Senkronla'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void onSignOut()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 px-4 text-sm font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                >
                  <LogOut className="h-4 w-4" />
                  <span>Çıkış Yap</span>
                </button>
              </div>
            </div>

            {syncState.errorMessage && (
              <p role="alert" className="text-xs text-red-600 dark:text-red-400">
                Senkronizasyon uyarısı: {syncState.errorMessage}
              </p>
            )}
          </div>
        ) : (
          <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Şu anda yalnızca cihaz içi (yerel) moddasınız. Telefon ve bilgisayar arasında verilerinizi eşitlemek için Google ile giriş yapın.
            </p>
            <button
              type="button"
              disabled={authBusy}
              onClick={() => void handleGoogleSignIn()}
              className="mt-3 inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-blue-700 px-5 text-sm font-medium text-white hover:bg-blue-800 disabled:opacity-50 transition-colors"
            >
              <LogIn className="h-4 w-4" />
              <span>{authBusy ? 'Giriş yapılıyor...' : 'Google ile Giriş Yap'}</span>
            </button>
            {authError && (
              <p role="alert" className="mt-2 text-xs text-red-600 dark:text-red-400">
                {authError}
              </p>
            )}
          </div>
        )}
      </section>

      {/* Net Hesaplama Kuralı */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <div>
          <h3 className="text-base font-semibold text-slate-900 dark:text-white">
            Net Hesaplama Kuralı
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Yeni tamamlanan testlerde yanlışların doğruyu götürme oranını belirler.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {(
            [
              { value: 4, label: '4 Yanlış = 1 Doğru', sub: 'TYT / AYT varsayılan' },
              { value: 3, label: '3 Yanlış = 1 Doğru', sub: 'LGS / özel sınavlar' },
              { value: 0, label: 'Kapalı', sub: 'Yanlış doğruyu götürmez' },
            ] as Array<{ value: WrongPenaltyRule; label: string; sub: string }>
          ).map((opt) => {
            const selected = settings.wrongPerRight === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                aria-pressed={selected}
                onClick={() => void onUpdateSettings({ wrongPerRight: opt.value })}
                className={`flex min-h-[60px] flex-col items-start justify-center rounded-xl border p-3.5 text-left transition-colors ${
                  selected
                    ? 'border-blue-700 bg-blue-50 text-blue-900 dark:border-blue-500 dark:bg-blue-950/60 dark:text-blue-100'
                    : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200'
                }`}
              >
                <span className="text-sm font-semibold">{opt.label}</span>
                <span className="mt-0.5 text-[11px] opacity-80">{opt.sub}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Görünüm ve Günlük Hedef */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Tema
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Uzun okuma oturumları için açık veya koyu görünüm seçin.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => onChangeTheme('light')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap ${
                theme === 'light'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sun className="h-4 w-4" />
              <span>Açık</span>
            </button>
            <button
              type="button"
              onClick={() => onChangeTheme('dark')}
              className={`inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap ${
                theme === 'dark'
                  ? 'bg-slate-700 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Moon className="h-4 w-4" />
              <span>Koyu</span>
            </button>
          </div>
        </div>

        <div className="flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <div>
            <label htmlFor="daily-goal-input" className="text-sm font-semibold text-slate-900 dark:text-white">
              Günlük Çalışma Hedefi (dakika)
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Çalışma Takibi ekranındaki ilerleme çubuğunu belirler.
            </p>
          </div>
          <input
            id="daily-goal-input"
            type="number"
            min={15}
            max={720}
            step={15}
            value={settings.dailyGoalMinutes}
            onChange={(e) => {
              const v = Math.max(15, Math.min(720, parseInt(e.target.value, 10) || 120));
              void onUpdateSettings({ dailyGoalMinutes: v });
            }}
            className="min-h-[44px] w-28 rounded-xl border border-slate-300 bg-white px-3 text-center font-mono text-sm font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-800 dark:text-white"
          />
        </div>
      </section>

      {/* Depolama ve PWA Kurulum */}
      <section className="rounded-2xl border border-slate-200 bg-white p-5 space-y-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
            <HardDrive className="h-5 w-5" />
          </div>
          <div className="flex-1">
            <h3 className="text-base font-semibold text-slate-900 dark:text-white">
              Cihaz Depolama ve PWA Kurulumu
            </h3>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Bu cihazda {storageStats.localPdfCount} PDF dosyası kayıtlı (
              {(storageStats.localPdfBytes / (1024 * 1024)).toFixed(2)} MB)
            </p>
            <div className="mt-2 flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300">
              <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span>
                Kalıcı depolama izni:{' '}
                {persisted === null
                  ? 'Kontrol ediliyor...'
                  : persisted
                  ? 'Aktif (tarayıcı verileri otomatik silmez)'
                  : 'Tarayıcı varsayılan depolama modunda'}
              </span>
            </div>
          </div>
        </div>

        <div className="border-t border-slate-100 pt-4 dark:border-slate-800">
          <PWAInstallButton />
        </div>
      </section>
    </div>
  );
};
