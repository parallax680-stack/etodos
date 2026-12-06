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
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition ${
          done
            ? 'bg-[#2d6a4f] text-[#fffdf8] dark:bg-[#52b788] dark:text-[#151210]'
            : working
            ? 'border-2 border-[#b84a27] bg-[#b84a27]/12 text-[#b84a27] dark:border-[#e07a52] dark:bg-[#e07a52]/15 dark:text-[#e07a52]'
            : 'border-2 border-[#cfc2ac] text-transparent hover:border-[#2d6a4f] dark:border-[#4b4036] dark:hover:border-[#52b788]'
        }`}
      >
        {done ? (
          <Check className="h-3.5 w-3.5 stroke-[2.6]" />
        ) : working ? (
          <CircleDot className="h-3.5 w-3.5" />
        ) : (
          <Circle className="h-3 w-3" />
        )}
      </button>
    );
  };

  return (
    <div className="min-w-0 space-y-5 sm:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[30px] leading-tight font-bold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
            Müfredat ve Öncelik Rotası
          </h2>
          <p className="mt-1 max-w-2xl text-xs text-[#6c6358] dark:text-[#a69b8d]">{subtitle}</p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setEditMode((v) => !v);
              setShowAddSubj(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
              editMode
                ? 'border-[#b84a27] bg-[#b84a27]/10 text-[#b84a27] dark:border-[#e07a52] dark:bg-[#e07a52]/15 dark:text-[#e07a52]'
                : 'border-[#e4dac8] bg-[#fffdf8] text-[#5a5147] hover:bg-[#ebe2d2] dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#b5a99a] dark:hover:bg-[#29231e]'
            }`}
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {editMode ? 'Düzenlemeyi Kapat' : 'Müfredatı Düzenle'}
          </button>

          {editMode && (
            <button
              type="button"
              onClick={() => setShowAddSubj((v) => !v)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-[#b84a27] px-3.5 py-2 text-xs font-semibold text-[#fffdf8] hover:bg-[#9d3c1e] dark:bg-[#e07a52] dark:text-[#151210] whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Yeni Ders
            </button>
          )}
        </div>
      </div>

      {/* Phase Navigation + Search Bar in One Compact Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap gap-1 rounded-xl border border-[#e4dac8] bg-[#fffdf8] p-1 dark:border-[#302923] dark:bg-[#1f1a17]"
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
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition whitespace-nowrap shrink-0 ${
                pool === tab.id
                  ? 'bg-[#b84a27] text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]'
                  : 'text-[#5a5147] hover:bg-[#ebe2d2] dark:text-[#b5a99a] dark:hover:bg-[#29231e]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="relative min-w-[220px] flex-1 sm:max-w-xs">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#8b7f72]" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Konu ara..."
            aria-label="Konu ara"
            className="w-full rounded-xl border border-[#e4dac8] bg-[#fffdf8] py-2 pr-3 pl-9 text-xs text-[#231f1b] placeholder-[#8b7f72] focus:border-[#b84a27] focus:outline-none dark:border-[#302923] dark:bg-[#1f1a17] dark:text-[#f4ede3] dark:focus:border-[#e07a52]"
          />
        </div>
      </div>

      {/* Add Subject Form (only in edit mode) */}
      {editMode && showAddSubj && (
        <div className="rounded-2xl border border-[#b84a27]/40 bg-[#fffdf8] p-4 dark:border-[#e07a52]/40 dark:bg-[#1f1a17]">
          <h3 className="text-sm font-bold text-[#231f1b] dark:text-[#f4ede3]">
            Yeni Ders Ekle
          </h3>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              type="text"
              value={newSubjName}
              onChange={(e) => setNewSubjName(e.target.value)}
              placeholder="Ders adı..."
              className="min-w-[200px] flex-1 rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
            />
            {pool === 'ags' && (
              <input
                type="number"
                step="0.5"
                value={newSubjWeight}
                onChange={(e) => setNewSubjWeight(e.target.value)}
                placeholder="P1 Ağırlık %"
                className="w-32 rounded-xl border border-[#d7cab6] bg-[#f8f3e9] px-3 py-2 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
              className="rounded-xl bg-[#b84a27] px-4 py-2 text-xs font-semibold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]"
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
              className="min-w-0 overflow-hidden rounded-2xl border border-[#e4dac8] bg-[#fffdf8] p-4 sm:p-5 dark:border-[#302923] dark:bg-[#1f1a17]"
            >
              {/* Subject Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-bold tracking-tight text-[#231f1b] dark:text-[#f4ede3]">
                    {subject.isOabt && settings.oabtBranchName
                      ? `${subject.name} (${settings.oabtBranchName})`
                      : subject.name}
                  </h3>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#6c6358] dark:text-[#a69b8d]">
                    <span className="font-mono-tech tabular-nums font-semibold text-[#2d6a4f] dark:text-[#52b788]">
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
                        className="font-mono-tech w-14 rounded-lg border border-[#d7cab6] bg-[#f8f3e9] px-2 py-1 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                      />
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        setAddingTopicForSubj(addingTopicForSubj === subject.id ? null : subject.id)
                      }
                      className="inline-flex items-center gap-1 rounded-lg border border-[#d7cab6] px-2.5 py-1 text-xs font-medium text-[#231f1b] hover:bg-[#ebe2d2] dark:border-[#3e352d] dark:text-[#f4ede3] dark:hover:bg-[#29231e]"
                    >
                      <Plus className="h-3.5 w-3.5" /> Konu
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
                        className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {/* Progress hairline */}
              <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[#ebe2d2] dark:bg-[#2d2620]">
                <div
                  className="h-full w-full origin-left rounded-full bg-[#2d6a4f] transition-transform duration-300 dark:bg-[#52b788]"
                  style={{ transform: `scaleX(${percent / 100})` }}
                />
              </div>

              {/* Add Topic inline form */}
              {editMode && addingTopicForSubj === subject.id && (
                <div className="mt-3 space-y-2 rounded-xl border border-[#d7cab6] bg-[#f8f3e9] p-3 dark:border-[#3e352d] dark:bg-[#181411]">
                  <input
                    type="text"
                    value={newTopicTitle}
                    onChange={(e) => setNewTopicTitle(e.target.value)}
                    placeholder="Yeni konu başlığı..."
                    className="w-full rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
                  />
                  <input
                    type="text"
                    value={newSubtopicsText}
                    onChange={(e) => setNewSubtopicsText(e.target.value)}
                    placeholder="Alt başlıklar (virgülle ayır, isteğe bağlı)"
                    className="w-full rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-3 py-1.5 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                      className="rounded-lg bg-[#b84a27] px-3 py-1.5 text-xs font-semibold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]"
                    >
                      Ekle
                    </button>
                    <button
                      type="button"
                      onClick={() => setAddingTopicForSubj(null)}
                      className="rounded-lg px-3 py-1.5 text-xs text-[#6c6358] dark:text-[#a69b8d]"
                    >
                      Vazgeç
                    </button>
                  </div>
                </div>
              )}

              {/* Compact Topic List */}
              <div className="mt-3.5 divide-y divide-[#efe7d8] dark:divide-[#2c251f]">
                {filteredTopics.length === 0 ? (
                  <p className="py-5 text-center text-xs text-[#6c6358] dark:text-[#a69b8d]">
                    Aramaya uygun konu yok.
                  </p>
                ) : (
                  filteredTopics.map((topic) => {
                    const prog = progressMap[topic.id];
                    const status: TopicStatus = prog?.status ?? 'not_started';
                    const studySec = prog?.totalStudySeconds ?? 0;
                    const doneSubCount = prog?.completedSubtopics?.length ?? 0;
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
                                  className="flex-1 rounded-lg border border-[#b84a27] bg-[#fffdf8] px-2.5 py-1 text-xs text-[#231f1b] dark:border-[#e07a52] dark:bg-[#151210] dark:text-[#f4ede3]"
                                />
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (editTopicTitle.trim()) {
                                      onUpdateTopic(topic.id, { title: editTopicTitle.trim() });
                                    }
                                    setEditingTopicId(null);
                                  }}
                                  className="rounded-lg bg-[#b84a27] px-2.5 py-1 text-xs font-semibold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]"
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
                                <div className="truncate text-[13px] font-semibold text-[#231f1b] transition-colors group-hover:text-[#b84a27] dark:text-[#f4ede3] dark:group-hover:text-[#e07a52]">
                                  {topic.title}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6c6358] dark:text-[#a69b8d]">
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
                                        <Clock className="h-3 w-3" />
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
                                            ? 'text-rose-700 dark:text-rose-400'
                                            : testStats.masteryLevel === 'developing'
                                            ? 'text-amber-700 dark:text-amber-400'
                                            : 'text-[#2d6a4f] dark:text-[#52b788]'
                                        }`}
                                      >
                                        Test %{testStats.latestAccuracy}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </button>
                            )}
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {!editMode ? (
                              <button
                                type="button"
                                onClick={() => onStartTimer(topic.id)}
                                aria-label={`${topic.title} için odaklan`}
                                title="Kronometre Başlat"
                                className="rounded-lg p-1.5 text-[#6c6358] opacity-80 transition hover:bg-[#b84a27]/12 hover:text-[#b84a27] group-hover:opacity-100 dark:text-[#a69b8d] dark:hover:bg-[#e07a52]/15 dark:hover:text-[#e07a52]"
                              >
                                <Play className="h-3.5 w-3.5" />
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
                                  className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMovingTopicId(movingTopicId === topic.id ? null : topic.id);
                                    setMoveTargetSubjId(subject.id);
                                  }}
                                  aria-label={`${topic.title} konusunu taşı`}
                                  className="rounded-lg p-1.5 text-[#6c6358] hover:bg-[#ebe2d2] dark:text-[#a69b8d] dark:hover:bg-[#29231e]"
                                >
                                  <ArrowRightLeft className="h-3.5 w-3.5" />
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
                                  className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-500/10 dark:text-rose-400"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </>
                            )}
                          </div>
                        </div>

                        {editMode && movingTopicId === topic.id && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg bg-[#f8f3e9] p-2 dark:bg-[#181411]">
                            <select
                              value={moveTargetSubjId}
                              onChange={(e) => setMoveTargetSubjId(e.target.value)}
                              aria-label="Hedef ders"
                              className="min-w-0 max-w-full flex-1 rounded-lg border border-[#d7cab6] bg-[#fffdf8] px-2 py-1 text-xs text-[#231f1b] dark:border-[#3e352d] dark:bg-[#151210] dark:text-[#f4ede3]"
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
                              className="rounded-lg bg-[#b84a27] px-3 py-1 text-xs font-semibold text-[#fffdf8] dark:bg-[#e07a52] dark:text-[#151210]"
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
