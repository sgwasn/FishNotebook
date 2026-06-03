import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { format } from 'date-fns'
import { getReceiptDataUrl, restoreReceiptFromDataUrl } from './receiptStorage'
import type { Category, LedgerEntry } from './types'

const BACKUP_FOLDER = 'SharkLedgerBackups'
const BACKUP_VERSION = 1

export interface LedgerBackupPayload {
  version: number
  exportedAt: string
  app: string
  categories: Category[]
  entries: BackupLedgerEntry[]
}

export interface BackupSaveResult {
  fileName: string
  uri: string
  locationLabel: string
}

export interface RestoredBackup {
  categories: Category[]
  entries: LedgerEntry[]
  exportedAt: string
}

export async function saveLedgerBackup(input: {
  categories: Category[]
  entries: LedgerEntry[]
}): Promise<BackupSaveResult> {
  const serializedEntries = await Promise.all(input.entries.map(serializeBackupEntry))
  const payload: LedgerBackupPayload = {
    version: BACKUP_VERSION,
    exportedAt: new Date().toISOString(),
    app: 'Shark Ledger',
    categories: input.categories,
    entries: serializedEntries,
  }

  if (Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android') {
    await ensureDocumentsPermission()
  }

  const fileName = `shark-ledger-backup_${format(new Date(), 'yyyyMMdd_HHmmss')}.json`
  const path = `${BACKUP_FOLDER}/${fileName}`
  const result = await Filesystem.writeFile({
    path,
    data: JSON.stringify(payload, null, 2),
    directory: Directory.Documents,
    encoding: Encoding.UTF8,
    recursive: true,
  })

  return {
    fileName,
    uri: result.uri,
    locationLabel: `Documents/${BACKUP_FOLDER}/${fileName}`,
  }
}

export async function parseBackupFile(file: File): Promise<RestoredBackup> {
  const text = await file.text()
  return parseBackupText(text)
}

export async function parseBackupText(text: string): Promise<RestoredBackup> {
  let payload: unknown

  try {
    payload = JSON.parse(text)
  } catch {
    throw new Error('备份文件不是有效的 JSON。')
  }

  return validateBackupPayload(payload)
}

async function ensureDocumentsPermission() {
  const current = await Filesystem.checkPermissions()
  if (current.publicStorage === 'granted') {
    return
  }

  const granted = await Filesystem.requestPermissions()
  if (granted.publicStorage !== 'granted') {
    throw new Error('未获得存储权限，无法把备份保存到设备文档目录。')
  }
}

async function validateBackupPayload(payload: unknown): Promise<RestoredBackup> {
  if (!isObject(payload)) {
    throw new Error('备份内容格式不正确。')
  }

  if (typeof payload.version !== 'number' || payload.version < 1) {
    throw new Error('备份版本无法识别。')
  }

  if (!Array.isArray(payload.categories) || !Array.isArray(payload.entries)) {
    throw new Error('备份缺少分类或流水数据。')
  }

  const categories = payload.categories.map(validateCategory)
  const categoryIds = new Set(categories.map((category) => category.id))
  const backupEntries = payload.entries.map((entry) => validateEntry(entry, categoryIds))
  const entries = await Promise.all(
    backupEntries.map(async (entry) => ({
      ...entry,
      receipt: entry.receipt
        ? await restoreReceiptFromDataUrl({
            dataUrl: entry.receipt.dataUrl,
            fileName: entry.receipt.fileName,
            mimeType: entry.receipt.mimeType,
          })
        : null,
    })),
  )
  const exportedAt =
    typeof payload.exportedAt === 'string' && payload.exportedAt.trim().length > 0
      ? payload.exportedAt
      : new Date().toISOString()

  return {
    categories,
    entries,
    exportedAt,
  }
}

function validateCategory(category: unknown): Category {
  if (!isObject(category)) {
    throw new Error('备份中的分类格式不正确。')
  }

  if (!isEntryType(category.type)) {
    throw new Error('备份中的分类类型无效。')
  }

  if (!isNonEmptyString(category.id) || !isNonEmptyString(category.name)) {
    throw new Error('备份中的分类缺少必要字段。')
  }

  return {
    id: category.id.trim(),
    type: category.type,
    name: category.name.trim(),
    icon: isNonEmptyString(category.icon) ? category.icon.trim() : '🫧',
    color: isHexColor(category.color) ? category.color : '#ff8b63',
  }
}

function validateEntry(entry: unknown, categoryIds: Set<string>): BackupLedgerEntry {
  if (!isObject(entry)) {
    throw new Error('备份中的流水格式不正确。')
  }

  if (!isEntryType(entry.type)) {
    throw new Error('备份中的流水类型无效。')
  }

  if (!isNonEmptyString(entry.id) || !isNonEmptyString(entry.categoryId)) {
    throw new Error('备份中的流水缺少必要字段。')
  }

  if (!categoryIds.has(entry.categoryId)) {
    throw new Error(`流水引用了不存在的分类：${entry.categoryId}`)
  }

  if (typeof entry.amount !== 'number' || !Number.isFinite(entry.amount) || entry.amount < 0) {
    throw new Error('备份中的金额格式不正确。')
  }

  if (!isDateString(entry.date)) {
    throw new Error('备份中的日期格式不正确。')
  }

  return {
    id: entry.id.trim(),
    type: entry.type,
    amount: Math.round(entry.amount * 100) / 100,
    categoryId: entry.categoryId.trim(),
    note: typeof entry.note === 'string' ? entry.note.trim() : '',
    date: entry.date,
    receipt: validateBackupReceipt(entry.receipt),
  }
}

function validateBackupReceipt(receipt: unknown) {
  if (receipt == null) {
    return null
  }

  if (!isObject(receipt)) {
    throw new Error('备份中的支付截图格式不正确。')
  }

  if (!isNonEmptyString(receipt.fileName) || !isNonEmptyString(receipt.mimeType)) {
    throw new Error('备份中的支付截图缺少必要字段。')
  }

  if (!isDataUrl(receipt.dataUrl)) {
    throw new Error('备份中的支付截图数据无效。')
  }

  return {
    fileName: receipt.fileName.trim(),
    mimeType: receipt.mimeType.trim(),
    dataUrl: receipt.dataUrl,
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isEntryType(value: unknown): value is 'expense' | 'income' {
  return value === 'expense' || value === 'income'
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isDateString(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
}

function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[\da-fA-F]{6}$/.test(value)
}

function isDataUrl(value: unknown): value is string {
  return typeof value === 'string' && /^data:image\/[a-zA-Z0-9.+-]+;base64,/.test(value)
}

interface BackupReceiptPayload {
  fileName: string
  mimeType: string
  dataUrl: string
}

interface BackupLedgerEntry extends Omit<LedgerEntry, 'receipt'> {
  receipt?: BackupReceiptPayload | null
}

async function serializeBackupEntry(entry: LedgerEntry): Promise<BackupLedgerEntry> {
  const dataUrl = await getReceiptDataUrl(entry.receipt)

  return {
    id: entry.id,
    type: entry.type,
    amount: entry.amount,
    categoryId: entry.categoryId,
    note: entry.note,
    date: entry.date,
    receipt: entry.receipt && dataUrl
      ? {
          fileName: entry.receipt.fileName,
          mimeType: entry.receipt.mimeType,
          dataUrl,
        }
      : null,
  }
}
