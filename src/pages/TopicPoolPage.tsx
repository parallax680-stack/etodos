import React, { useMemo, useState } from 'react';
import {
  Search,
  Plus,
  Trash2,
  Edit3,
  Clock,
  ArrowRightLeft,
  SlidersHorizontal,
  Play,
  Check,
  Circle,
  CircleDot,
  Camera,
} from 'lucide-react';
import {
  AppSettings,
  CurriculumData,
  CurriculumSubject,
  CurriculumTopic,
  ExamPool,
  TopicProgress,
  TopicStatus,
  TopicTestRecord,
} from '../types';
import { formatDuration } from '../utils/dateUtils';
import { computeTopicTestStats, getPhaseProgressList } from '../utils/priorityEngine';
import { ConfirmModal } from '../components/ConfirmModal';

interface TopicPoolPageProps {
  curriculum: CurriculumData;
  progressMap: Record<string, TopicProgress>;
  testRecords: TopicTestRecord[];
  noteImageCounts?: Record<string, number>;
  settings: AppSettings;
  onSelectTopic: (topic: CurriculumTopic) => void;
  onCycleTopicStatus: (topicId: string) => void;
  onStartTimer: (topicId: string) => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onAddSubject: (pool: ExamPool, name: string, weightPercent?: number, description?: string) => void;
  onUpdateSubject: (subjectId: string, patch: Partial<CurriculumSubject>) => void;
  onDeleteSubject: (subjectId: string) => void;
  onAddTopic: (pool: ExamPool, subjectId: string, title: string, subtopics: string[]) => void;
  onUpdateTopic: (topicId: string, patch: Partial<CurriculumTopic>) => void;
  onMoveTopic: (topicId: string, targetPool: ExamPool, targetSubjectId: string) => void;
  onDeleteTopic: (topicId: string) => void;
}

