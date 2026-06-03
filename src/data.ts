import { format } from 'date-fns'
import type { Category, EntryDraft, LedgerEntry, NewCategoryDraft } from './types'

const today = new Date()

export const DEFAULT_CATEGORIES: Category[] = [
  { id: 'cat-expense-food', type: 'expense', name: '餐饮', icon: '🍜', color: '#ff8b63' },
  { id: 'cat-expense-traffic', type: 'expense', name: '交通', icon: '🚕', color: '#ffbf66' },
  { id: 'cat-expense-shopping', type: 'expense', name: '购物', icon: '🛍', color: '#ff6f91' },
  { id: 'cat-expense-home', type: 'expense', name: '居家', icon: '🏠', color: '#7b8cff' },
  { id: 'cat-expense-fun', type: 'expense', name: '娱乐', icon: '🎮', color: '#8b7cf7' },
  { id: 'cat-income-salary', type: 'income', name: '工资', icon: '💼', color: '#2aa07f' },
  { id: 'cat-income-side', type: 'income', name: '副业', icon: '✨', color: '#26c6da' },
  { id: 'cat-income-invest', type: 'income', name: '理财', icon: '📈', color: '#3fbf75' },
  { id: 'cat-income-gift', type: 'income', name: '红包', icon: '🧧', color: '#4caf50' },
]

export const DEMO_ENTRIES: LedgerEntry[] = []

export function emptyEntryDraft(): EntryDraft {
  return {
    type: 'expense',
    amount: '',
    categoryId: '',
    note: '',
    date: format(today, 'yyyy-MM-dd'),
    receipt: null,
  }
}

export function emptyNewCategoryDraft(): NewCategoryDraft {
  return {
    type: 'expense',
    name: '',
    icon: '🫧',
    color: '#ff8b63',
  }
}
