import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type CSSProperties,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  ArrowDownCircle,
  ArrowUpCircle,
  CloudDownload,
  DatabaseBackup,
  ChartNoAxesCombined,
  Download,
  FolderUp,
  ImagePlus,
  PencilLine,
  Plus,
  ReceiptText,
  Tags,
  Trash2,
  WalletCards,
  X,
} from 'lucide-react'
import { format, parseISO } from 'date-fns'
import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import {
  DEFAULT_CATEGORIES,
  emptyEntryDraft,
  emptyNewCategoryDraft,
} from './data'
import { parseBackupFile, saveLedgerBackup } from './backup'
import { exportLedgerWorkbook } from './exportWorkbook'
import {
  buildCategoryTotals,
  buildInsights,
  buildMonthlyEntries,
  buildPeriodSeries,
  buildYearlyEntries,
  formatCurrency,
  formatMonthTitle,
  getAverageDailyExpense,
  getBalance,
  getCategoryMap,
  getPeriodLabel,
  getTopCategory,
  getTotalByType,
  sortEntries,
} from './finance'
import {
  deleteReceiptAsset,
  getReceiptPreviewUrl,
  saveReceiptFromFile,
} from './receiptStorage'
import type {
  Category,
  EntryDraft,
  EntryType,
  LedgerEntry,
  NewCategoryDraft,
  StatsPeriod,
  TabId,
} from './types'

const STORAGE_KEYS = {
  entries: 'shark-ledger.entries',
  categories: 'shark-ledger.categories',
}

const tabItems: Array<{ id: TabId; label: string; icon: typeof ChartNoAxesCombined }> = [
  { id: 'overview', label: '总览', icon: ChartNoAxesCombined },
  { id: 'entries', label: '流水', icon: ReceiptText },
  { id: 'categories', label: '分类', icon: Tags },
]

function loadEntries(): LedgerEntry[] {
  const raw = localStorage.getItem(STORAGE_KEYS.entries)
  if (!raw) {
    return []
  }

  try {
    const parsed = JSON.parse(raw) as LedgerEntry[]
    return Array.isArray(parsed) && parsed.length > 0 ? parsed.map(normalizeLoadedEntry) : []
  } catch {
    return []
  }
}

function loadCategories(): Category[] {
  const raw = localStorage.getItem(STORAGE_KEYS.categories)
  if (!raw) {
    return DEFAULT_CATEGORIES
  }

  try {
    const parsed = JSON.parse(raw) as Category[]
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_CATEGORIES
  } catch {
    return DEFAULT_CATEGORIES
  }
}

function getFallbackCategoryId(categories: Category[], type: EntryType): string {
  return categories.find((category) => category.type === type)?.id ?? ''
}