export const TopicPoolPage: React.FC<TopicPoolPageProps> = ({
  curriculum,
  progressMap,
  testRecords,
  noteImageCounts = {},
  settings,
  onSelectTopic,
  onCycleTopicStatus,
  onStartTimer,
  onAddSubject,
  onUpdateSubject,
  onDeleteSubject,
  onAddTopic,
  onUpdateTopic,
  onMoveTopic,
  onDeleteTopic,
}) => {
  const [pool, setPool] = useState<ExamPool>('common');
  const [search, setSearch] = useState('');
  const [editMode, setEditMode] = useState(false);

  const [showAddSubj, setShowAddSubj] = useState(false);
  const [newSubjName, setNewSubjName] = useState('');
  const [newSubjWeight, setNewSubjWeight] = useState('');

  const [addingTopicForSubj, setAddingTopicForSubj] = useState<string | null>(null);
  const [newTopicTitle, setNewTopicTitle] = useState('');
  const [newSubtopicsText, setNewSubtopicsText] = useState('');

  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editTopicTitle, setEditTopicTitle] = useState('');
  const [movingTopicId, setMovingTopicId] = useState<string | null>(null);
  const [moveTargetSubjId, setMoveTargetSubjId] = useState<string>('');

  const [pendingDelete, setPendingDelete] = useState<
    | { kind: 'subject'; id: string; title: string }
    | { kind: 'topic'; id: string; title: string }
    | null
  >(null);

  const phases = useMemo(
    () => getPhaseProgressList(curriculum, progressMap, settings.oabtEnabled),
    [curriculum, progressMap, settings.oabtEnabled]
  );

  const poolSubjects = useMemo(
    () =>
      curriculum.subjects
        .filter((s) => s.pool === pool)
        .filter((s) => (pool === 'ags' ? settings.oabtEnabled || !s.isOabt : true))
        .sort((a, b) => a.order - b.order),
    [curriculum.subjects, pool, settings.oabtEnabled]
  );

  const subtitle =
    pool === 'common'
      ? '1. Öncelik — Sözel ve Sayısal ortak konuları birlikte bitirerek hem ALES hem MEB-AGS temelini aynı anda kur.'
      : pool === 'ales'
      ? '2. Öncelik — Ortak konular ilerledikten sonra 18 Nisan ALES için ileri matematik, geometri ve akademik okuma.'
      : '2-3. Öncelik — Eğitim Bilimleri (%25) öncelikli olmak üzere Tarih (%15), Coğrafya (%10) ve Mevzuat (%10).';

  const renderStatusButton = (topic: CurriculumTopic, status: TopicStatus) => {
    const done = status === 'completed_pending_review' || status === 'mastered';
    const working = status === 'in_progress';
    const nextHint = done
      ? `${topic.title}: Tamamlandı (sıfırlamak için tıkla)`
      : working
      ? `${topic.title}: Çalışılıyor (tamamlandı yapmak için tıkla)`
      : `${topic.title}: Sırada (çalışıyorum yapmak için tıkla)`;

    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onCycleTopicStatus(topic.id);
        }}
        aria-label={nextHint}
        title={done ? 'Tamamlandı' : working ? 'Çalışıyorum' : 'Sırada'}
        className="btn-tactile flex h-9 w-9 -m-1.5 shrink-0 items-center justify-center rounded-lg"
      >
        <span
          className={`flex h-5 w-5 items-center justify-center rounded-full transition-colors ${
            done
              ? 'bg-[var(--sage)] text-white dark:text-[#121110]'
              : working
              ? 'border-[1.5px] border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
              : 'border-[1.5px] border-[var(--line-strong)] text-transparent hover:border-[var(--sage)]'
          }`}
        >
          {done ? (
            <Check className="h-3 w-3 stroke-[2.75]" aria-hidden="true" />
          ) : working ? (
            <CircleDot className="h-3 w-3" aria-hidden="true" />
          ) : (
            <Circle className="h-2.5 w-2.5" aria-hidden="true" />
          )}
        </span>
      </button>
    );
  };

  return (
    <div className="animate-panel-enter min-w-0 space-y-5 sm:space-y-6">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-[var(--ink)] sm:text-[32px]">
            Yol Haritası
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-[var(--muted)] sm:text-[13px]">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditMode((v) => !v);
              setShowAddSubj(false);
            }}
            className={`btn-tactile inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${
              editMode
                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                : 'border-[var(--line-strong)] bg-[var(--card)] text-[var(--ink)] hover:bg-[var(--hover)]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            {editMode ? 'Düzenlemeyi Kapat' : 'Müfredatı Düzenle'}
          </button>

          {editMode && (
            <button
              type="button"
              onClick={() => setShowAddSubj((v) => !v)}
              className="btn-primary inline-flex min-h-[36px] items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              Yeni Ders
            </button>
          )}
        </div>
      </header>

      {/* Phase Navigation + Search Bar in One Compact Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap gap-1 rounded-lg border border-[var(--line)] bg-[var(--card)] p-1"
          role="tablist"
          aria-label="Müfredat havuzları"
        >
          {[
            {
              id: 'common' as ExamPool,
              label: `1. Ortak Temel (%${phases[0]?.percent ?? 0})`,
            },
            {
              id: 'ales' as ExamPool,
              label: '2. ALES Özel',
            },
            {
              id: 'ags' as ExamPool,
              label: '3. MEB-AGS Özel',
            },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={pool === tab.id}
              onClick={() => setPool(tab.id)}
              className={`btn-tactile min-h-[34px] rounded-md px-3 py-1 text-xs font-semibold whitespace-nowrap shrink-0 ${
                pool === tab.id
                  ? 'bg-[var(--cta-bg)] text-[var(--cta-ink)]'
                  : 'text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" aria-hidden="true" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Konu ara..."
            aria-label="Konu ara"
            className="min-h-[38px] w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] py-2 pr-3 pl-9 text-xs text-[var(--ink)] placeholder-[var(--muted)] outline-none transition-colors focus:border-[var(--accent)]"
          />
        </div>
      </div>

      {/* Add Subject Form (only in edit mode) */}
      {editMode && showAddSubj && (
        <div className="coach-card border-[var(--accent)]/40 p-4">
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            Yeni Ders Ekle
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              value={newSubjName}
              onChange={(e) => setNewSubjName(e.target.value)}
              placeholder="Ders adı..."
              className="min-w-[200px] flex-1 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
            />
            {pool === 'ags' && (
              <input
                type="number"
                step="0.5"
                value={newSubjWeight}
                onChange={(e) => setNewSubjWeight(e.target.value)}
                placeholder="P1 Ağırlık %"
                className="w-32 rounded-lg border border-[var(--line-strong)] bg-[var(--surface)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            )}
            <button
              type="button"
              onClick={() => {
                if (!newSubjName.trim()) return;
                onAddSubject(
                  pool,
                  newSubjName.trim(),
                  newSubjWeight ? Number(newSubjWeight) : undefined
                );
                setNewSubjName('');
                setNewSubjWeight('');
                setShowAddSubj(false);
              }}
              className="btn-primary px-4 py-2 text-xs font-semibold"
            >
              Kaydet
            </button>
          </div>
        </div>
      )}

      {/* SIDE-BY-SIDE 2-Column Subject Panels */}
      <div
        data-testid="curriculum-grid"
        className="grid min-w-0 items-start gap-4 sm:gap-5 lg:grid-cols-2"
      >
        {poolSubjects.map((subject) => {
          const allSubjectTopics = curriculum.topics
            .filter((t) => t.subjectId === subject.id)
            .sort((a, b) => a.order - b.order);

          const filteredTopics = allSubjectTopics.filter((t) => {
            if (!search.trim()) return true;
            const q = search.toLowerCase();
            return (
              t.title.toLowerCase().includes(q) ||
              t.subtopics.some((st) => st.title.toLowerCase().includes(q))
            );
          });

          const completedCount = allSubjectTopics.filter((t) => {
            const st = progressMap[t.id]?.status;
            return st === 'completed_pending_review' || st === 'mastered';
          }).length;
          const percent =
            allSubjectTopics.length > 0
              ? Math.round((completedCount / allSubjectTopics.length) * 100)
              : 0;

          return (
            <section
              key={subject.id}
              className="coach-card min-w-0 overflow-hidden p-4 sm:p-5"
            >
              {/* Subject Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-semibold tracking-tight text-[var(--ink)]">
                    {subject.isOabt && settings.oabtBranchName
                      ? `${subject.name} (${settings.oabtBranchName})`
                      : subject.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                    <span className="font-mono-tech tabular-nums font-semibold text-[var(--sage)]">
                      {completedCount}/{allSubjectTopics.length} konu (%{percent})
                    </span>
                    {typeof subject.weightPercent === 'number' && !subject.isOabt && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>P1 ağırlığı %{subject.weightPercent}</span>
                      </>
                    )}
                  </div>
                </div>

                {editMode && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {(pool === 'ags' || pool === 'common') && !subject.isOabt && (
                      <input
                        type="number"
                        step="0.5"
                        aria-label={`${subject.name} ağırlık yüzdesi`}
                        value={subject.weightPercent ?? 0}
                        onChange={(e) =>
                          onUpdateSubject(subject.id, {
                            weightPercent: Number(e.target.value) || 0,
                          })
                        }
                        className="font-mono-tech w-14 rounded-md border border-[var(--line-strong)] bg-[var(--surface)] px-2 py-1 text-xs text-[var(--ink)]"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setAddingTopicForSubj(addingTopicForSubj === subject.id ? null : subject.id)
                      }
                      className="btn-tactile inline-flex items-center gap-1 rounded-md border border-[var(--line-strong)] px-2.5 py-1 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Konu
                    </button>
                    {subject.isCustom && (
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDelete({
                            kind: 'subject',
                            id: subject.id,
                            title: subject.name,
                          })
                        }
                        aria-label={`${subject.name} dersini sil`}
                        className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Progress hairline */}
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg)]">
                <div
                  className="h-full w-full origin-left rounded-full bg-[var(--sage)] transition-transform duration-300"
                  style={{ transform: `scaleX(${percent / 100})` }}
                />
              </div>

              {/* Add Topic inline form */}
              {editMode && addingTopicForSubj === subject.id && (
                <div className="mt-3 space-y-2 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-3">
                  <input
                    type="text"
                    value={newTopicTitle}
                    onChange={(e) => setNewTopicTitle(e.target.value)}
                    placeholder="Yeni konu başlığı..."
                    className="w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={newSubtopicsText}
                    onChange={(e) => setNewSubtopicsText(e.target.value)}
                    placeholder="Alt başlıklar (virgülle ayır, isteğe bağlı)"
                    className="w-full rounded-lg border border-[var(--line-strong)] bg-[var(--card)] px-3 py-1.5 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!newTopicTitle.trim()) return;
                        onAddTopic(
                          pool,
                          subject.id,
                          newTopicTitle.trim(),
                          newSubtopicsText.split(',')
                        );
                        setNewTopicTitle('');
                        setNewSubtopicsText('');
                        setAddingTopicForSubj(null);
                      }}
                      className="btn-primary px-3 py-1.5 text-xs font-semibold"
                    >
                      Ekle
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingTopicForSubj(null)}
                      className="btn-tactile rounded-lg px-3 py-1.5 text-xs text-[var(--muted)] hover:text-[var(--ink)]"
                    >
                      Vazgeç
                    </button>
                  </div>
                </div>
              )}

              {/* Compact Topic List */}
              <div className="mt-3.5 divide-y divide-[var(--line)]">
                {filteredTopics.length === 0 ? (
                  <p className="py-5 text-center text-xs text-[var(--muted)]">
                    Aramaya uygun konu yok.
                  </p>
                ) : (
                  filteredTopics.map((topic) => {
                    const prog = progressMap[topic.id];
                    const status: TopicStatus = prog?.status ?? 'not_started';
                    const studySec = prog?.totalStudySeconds ?? 0;
                    const doneSubCount = prog?.completedSubtopics?.length ?? 0;
                    const imgCount = noteImageCounts[topic.id] ?? 0;
                    const testStats = computeTopicTestStats(topic.id, testRecords);

                    return (
                      <div key={topic.id} className="group py-2.5 first:pt-1 last:pb-0">
                        <div className="flex items-center justify-between gap-2.5">
                          <div className="flex min-w-0 flex-1 items-center gap-2.5">
                            {renderStatusButton(topic, status)}

                            {editingTopicId === topic.id ? (
                              <div className="flex flex-1 items-center gap-1.5">
                                <input
                                  type="text"
                                  value={editTopicTitle}
                                  onChange={(e) => setEditTopicTitle(e.target.value)}
                                  className="flex-1 rounded-lg border border-[var(--accent)] bg-[var(--card)] px-2.5 py-1 text-xs text-[var(--ink)] outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editTopicTitle.trim()) {
                                      onUpdateTopic(topic.id, { title: editTopicTitle.trim() });
                                    }
                                    setEditingTopicId(null);
                                  }}
                                  className="btn-primary px-2.5 py-1 text-xs font-semibold"
                                >
                                  Kaydet
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => onSelectTopic(topic)}
                                className="min-w-0 flex-1 text-left"
                              >
                                <div className="truncate text-[13.5px] font-semibold text-[var(--ink)] transition-colors group-hover:text-[var(--accent)]">
                                  {topic.title}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[var(--muted)]">
                                  <span>
                                    {status === 'mastered' || status === 'completed_pending_review'
                                      ? 'Tamamlandı'
                                      : status === 'in_progress'
                                      ? 'Çalışılıyor'
                                      : 'Sırada'}
                                  </span>
                                  {topic.subtopics.length > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono-tech tabular-nums">
                                        {doneSubCount}/{topic.subtopics.length} alt başlık
                                      </span>
                                    </>
                                  )}
                                  {studySec > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="font-mono-tech tabular-nums inline-flex items-center gap-0.5">
                                        <Clock className="h-3 w-3" aria-hidden="true" />
                                        {formatDuration(studySec)}
                                      </span>
                                    </>
                                  )}
                                  {testStats.latestAccuracy !== null && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span
                                        className={`font-mono-tech tabular-nums font-semibold ${
                                          testStats.masteryLevel === 'weak'
                                            ? 'text-[var(--danger)]'
                                            : testStats.masteryLevel === 'developing'
                                            ? 'text-[var(--amber)]'
                                            : 'text-[var(--sage)]'
                                        }`}
                                      >
                                        Test %{testStats.latestAccuracy}
                                      </span>
                                    </>
                                  )}
                                  {imgCount > 0 && (
                                    <>
                                      <span aria-hidden="true">·</span>
                                      <span className="inline-flex items-center gap-0.5 font-medium text-[var(--accent)]">
                                        <Camera className="h-3 w-3" aria-hidden="true" />
                                        {imgCount}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-0.5 shrink-0">
                            {!editMode ? (
                              <button
                                type="button"
                                onClick={() => onStartTimer(topic.id)}
                                aria-label={`${topic.title} için odaklan`}
                                title="Odak Oturumu Başlat"
                                className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
                              >
                                <Play className="h-3.5 w-3.5" aria-hidden="true" />
                              </button>
                            ) : (
                              <>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingTopicId(topic.id);
                                    setEditTopicTitle(topic.title);
                                  }}
                                  aria-label={`${topic.title} başlığını düzenle`}
                                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMovingTopicId(movingTopicId === topic.id ? null : topic.id);
                                    setMoveTargetSubjId(subject.id);
                                  }}
                                  aria-label={`${topic.title} konusunu taşı`}
                                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                                >
                                  <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingDelete({
                                      kind: 'topic',
                                      id: topic.id,
                                      title: topic.title,
                                    })
                                  }
                                  aria-label={`${topic.title} konusunu sil`}
                                  className="btn-tactile flex h-8 w-8 items-center justify-center rounded-md text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {editMode && movingTopicId === topic.id && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] p-2">
                            <select
                              value={moveTargetSubjId}
                              onChange={(e) => setMoveTargetSubjId(e.target.value)}
                              aria-label="Hedef ders"
                              className="min-w-0 max-w-full flex-1 rounded-md border border-[var(--line-strong)] bg-[var(--card)] px-2 py-1 text-xs text-[var(--ink)]"
                            >
                              {curriculum.subjects.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.name}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              onClick={() => {
                                const targetSubj = curriculum.subjects.find(
                                  (s) => s.id === moveTargetSubjId
                                );
                                if (targetSubj) {
                                  onMoveTopic(topic.id, targetSubj.pool, targetSubj.id);
                                }
                                setMovingTopicId(null);
                              }}
                              className="btn-primary px-3 py-1 text-xs font-semibold"
                            >
                              Taşı
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })
                )}
              </div>
            </section>
          );
        })}
      </div>

      <ConfirmModal
        open={Boolean(pendingDelete)}
        title={pendingDelete?.kind === 'subject' ? 'Ders silinsin mi?' : 'Konu silinsin mi?'}
        message={
          pendingDelete?.kind === 'subject'
            ? `"${pendingDelete.title}" dersi ve içindeki tüm konular müfredattan kaldırılacak.`
            : `"${pendingDelete?.title ?? ''}" konusu müfredattan kaldırılacak.`
        }
        confirmLabel="Sil"
        danger
        onCancel={() => setPendingDelete(null)}
        onConfirm={() => {
          if (pendingDelete?.kind === 'subject') onDeleteSubject(pendingDelete.id);
          else if (pendingDelete?.kind === 'topic') onDeleteTopic(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
    </div>
  );
};
