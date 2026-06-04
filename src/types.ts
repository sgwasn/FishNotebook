export type EntryType = 'expense' | 'income'

export type TabId = 'overview' | 'entries' | 'categories'

export type StatsPeriod = 'monthly' | 'yearly'

export interface Category {
  id: string
  type: EntryType
  name: string
  icon: string
  color: string
}

export interface EntryReceipt {
  id: string
  fileName: string
  mimeType: string
  storage: 'filesystem' | 'inline'
  path?: string
  uri?: string
  dataUrl?: string
}

export interface LedgerEntry {
  id: string
  type: EntryType
  amount: number
  categoryId: string
  note: string
  date: string
  receipt?: EntryReceipt | null
}

export interface EntryDraft {
  type: EntryType
  amount: string
  categoryId: string
  note: string
  date: string
  receipt: EntryReceipt | null
}

export interface NewCategoryDraft {
  type: EntryType
  name: string
  icon: string
  color: string
}

export interface CategoryTotal {
  id: string
  name: string
  icon: string
  color: string
  total: number
  share: number
  shareLabel: string
}

export interface DailyTrendPoint {
  date: string
  label: string
  income: number
  expense: number
  balance: number
}

export interface PeriodSummaryPoint {
  key: string
  label: string
  income: number
  expense: number
  balance: number
}