function buildEntryDraft(type: EntryType, categoryId: string): EntryDraft {
  return {
    ...emptyEntryDraft(),
    type,
    categoryId,
  }
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `ledger-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

function normalizeLoadedEntry(entry: LedgerEntry): LedgerEntry {
  return {
    ...entry,
    note: typeof entry.note === 'string' ? entry.note : '',
    receipt: entry.receipt ?? null,
  }
}

function App() {
  const [entries, setEntries] = useState<LedgerEntry[]>(loadEntries)
  const [categories, setCategories] = useState<Category[]>(loadCategories)
  const [activeTab, setActiveTab] = useState<TabId>('overview')
  const [entryDraft, setEntryDraft] = useState<EntryDraft>(() =>
    buildEntryDraft('expense', getFallbackCategoryId(DEFAULT_CATEGORIES, 'expense')),
  )
  const [editingEntryId, setEditingEntryId] = useState<string | null>(null)
  const [categoryDraft, setCategoryDraft] = useState<NewCategoryDraft>(emptyNewCategoryDraft)
  const [listFilter, setListFilter] = useState<'all' | EntryType>('all')
  const [statsPeriod, setStatsPeriod] = useState<StatsPeriod>('monthly')
  const [exportMessage, setExportMessage] = useState<string>('')
  const [isExporting, setIsExporting] = useState(false)
  const [isBackingUp, setIsBackingUp] = useState(false)
  const [isImportingBackup, setIsImportingBackup] = useState(false)
  const [isSavingReceipt, setIsSavingReceipt] = useState(false)

  const expenseChartCaptureRef = useRef<HTMLDivElement>(null)
  const trendChartCaptureRef = useRef<HTMLDivElement>(null)
  const backupInputRef = useRef<HTMLInputElement>(null)
  const receiptInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.entries, JSON.stringify(entries))
  }, [entries])

  useEffect(() => {
    localStorage.setItem(STORAGE_KEYS.categories, JSON.stringify(categories))
  }, [categories])

  useEffect(() => {
    const categoryStillExists = categories.some(
      (category) => category.id === entryDraft.categoryId && category.type === entryDraft.type,
    )
    if (!categoryStillExists) {
      setEntryDraft((current) => ({
        ...current,
        categoryId: getFallbackCategoryId(categories, current.type),
      }))
    }
  }, [categories, entryDraft.categoryId, entryDraft.type])

  const sortedEntries = sortEntries(entries)
  const today = new Date()
  const currentMonthEntries = buildMonthlyEntries(entries, today)
  const currentYearEntries = buildYearlyEntries(entries, today)
  const latestEntryDate = sortedEntries.length > 0 ? parseISO(sortedEntries[0].date) : today
  const reportAnchor = currentMonthEntries.length > 0 ? today : latestEntryDate
  const reportMonthEntries =
    currentMonthEntries.length > 0 ? currentMonthEntries : buildMonthlyEntries(entries, latestEntryDate)
  const reportMonthTitle = formatMonthTitle(reportAnchor)
  const categoryMap = getCategoryMap(categories)

  const monthlyEntries =
    currentMonthEntries.length > 0 ? currentMonthEntries : buildMonthlyEntries(entries, latestEntryDate)
  const yearlyEntries =
    currentYearEntries.length > 0 ? currentYearEntries : buildYearlyEntries(entries, latestEntryDate)
  const statsEntries = statsPeriod === 'monthly' ? monthlyEntries : yearlyEntries
  const statsAnchor = statsPeriod === 'monthly' ? reportAnchor : latestEntryDate
  const statsLabel = getPeriodLabel(statsPeriod)

  const monthIncome = getTotalByType(monthlyEntries, 'income')
  const monthExpense = getTotalByType(monthlyEntries, 'expense')
  const monthBalance = getBalance(monthIncome, monthExpense)
  const statsIncome = getTotalByType(statsEntries, 'income')
  const statsExpense = getTotalByType(statsEntries, 'expense')
  const statsBalance = getBalance(statsIncome, statsExpense)
  const expenseBreakdown = buildCategoryTotals(statsEntries, categories, 'expense')
  const incomeBreakdown = buildCategoryTotals(statsEntries, categories, 'income')
  const trendSeries = buildPeriodSeries(statsEntries, statsPeriod, statsAnchor)
  const topExpenseCategory = getTopCategory(expenseBreakdown)
  const topIncomeCategory = getTopCategory(incomeBreakdown)
  const averageDailyExpense = getAverageDailyExpense(trendSeries)
  const insights = buildInsights({
    income: statsIncome,
    balance: statsBalance,
    topExpenseCategory,
    topIncomeCategory,
    averageDailyExpense,
    trendSeries,
  })

  const visibleEntries =
    listFilter === 'all'
      ? sortedEntries
      : sortedEntries.filter((entry) => entry.type === listFilter)

  const expenseCategories = categories.filter((category) => category.type === 'expense')
  const incomeCategories = categories.filter((category) => category.type === 'income')
  const selectableCategories =
    entryDraft.type === 'expense' ? expenseCategories : incomeCategories
  const draftReceiptPreviewUrl = getReceiptPreviewUrl(entryDraft.receipt)

  const handleEntryTypeChange = (type: EntryType) => {
    setEntryDraft((current) => ({
      ...current,
      type,
      categoryId: getFallbackCategoryId(categories, type),
    }))
  }

  const handleOpenReceiptPicker = () => {
    receiptInputRef.current?.click()
  }

  const handleReceiptSelected = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    setIsSavingReceipt(true)

    try {
      const nextReceipt = await saveReceiptFromFile(file)
      const previousReceipt = entryDraft.receipt

      setEntryDraft((current) => ({
        ...current,
        receipt: nextReceipt,
      }))

      if (previousReceipt && previousReceipt.id !== nextReceipt.id) {
        await deleteReceiptAsset(previousReceipt)
      }

      setExportMessage('支付截图已附加到当前流水。')
    } catch (error) {
      console.error(error)
      setExportMessage(
        error instanceof Error ? error.message : '上传支付截图失败，请稍后再试。',
      )
    } finally {
      event.target.value = ''
      setIsSavingReceipt(false)
    }
  }

  const handleRemoveDraftReceipt = async () => {
    if (!entryDraft.receipt) {
      return
    }

    const previousReceipt = entryDraft.receipt
    setEntryDraft((current) => ({
      ...current,
      receipt: null,
    }))
    await deleteReceiptAsset(previousReceipt)
  }

  const handleSubmitEntry = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const amount = Number(entryDraft.amount)
    if (!Number.isFinite(amount) || amount <= 0) {
      window.alert('请输入正确的金额。')
      return
    }

    if (!entryDraft.categoryId) {
      window.alert('请先选择一个分类。')
      return
    }

    const normalizedEntry: LedgerEntry = {
      id: editingEntryId ?? createId(),
      type: entryDraft.type,
      amount: Math.round(amount * 100) / 100,
      categoryId: entryDraft.categoryId,
      note: entryDraft.note.trim(),
      date: entryDraft.date,
      receipt: entryDraft.receipt,
    }

    const previousEntry = editingEntryId
      ? entries.find((entry) => entry.id === editingEntryId) ?? null
      : null

    setEntries((current) => {
      if (editingEntryId) {
        return current.map((entry) => (entry.id === editingEntryId ? normalizedEntry : entry))
      }
      return [normalizedEntry, ...current]
    })

    if (
      previousEntry?.receipt &&
      previousEntry.receipt.id !== normalizedEntry.receipt?.id
    ) {
      void deleteReceiptAsset(previousEntry.receipt)
    }

    setEditingEntryId(null)
    setEntryDraft(buildEntryDraft(entryDraft.type, getFallbackCategoryId(categories, entryDraft.type)))
  }

  const handleEditEntry = (entry: LedgerEntry) => {
    setEditingEntryId(entry.id)
    setEntryDraft({
      type: entry.type,
      amount: entry.amount.toString(),
      categoryId: entry.categoryId,
      note: entry.note,
      date: entry.date,
      receipt: entry.receipt ?? null,
    })
    setActiveTab('entries')
  }

  const handleDeleteEntry = async (entryId: string) => {
    if (!window.confirm('确认删除这条流水吗？')) {
      return
    }

    const targetEntry = entries.find((entry) => entry.id === entryId) ?? null
    setEntries((current) => current.filter((entry) => entry.id !== entryId))

    if (targetEntry?.receipt) {
      await deleteReceiptAsset(targetEntry.receipt)
    }

    if (editingEntryId === entryId) {
      setEditingEntryId(null)
      setEntryDraft(buildEntryDraft(entryDraft.type, getFallbackCategoryId(categories, entryDraft.type)))
    }
  }

  const handleCancelEdit = () => {
    setEditingEntryId(null)
    setEntryDraft(buildEntryDraft(entryDraft.type, getFallbackCategoryId(categories, entryDraft.type)))
  }

  const handleAddCategory = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const name = categoryDraft.name.trim()
    const icon = categoryDraft.icon.trim()

    if (!name || !icon) {
      window.alert('分类名称和图标都需要填写。')
      return
    }

    const nextCategory: Category = {
      id: createId(),
      type: categoryDraft.type,
      name,
      icon,
      color: categoryDraft.color,
    }

    setCategories((current) => [...current, nextCategory])
    setCategoryDraft(emptyNewCategoryDraft())
  }

  const handleCategoryFieldChange = (
    categoryId: string,
    field: keyof Pick<Category, 'name' | 'icon' | 'color'>,
    value: string,
  ) => {
    setCategories((current) =>
      current.map((category) =>
        category.id === categoryId
          ? {
              ...category,
              [field]: value,
            }
          : category,
      ),
    )
  }

  const handleDeleteCategory = (categoryId: string) => {
    const isInUse = entries.some((entry) => entry.categoryId === categoryId)
    if (isInUse) {
      window.alert('这个分类已经被流水使用，请先调整相关流水。')
      return
    }

    if (!window.confirm('确认删除这个分类吗？')) {
      return
    }

    setCategories((current) => current.filter((category) => category.id !== categoryId))
  }

  const handleResetEntries = async () => {
    if (!window.confirm('确认清空全部流水数据吗？分类数据将保留。')) {
      return
    }

    await Promise.all(entries.map((entry) => deleteReceiptAsset(entry.receipt)))
    setEntries([])
    setEditingEntryId(null)
    setEntryDraft(buildEntryDraft('expense', getFallbackCategoryId(categories, 'expense')))
  }

  const handleExport = async () => {
    setIsExporting(true)
    setExportMessage('')

    try {
      const result = await exportLedgerWorkbook({
        categories,
        entries: sortedEntries,
        reportMonthEntries,
        expenseBreakdown,
        incomeBreakdown,
        trendSeries,
        insights,
        reportMonthTitle,
        expenseChartElement: expenseChartCaptureRef.current,
        trendChartElement: trendChartCaptureRef.current,
      })

      setExportMessage(
        result.kind === 'native'
          ? `Excel 已写入设备，并已调用系统分享：${result.fileName}`
          : `Excel 已下载：${result.fileName}`,
      )
    } catch (error) {
      console.error(error)
      setExportMessage('导出失败，请稍后再试。')
    } finally {
      setIsExporting(false)
    }
  }

  const handleBackup = async () => {
    setIsBackingUp(true)
    setExportMessage('')

    try {
      const result = await saveLedgerBackup({
        categories,
        entries: sortedEntries,
      })
      setExportMessage(`账本备份已保存到 ${result.locationLabel}`)
    } catch (error) {
      console.error(error)
      setExportMessage(
        error instanceof Error ? error.message : '备份失败，请稍后再试。',
      )
    } finally {
      setIsBackingUp(false)
    }
  }

  const handleOpenBackupImport = () => {
    backupInputRef.current?.click()
  }

  const handleImportBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) {
      return
    }

    setIsImportingBackup(true)
    setExportMessage('')

    try {
      const restored = await parseBackupFile(file)

      if (!window.confirm(`确认导入备份并覆盖当前账本吗？备份时间：${restored.exportedAt}`)) {
        return
      }

      await Promise.all(entries.map((entry) => deleteReceiptAsset(entry.receipt)))
      setCategories(restored.categories)
      setEntries(restored.entries)
      setEditingEntryId(null)
      setEntryDraft(
        buildEntryDraft(
          'expense',
          getFallbackCategoryId(restored.categories, 'expense'),
        ),
      )
      setActiveTab('categories')
      setExportMessage(
        `备份导入成功，共恢复 ${restored.entries.length} 笔流水和 ${restored.categories.length} 个分类。`,
      )
    } catch (error) {
      console.error(error)
      setExportMessage(
        error instanceof Error ? error.message : '导入备份失败，请检查文件后重试。',
      )
    } finally {
      event.target.value = ''
      setIsImportingBackup(false)
    }
  }

  return (
    <div className="app-shell">
      <div className="halo halo-left" />
      <div className="halo halo-right" />

      <div className="screen-shell">
        <header className="hero-card">
          <div className="hero-topline">
            <div>
              <span className="eyebrow">Shark Ledger</span>
              <p className="hero-date">{reportMonthTitle} · 移动账本</p>
            </div>
            <button
              type="button"
              className="action-button"
              onClick={handleExport}
              disabled={isExporting}
            >
              <Download size={16} />
              {isExporting ? '导出中...' : '导出 Excel'}
            </button>
          </div>

          <div className="hero-copy">
            <div>
              <h1>野鳍水族工作室<br />以自然为序，成境于自然</h1>
              <p>
                支持收入支出、分类编辑、图表统计和带图文分析的 Excel 导出，适合直接作为
                Android 记账应用继续迭代，现在也支持备份到设备文档目录并导入恢复。
              </p>
            </div>
            <div className="balance-orb">
              <span>本月结余</span>
              <strong>{formatCurrency(monthBalance)}</strong>
            </div>
          </div>

          <div className="summary-strip">
            <SummaryPill
              icon={<ArrowUpCircle size={18} />}
              label="本月收入"
              value={formatCurrency(monthIncome)}
              tone="income"
            />
            <SummaryPill
              icon={<ArrowDownCircle size={18} />}
              label="本月支出"
              value={formatCurrency(monthExpense)}
              tone="expense"
            />
            <SummaryPill
              icon={<WalletCards size={18} />}
              label="日均花费"
              value={formatCurrency(averageDailyExpense)}
              tone="neutral"
            />
          </div>
        </header>

        {exportMessage ? <p className="status-banner">{exportMessage}</p> : null}

        <main className="content-stack">
          <input
            ref={backupInputRef}
            className="sr-only-input"
            type="file"
            accept=".json,application/json"
            onChange={handleImportBackup}
          />
          <input
            ref={receiptInputRef}
            className="sr-only-input"
            type="file"
            accept="image/*"
            onChange={handleReceiptSelected}
          />

          <section className="panel entry-panel">
            <div className="panel-heading">
              <div>
                <span className="section-kicker">快速记一笔</span>
                <h2>{editingEntryId ? '编辑流水' : '新增流水'}</h2>
              </div>
              {editingEntryId ? (
                <button type="button" className="ghost-button" onClick={handleCancelEdit}>
                  取消编辑
                </button>
              ) : null}
            </div>

            <form className="entry-form" onSubmit={handleSubmitEntry}>
              <div className="segmented">
                <SegmentButton
                  active={entryDraft.type === 'expense'}
                  label="支出"
                  onClick={() => handleEntryTypeChange('expense')}
                />
                <SegmentButton
                  active={entryDraft.type === 'income'}
                  label="收入"
                  onClick={() => handleEntryTypeChange('income')}
                />
              </div>

              <label className="amount-input">
                <span>金额</span>
                <div>
                  <b>¥</b>
                  <input
                    type="number"
                    inputMode="decimal"
                    step="0.01"
                    min="0"
                    value={entryDraft.amount}
                    onChange={(event) =>
                      setEntryDraft((current) => ({ ...current, amount: event.target.value }))
                    }
                    placeholder="0.00"
                  />
                </div>
              </label>

              <div className="field-row">
                <label>
                  <span>日期</span>
                  <input
                    type="date"
                    value={entryDraft.date}
                    onChange={(event) =>
                      setEntryDraft((current) => ({ ...current, date: event.target.value }))
                    }
                  />
                </label>
                <label>
                  <span>备注</span>
                  <input
                    type="text"
                    value={entryDraft.note}
                    onChange={(event) =>
                      setEntryDraft((current) => ({ ...current, note: event.target.value }))
                    }
                    placeholder="例如：午餐、地铁、工资到账"
                  />
                </label>
              </div>

              <div className="receipt-field">
                <div className="receipt-field-head">
                  <span>支付截图</span>
                  <small>支持上传微信、支付宝或银行卡支付截图</small>
                </div>
                {draftReceiptPreviewUrl ? (
                  <div className="receipt-preview-card">
                    <img src={draftReceiptPreviewUrl} alt="支付截图预览" className="receipt-preview-image" />
                    <div className="receipt-preview-copy">
                      <strong>{entryDraft.receipt?.fileName ?? '已上传截图'}</strong>
                      <small>导出 Excel 时会同步插入这张截图</small>
                    </div>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => void handleRemoveDraftReceipt()}
                      aria-label="移除支付截图"
                    >
                      <X size={16} />
                    </button>
                  </div>
                ) : (
                  <div className="receipt-empty">
                    <p>还没有附加支付截图，上传后导出的表单会直接带图。</p>
                  </div>
                )}
                <button
                  type="button"
                  className="ghost-button receipt-picker-button"
                  onClick={handleOpenReceiptPicker}
                  disabled={isSavingReceipt}
                >
                  <ImagePlus size={16} />
                  {isSavingReceipt ? '处理中...' : draftReceiptPreviewUrl ? '重新选择截图' : '上传支付截图'}
                </button>
              </div>

              <div className="category-picker">
                <div className="category-picker-head">
                  <span>分类</span>
                  <small>{entryDraft.type === 'expense' ? '点一点就能记账' : '收入来源同样可细分'}</small>
                </div>
                <div className="category-chip-grid">
                  {selectableCategories.map((category) => (
                    <button
                      key={category.id}
                      type="button"
                      className={`category-chip ${entryDraft.categoryId === category.id ? 'is-active' : ''}`}
                      style={
                        {
                          '--chip-color': category.color,
                        } as CSSProperties
                      }
                      onClick={() =>
                        setEntryDraft((current) => ({ ...current, categoryId: category.id }))
                      }
                    >
                      <span className="category-chip-icon">{category.icon}</span>
                      <span>{category.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <button type="submit" className="primary-button">
                <Plus size={18} />
                {editingEntryId ? '更新这笔流水' : '记下这一笔'}
              </button>
            </form>
          </section>

          <nav className="tab-bar" aria-label="记账功能导航">
            {tabItems.map((tab) => {
              const Icon = tab.icon
              return (
                <button
                  key={tab.id}
                  type="button"
                  className={`tab-button ${activeTab === tab.id ? 'is-active' : ''}`}
                  onClick={() => setActiveTab(tab.id)}
                >
                  <Icon size={16} />
                  <span>{tab.label}</span>
                </button>
              )
            })}
          </nav>

          {activeTab === 'overview' ? (
            <section className="page-section">
              <div className="insight-panel panel">
                <div className="panel-heading">
                  <div>
                    <span className="section-kicker">{statsLabel}洞察</span>
                    <h2>账本会说话</h2>
                  </div>
                  <div className="segmented compact">
                    <SegmentButton
                      active={statsPeriod === 'monthly'}
                      label="月度"
                      onClick={() => setStatsPeriod('monthly')}
                    />
                    <SegmentButton
                      active={statsPeriod === 'yearly'}
                      label="年度"
                      onClick={() => setStatsPeriod('yearly')}
                    />
                  </div>
                </div>
                <div className="insight-list">
                  {insights.map((insight) => (
                    <article key={insight} className="insight-card">
                      <span className="insight-mark" />
                      <p>{insight}</p>
                    </article>
                  ))}
                </div>
              </div>

              <div className="chart-grid">
                <ChartCard
                  title={`${statsLabel}支出分类占比`}
                  subtitle={`看清${statsLabel === '本月' ? '这个月' : '这一年'}钱主要花去了哪里`}
                  bodyClassName="chart-card-body"
                >
                  <ExpenseBreakdownChart data={expenseBreakdown} />
                </ChartCard>
                <ChartCard
                  title={statsPeriod === 'monthly' ? '近 10 天收支走势' : '年度月度收支走势'}
                  subtitle={statsPeriod === 'monthly' ? '收入和支出一眼就能对比' : '按月份观察全年现金流变化'}
                  bodyClassName="chart-card-body"
                >
                  <TrendChart data={trendSeries} />
                </ChartCard>
              </div>

              <div className="metric-grid">
                <MetricCard
                  label={`${statsLabel}最大支出分类`}
                  value={topExpenseCategory ? topExpenseCategory.name : '暂无'}
                  note={
                    topExpenseCategory
                      ? `${formatCurrency(topExpenseCategory.total)} · ${topExpenseCategory.shareLabel}`
                      : '开始记账后会自动分析'
                  }
                />
                <MetricCard
                  label={`${statsLabel}最强收入来源`}
                  value={topIncomeCategory ? topIncomeCategory.name : '暂无'}
                  note={
                    topIncomeCategory
                      ? `${formatCurrency(topIncomeCategory.total)} · ${topIncomeCategory.shareLabel}`
                      : '收入分类也支持单独统计'
                  }
                />
                <MetricCard
                  label={`${statsLabel}流水笔数`}
                  value={`${statsEntries.length} 笔`}
                  note={statsPeriod === 'monthly' ? '月度明细、分类和趋势图会同步刷新' : '年度分类和月度走势会同步刷新'}
                />
              </div>

              <div className="panel ranked-panel">
                <div className="panel-heading">
                  <div>
                    <span className="section-kicker">{statsLabel}分类排行</span>
                    <h2>支出与收入双榜单</h2>
                  </div>
                </div>
                <div className="ranked-grid">
                  <CategoryRankingList
                    title={`${statsLabel}支出排行`}
                    emptyText={`还没有${statsLabel === '本月' ? '本月' : '本年'}支出数据`}
                    items={expenseBreakdown}
                  />
                  <CategoryRankingList
                    title={`${statsLabel}收入排行`}
                    emptyText={`还没有${statsLabel === '本月' ? '本月' : '本年'}收入数据`}
                    items={incomeBreakdown}
                  />
                </div>
              </div>
            </section>
          ) : null}

          {activeTab === 'entries' ? (
            <section className="page-section">
              <div className="panel list-panel">
                <div className="panel-heading">
                  <div>
                    <span className="section-kicker">全部流水</span>
                    <h2>点开即可编辑</h2>
                  </div>
                  <div className="segmented compact">
                    <SegmentButton
                      active={listFilter === 'all'}
                      label="全部"
                      onClick={() => setListFilter('all')}
                    />
                    <SegmentButton
                      active={listFilter === 'expense'}
                      label="支出"
                      onClick={() => setListFilter('expense')}
                    />
                    <SegmentButton
                      active={listFilter === 'income'}
                      label="收入"
                      onClick={() => setListFilter('income')}
                    />
                  </div>
                </div>

                <div className="entry-list">
                  {visibleEntries.map((entry) => {
                    const category = categoryMap.get(entry.categoryId)
                    const receiptPreviewUrl = getReceiptPreviewUrl(entry.receipt)
                    return (
                      <article key={entry.id} className="entry-card">
                        <button
                          type="button"
                          className="entry-main"
                          onClick={() => handleEditEntry(entry)}
                        >
                          <span
                            className="entry-icon"
                            style={
                              {
                                '--chip-color': category?.color ?? '#f18a5c',
                              } as CSSProperties
                            }
                          >
                            {category?.icon ?? '·'}
                          </span>
                          <span className="entry-copy">
                            <strong>{category?.name ?? '未分类'}</strong>
                            <small>
                              {format(parseISO(entry.date), 'M月d日')} · {entry.note || '未填写备注'}
                            </small>
                            {receiptPreviewUrl ? (
                              <span className="entry-receipt-inline">
                                <img src={receiptPreviewUrl} alt="支付截图缩略图" className="entry-receipt-thumb" />
                                <em>已附支付截图</em>
                              </span>
                            ) : null}
                          </span>
                          <span className={`entry-amount ${entry.type}`}>
                            {entry.type === 'expense' ? '-' : '+'}
                            {formatCurrency(entry.amount)}
                          </span>
                        </button>
                        <div className="entry-actions">
                          <button type="button" onClick={() => handleEditEntry(entry)} aria-label="编辑流水">
                            <PencilLine size={16} />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteEntry(entry.id)}
                            aria-label="删除流水"
                          >
                            <Trash2 size={16} />
                          </button>
                        </div>
                      </article>
                    )
                  })}

                  {visibleEntries.length === 0 ? (
                    <div className="empty-state">
                      <p>这里还没有符合条件的流水，先去上面记一笔吧。</p>
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          ) : null}

          {activeTab === 'categories' ? (
            <section className="page-section">
              <div className="panel category-editor-panel">
                <div className="panel-heading">
                  <div>
                    <span className="section-kicker">分类编辑</span>
                    <h2>定制你自己的账本语言</h2>
                  </div>
                  <button type="button" className="ghost-button" onClick={handleResetEntries}>
                    清空流水数据
                  </button>
                </div>

                <form className="category-form" onSubmit={handleAddCategory}>
                  <div className="segmented compact">
                    <SegmentButton
                      active={categoryDraft.type === 'expense'}
                      label="支出分类"
                      onClick={() =>
                        setCategoryDraft((current) => ({ ...current, type: 'expense' }))
                      }
                    />
                    <SegmentButton
                      active={categoryDraft.type === 'income'}
                      label="收入分类"
                      onClick={() =>
                        setCategoryDraft((current) => ({ ...current, type: 'income' }))
                      }
                    />
                  </div>

                  <label>
                    <span>分类名称</span>
                    <input
                      type="text"
                      value={categoryDraft.name}
                      onChange={(event) =>
                        setCategoryDraft((current) => ({ ...current, name: event.target.value }))
                      }
                      placeholder="例如：宠物、旅行、分红"
                    />
                  </label>
                  <label>
                    <span>图标</span>
                    <input
                      type="text"
                      value={categoryDraft.icon}
                      onChange={(event) =>
                        setCategoryDraft((current) => ({ ...current, icon: event.target.value }))
                      }
                      placeholder="例如：🐾"
                    />
                  </label>
                  <label>
                    <span>颜色</span>
                    <input
                      type="color"
                      value={categoryDraft.color}
                      onChange={(event) =>
                        setCategoryDraft((current) => ({ ...current, color: event.target.value }))
                      }
                    />
                  </label>
                  <button type="submit" className="primary-button slim">
                    <Plus size={16} />
                    新增分类
                  </button>
                </form>

                <div className="panel backup-panel">
                  <div className="panel-heading">
                    <div>
                      <span className="section-kicker">备份恢复</span>
                      <h2>把账本存到 SD 卡目录</h2>
                    </div>
                    <DatabaseBackup size={22} className="backup-mark" />
                  </div>
                  <p className="backup-copy">
                    备份文件会保存到设备公共文档目录 `Documents/SharkLedgerBackups`，
                    导入时支持直接选择之前导出的 `json` 备份文件。
                  </p>
                  <div className="backup-actions">
                    <button
                      type="button"
                      className="primary-button slim backup-button"
                      onClick={handleBackup}
                      disabled={isBackingUp}
                    >
                      <CloudDownload size={16} />
                      {isBackingUp ? '备份中...' : '备份到 SD 卡'}
                    </button>
                    <button
                      type="button"
                      className="ghost-button backup-button secondary"
                      onClick={handleOpenBackupImport}
                      disabled={isImportingBackup}
                    >
                      <FolderUp size={16} />
                      {isImportingBackup ? '导入中...' : '导入备份数据'}
                    </button>
                  </div>
                </div>

                <CategoryColumn
                  title="支出分类"
                  categories={expenseCategories}
                  onDelete={handleDeleteCategory}
                  onFieldChange={handleCategoryFieldChange}
                />
                <CategoryColumn
                  title="收入分类"
                  categories={incomeCategories}
                  onDelete={handleDeleteCategory}
                  onFieldChange={handleCategoryFieldChange}
                />
              </div>
            </section>
          ) : null}
        </main>

        <div className="capture-layer" aria-hidden="true">
          <div className="capture-card" ref={expenseChartCaptureRef}>
            <div className="capture-head">
              <div>
                <span className="section-kicker">Excel 图表</span>
                <h3>{reportMonthTitle}支出分类占比</h3>
              </div>
              <span className="capture-badge">Shark Style</span>
            </div>
            <div className="capture-chart">
              <ExpenseBreakdownChart data={expenseBreakdown} />
            </div>
          </div>
          <div className="capture-card" ref={trendChartCaptureRef}>
            <div className="capture-head">
              <div>
                <span className="section-kicker">Excel 图表</span>
                <h3>{reportMonthTitle}收支趋势</h3>
              </div>
              <span className="capture-badge">Mobile Budget</span>
            </div>
            <div className="capture-chart">
              <TrendChart data={trendSeries} />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function SummaryPill({
  icon,
  label,
  value,
  tone,
}: {
  icon: ReactNode
  label: string
  value: string
  tone: 'income' | 'expense' | 'neutral'
}) {
  return (
    <article className={`summary-pill ${tone}`}>
      <span className="summary-pill-icon">{icon}</span>
      <div>
        <small>{label}</small>
        <strong>{value}</strong>
      </div>
    </article>
  )
}

function SegmentButton({
  active,
  label,
  onClick,
}: {
  active: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button type="button" className={`segment-button ${active ? 'is-active' : ''}`} onClick={onClick}>
      {label}
    </button>
  )
}

function ChartCard({
  title,
  subtitle,
  children,
  bodyClassName,
}: {
  title: string
  subtitle: string
  children: ReactNode
  bodyClassName?: string
}) {
  return (
    <article className="panel chart-card">
      <div className="panel-heading">
        <div>
          <span className="section-kicker">统计图表</span>
          <h2>{title}</h2>
        </div>
      </div>
      <p className="chart-subtitle">{subtitle}</p>
      <div className={bodyClassName}>{children}</div>
    </article>
  )
}

function MetricCard({
  label,
  value,
  note,
}: {
  label: string
  value: string
  note: string
}) {
  return (
    <article className="metric-card">
      <small>{label}</small>
      <strong>{value}</strong>
      <p>{note}</p>
    </article>
  )
}

function ExpenseBreakdownChart({ data }: { data: ReturnType<typeof buildCategoryTotals> }) {
  if (data.length === 0) {
    return (
      <div className="chart-empty">
        <p>开始记录支出后，这里会生成分类占比。</p>
      </div>
    )
  }

  return (
    <div className="chart-with-legend">
      <div className="chart-canvas">
        <ResponsiveContainer width="100%" height={260}>
          <PieChart>
            <Pie
              data={data}
              dataKey="total"
              nameKey="name"
              innerRadius={68}
              outerRadius={102}
              paddingAngle={3}
              stroke="none"
            >
              {data.map((item) => (
                <Cell key={item.id} fill={item.color} />
              ))}
            </Pie>
            <Tooltip
              formatter={(value) => formatCurrency(Number(value ?? 0))}
              contentStyle={{
                borderRadius: 16,
                border: '1px solid rgba(36, 30, 24, 0.08)',
                boxShadow: '0 18px 40px rgba(104, 77, 56, 0.12)',
              }}
            />
          </PieChart>
        </ResponsiveContainer>
      </div>
      <div className="chart-legend">
        {data.map((item) => (
          <div key={item.id} className="legend-row">
            <span className="legend-label">
              <i style={{ backgroundColor: item.color }} />
              {item.icon} {item.name}
            </span>
            <span>{item.shareLabel}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

function TrendChart({ data }: { data: ReturnType<typeof buildPeriodSeries> }) {
  return (
    <ResponsiveContainer width="100%" height={280}>
      <AreaChart data={data} margin={{ top: 16, right: 12, left: 0, bottom: 0 }}>
        <defs>
          <linearGradient id="expenseGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ff8b63" stopOpacity={0.52} />
            <stop offset="100%" stopColor="#ff8b63" stopOpacity={0.04} />
          </linearGradient>
          <linearGradient id="incomeGradient" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#29b391" stopOpacity={0.48} />
            <stop offset="100%" stopColor="#29b391" stopOpacity={0.04} />
          </linearGradient>
        </defs>
        <CartesianGrid strokeDasharray="4 6" vertical={false} stroke="rgba(72, 55, 42, 0.12)" />
        <XAxis
          dataKey="label"
          tickLine={false}
          axisLine={false}
          tick={{ fill: '#7f6551', fontSize: 12 }}
        />
        <YAxis
          tickLine={false}
          axisLine={false}
          width={54}
          tickFormatter={(value) => `${Math.round(Number(value) / 100) / 10}k`}
          tick={{ fill: '#7f6551', fontSize: 12 }}
        />
        <Tooltip
          formatter={(value) => formatCurrency(Number(value ?? 0))}
          contentStyle={{
            borderRadius: 16,
            border: '1px solid rgba(36, 30, 24, 0.08)',
            boxShadow: '0 18px 40px rgba(104, 77, 56, 0.12)',
          }}
        />
        <Area type="monotone" dataKey="income" stroke="#2aa07f" fill="url(#incomeGradient)" strokeWidth={3} />
        <Area type="monotone" dataKey="expense" stroke="#ff8b63" fill="url(#expenseGradient)" strokeWidth={3} />
      </AreaChart>
    </ResponsiveContainer>
  )
}

function CategoryRankingList({
  title,
  emptyText,
  items,
}: {
  title: string
  emptyText: string
  items: ReturnType<typeof buildCategoryTotals>
}) {
  return (
    <section className="ranking-list">
      <div className="ranking-list-head">
        <h3>{title}</h3>
      </div>
      {items.length === 0 ? (
        <div className="ranking-empty">
          <p>{emptyText}</p>
        </div>
      ) : (
        <div className="ranking-list-body">
          {items.map((item, index) => (
            <article key={item.id} className="ranking-row">
              <span className="ranking-order">{index + 1}</span>
              <span className="ranking-name">
                <i style={{ backgroundColor: item.color }} />
                {item.icon} {item.name}
              </span>
              <span className="ranking-meta">
                {formatCurrency(item.total)} · {item.shareLabel}
              </span>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}

function CategoryColumn({
  title,
  categories,
  onDelete,
  onFieldChange,
}: {
  title: string
  categories: Category[]
  onDelete: (categoryId: string) => void
  onFieldChange: (
    categoryId: string,
    field: keyof Pick<Category, 'name' | 'icon' | 'color'>,
    value: string,
  ) => void
}) {
  return (
    <div className="category-column">
      <div className="category-column-head">
        <h3>{title}</h3>
        <small>{categories.length} 个分类</small>
      </div>
      <div className="category-column-list">
        {categories.map((category) => (
          <article key={category.id} className="category-row">
            <label>
              <span>图标</span>
              <input
                type="text"
                value={category.icon}
                onChange={(event) => onFieldChange(category.id, 'icon', event.target.value)}
              />
            </label>
            <label className="grow">
              <span>名称</span>
              <input
                type="text"
                value={category.name}
                onChange={(event) => onFieldChange(category.id, 'name', event.target.value)}
              />
            </label>
            <label>
              <span>颜色</span>
              <input
                type="color"
                value={category.color}
                onChange={(event) => onFieldChange(category.id, 'color', event.target.value)}
              />
            </label>
            <button type="button" className="icon-button" onClick={() => onDelete(category.id)}>
              <Trash2 size={16} />
            </button>
          </article>
        ))}
      </div>
    </div>
  )
}

export default App
