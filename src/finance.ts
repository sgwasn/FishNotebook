import {
  compareDesc,
  eachDayOfInterval,
  eachMonthOfInterval,
  format,
  isSameMonth,
  isSameYear,
  parseISO,
  startOfYear,
  subDays,
} from 'date-fns'
import type {
  Category,
  CategoryTotal,
  DailyTrendPoint,
  EntryType,
  LedgerEntry,
  PeriodSummaryPoint,
  StatsPeriod,
} from './types'

const currencyFormatter = new Intl.NumberFormat('zh-CN', {
  style: 'currency',
  currency: 'CNY',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})

export function formatCurrency(value: number) {
  return currencyFormatter.format(value)
}

export function formatInputDate(date: Date) {
  return format(date, 'yyyy-MM-dd')
}

export function formatMonthTitle(date: Date) {
  return format(date, 'yyyy年M月')
}

export function sortEntries(entries: LedgerEntry[]) {
  return [...entries].sort((left, right) =>
    compareDesc(parseISO(left.date), parseISO(right.date)),
  )
}

export function buildMonthlyEntries(entries: LedgerEntry[], anchorDate: Date) {
  return sortEntries(entries).filter((entry) => isSameMonth(parseISO(entry.date), anchorDate))
}

export function buildYearlyEntries(entries: LedgerEntry[], anchorDate: Date) {
  return sortEntries(entries).filter((entry) => isSameYear(parseISO(entry.date), anchorDate))
}

export function getTotalByType(entries: LedgerEntry[], type: EntryType) {
  return entries
    .filter((entry) => entry.type === type)
    .reduce((sum, entry) => sum + entry.amount, 0)
}

export function getBalance(income: number, expense: number) {
  return income - expense
}

export function getCategoryMap(categories: Category[]) {
  return new Map(categories.map((category) => [category.id, category]))
}

export function buildCategoryTotals(
  entries: LedgerEntry[],
  categories: Category[],
  type: EntryType,
): CategoryTotal[] {
  const total = getTotalByType(entries, type)
  const categoryMap = getCategoryMap(categories)
  const bucket = new Map<string, number>()

  entries
    .filter((entry) => entry.type === type)
    .forEach((entry) => {
      bucket.set(entry.categoryId, (bucket.get(entry.categoryId) ?? 0) + entry.amount)
    })

  return [...bucket.entries()]
    .map(([categoryId, amount]) => {
      const category = categoryMap.get(categoryId)
      const share = total > 0 ? amount / total : 0

      return {
        id: categoryId,
        name: category?.name ?? '未分类',
        icon: category?.icon ?? '·',
        color: category?.color ?? '#ff8b63',
        total: amount,
        share,
        shareLabel: `${(share * 100).toFixed(1)}%`,
      }
    })
    .sort((left, right) => right.total - left.total)
}

export function getTopCategory(categories: CategoryTotal[]) {
  return categories[0] ?? null
}

export function buildDailyTrend(
  entries: LedgerEntry[],
  days: number,
  anchorDate: Date,
): DailyTrendPoint[] {
  const end = anchorDate
  const start = subDays(end, days - 1)
  const dates = eachDayOfInterval({ start, end })

  return dates.map((day) => {
    const dateKey = format(day, 'yyyy-MM-dd')
    const dayEntries = entries.filter((entry) => entry.date === dateKey)
    const income = dayEntries
      .filter((entry) => entry.type === 'income')
      .reduce((sum, entry) => sum + entry.amount, 0)
    const expense = dayEntries
      .filter((entry) => entry.type === 'expense')
      .reduce((sum, entry) => sum + entry.amount, 0)

    return {
      date: dateKey,
      label: format(day, 'M/d'),
      income,
      expense,
      balance: income - expense,
    }
  })
}

export function buildPeriodSeries(
  entries: LedgerEntry[],
  period: StatsPeriod,
  anchorDate: Date,
): PeriodSummaryPoint[] {
  if (period === 'monthly') {
    return buildDailyTrend(entries, 10, anchorDate).map((row) => ({
      key: row.date,
      label: row.label,
      income: row.income,
      expense: row.expense,
      balance: row.balance,
    }))
  }

  const months = eachMonthOfInterval({
    start: startOfYear(anchorDate),
    end: anchorDate,
  })

  return months.map((monthDate) => {
    const monthEntries = entries.filter((entry) => isSameMonth(parseISO(entry.date), monthDate))
    const income = getTotalByType(monthEntries, 'income')
    const expense = getTotalByType(monthEntries, 'expense')

    return {
      key: format(monthDate, 'yyyy-MM'),
      label: format(monthDate, 'M月'),
      income,
      expense,
      balance: income - expense,
    }
  })
}

export function getAverageDailyExpense(rows: Array<Pick<PeriodSummaryPoint, 'expense'>>) {
  const activeDays = rows.filter((row) => row.expense > 0)
  if (activeDays.length === 0) {
    return 0
  }

  return activeDays.reduce((sum, row) => sum + row.expense, 0) / activeDays.length
}

export function buildInsights({
  income,
  balance,
  topExpenseCategory,
  topIncomeCategory,
  averageDailyExpense,
  trendSeries,
}: {
  income: number
  balance: number
  topExpenseCategory: CategoryTotal | null
  topIncomeCategory: CategoryTotal | null
  averageDailyExpense: number
  trendSeries: PeriodSummaryPoint[]
}) {
  const savingsRate = income > 0 ? (balance / income) * 100 : 0
  const hottestExpenseDay = [...trendSeries].sort((left, right) => right.expense - left.expense)[0]

  return [
    balance >= 0
      ? `本月结余 ${formatCurrency(balance)}，当前储蓄率约为 ${Math.max(savingsRate, 0).toFixed(1)}%，整体仍在可控区间。`
      : `本月已经超支 ${formatCurrency(Math.abs(balance))}，建议先从高频小额消费入手收缩。`,
    topExpenseCategory
      ? `最大支出集中在“${topExpenseCategory.name}”，累计 ${formatCurrency(topExpenseCategory.total)}，占支出总额 ${topExpenseCategory.shareLabel}。`
      : '当前还没有支出记录，后续会自动识别你的高频花销分类。',
    topIncomeCategory
      ? `最强收入来源是“${topIncomeCategory.name}”，本月贡献 ${formatCurrency(topIncomeCategory.total)}，方便你观察现金流稳定性。`
      : '收入分类还没有形成主力来源，适合继续细分工资、副业和理财收入。',
    hottestExpenseDay
      ? `${hottestExpenseDay.label} 的支出最高，单日花费 ${formatCurrency(hottestExpenseDay.expense)}，日均支出约为 ${formatCurrency(averageDailyExpense)}。`
      : `最近暂无明显支出峰值，当前日均支出约为 ${formatCurrency(averageDailyExpense)}。`,
  ]
}

export function getPeriodLabel(period: StatsPeriod) {
  return period === 'monthly' ? '本月' : '本年'
}
