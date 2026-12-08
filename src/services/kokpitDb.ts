import Dexie, { type Table } from 'dexie';
import type {
  CoachChatMessageRecord,
  CoachDigestMeta,
  CoachMemoryItem,
  DailyBriefingCache,
  SolvedQuestionRecord,
  TopicNoteImage,
} from '../types';

export type CoachMetaEntry = CoachDigestMeta | DailyBriefingCache;

class KokpitDatabase extends Dexie {
  topicNoteImages!: Table<TopicNoteImage, string>;
  coachMemories!: Table<CoachMemoryItem, string>;
  coachMessages!: Table<CoachChatMessageRecord, string>;
  coachMeta!: Table<CoachMetaEntry, string>;
  solvedQuestions!: Table<SolvedQuestionRecord, string>;

  constructor() {
    super('KokpitNotesDB');
    this.version(1).stores({
      topicNoteImages: 'id, topicId, createdAt, updatedAt',
    });
    this.version(2).stores({
      topicNoteImages: 'id, topicId, createdAt, updatedAt',
      coachMemories: 'id, category, updatedAt, createdAt',
      coachMessages: 'id, createdAt',
      coachMeta: 'key',
    });
    this.version(3).stores({
      topicNoteImages: 'id, topicId, createdAt, updatedAt',
      coachMemories: 'id, category, updatedAt, createdAt',
      coachMessages: 'id, createdAt',
      coachMeta: 'key',
      solvedQuestions: 'id, source, subject, createdAt, updatedAt',
    });
  }
}

export const kokpitDb = new KokpitDatabase();
