import { defaultModel, updateRecall } from './ebisu'
import { state } from "theadoc"
import type { EbisuModel, LanguageProgress, LearningItem, RoundOutcome, SentenceLearningItem, TaskCandidate } from "./types"

const HOURS_PER_MILLISECOND = 1 / (1000 * 60 * 60)
const MIN_ELAPSED_HOURS = 1 / 3600

type LearningRecord = {
  correctCount: number
  ebisuModel: EbisuModel
  incorrectCount: number
  key: string
  languageCode: string
  lastReviewedAt: number
  seenCount: number
}

export type LearningSnapshot = {
  itemsByObjectName: Map<string, LearningItem>
  progress: LanguageProgress | null
  sentenceItemsByKey: Map<string, SentenceLearningItem>
}

function createLearningRecord(key: string, languageCode: string, outcome: RoundOutcome, reviewedAt: number): LearningRecord {
  return {
    correctCount: outcome === 'correct' ? 1 : 0,
    ebisuModel: defaultModel(24),
    incorrectCount: outcome === 'wrong' ? 1 : 0,
    key,
    languageCode,
    lastReviewedAt: reviewedAt,
    seenCount: 1
  }
}

function updateLearningRecord<T extends LearningRecord>(item: T, outcome: RoundOutcome, reviewedAt: number): T {
  const elapsedHours = Math.max((reviewedAt - item.lastReviewedAt) * HOURS_PER_MILLISECOND, MIN_ELAPSED_HOURS)
  const success = outcome === 'correct' ? 1 : 0

  return {
    ...item,
    correctCount: item.correctCount + success,
    ebisuModel: updateRecall(item.ebisuModel, success, 1, elapsedHours),
    incorrectCount: item.incorrectCount + (success === 0 ? 1 : 0),
    lastReviewedAt: reviewedAt,
    seenCount: item.seenCount + 1
  }
}


type StoredLearning = {
  objects: LearningItem[]
  sentences: SentenceLearningItem[]
  progress: LanguageProgress
}

export function loadLearningSnapshot(languageCode: string): LearningSnapshot {
  const saved: StoredLearning | undefined = state.get(`learning/${languageCode}`)
  return {
    itemsByObjectName: new Map(saved?.objects.map(item => [item.objectName, item])),
    sentenceItemsByKey: new Map(saved?.sentences.map(item => [item.key, item])),
    progress: saved?.progress ?? null
  }
}

export function recordCompletedRound(languageCode: string, task: TaskCandidate, difficulty: number, outcome: RoundOutcome): void {
  const { itemsByObjectName, sentenceItemsByKey } = loadLearningSnapshot(languageCode)
  const now = Date.now()
  for (const objectName of [task.sourceName, task.targetName]) {
    const existing = itemsByObjectName.get(objectName)
    itemsByObjectName.set(objectName, existing ? updateLearningRecord(existing, outcome, now) : {
      ...createLearningRecord(`${languageCode}:${objectName}`, languageCode, outcome, now),
      objectName
    })
  }
  const key = `${languageCode}:${task.key}:${task.textIndex}`
  const existing = sentenceItemsByKey.get(key)
  sentenceItemsByKey.set(key, existing ? updateLearningRecord(existing, outcome, now) : {
    ...createLearningRecord(key, languageCode, outcome, now),
    taskKey: task.key,
    textIndex: task.textIndex
  })
  state.set(`learning/${languageCode}`, {
    objects: [...itemsByObjectName.values()],
    sentences: [...sentenceItemsByKey.values()],
    progress: { languageCode, lastBoardDifficulty: difficulty, lastOutcome: outcome }
  } satisfies StoredLearning)
}
