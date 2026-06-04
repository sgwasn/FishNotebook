import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'
import { format } from 'date-fns'
import ExcelJS from 'exceljs'
import { saveAs } from 'file-saver'
import { toPng } from 'html-to-image'
import { formatCurrency } from './finance'
import { getReceiptDataUrl } from './receiptStorage'
import type { Category, CategoryTotal, LedgerEntry, PeriodSummaryPoint } from './types'

interface ExportLedgerWorkbookInput {
  categories: Category[]
  entries: LedgerEntry[]
  reportMonthEntries: LedgerEntry[]
  expenseBreakdown: CategoryTotal[]
  incomeBreakdown: CategoryTotal[]
  trendSeries: PeriodSummaryPoint[]
  insights: string[]
  reportMonthTitle: string
  expenseChartElement: HTMLElement | null
  trendChartElement: HTMLElement | null
}

interface ExportResult {
  kind: 'native' | 'web'
  fileName: string
}

const workbookMime =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

export async function exportLedgerWorkbook(
  input: ExportLedgerWorkbookInput,
): Promise<ExportResult> {
  const workbook = new ExcelJS.Workbook()
  workbook.creator = 'Codex'
  workbook.created = new Date()
  workbook.modified = new Date()

  const detailSheet = workbook.addWorksheet('流水明细', {
    views: [{ state: 'frozen', ySplit: 1 }],
  })
  const summarySheet = workbook.addWorksheet('统计总览')

  await buildDetailSheet(detailSheet, input.entries, input.categories)
  await buildSummarySheet(summarySheet, input)

  const fileName = `毛毛账本分析_${format(new Date(), 'yyyyMMdd_HHmm')}.xlsx`
  const rawBuffer = (await workbook.xlsx.writeBuffer()) as ArrayBuffer | Uint8Array
  const bytes =
    rawBuffer instanceof ArrayBuffer
      ? new Uint8Array(rawBuffer)
      : new Uint8Array(rawBuffer.buffer, rawBuffer.byteOffset, rawBuffer.byteLength)
  const portableBytes = new Uint8Array(bytes)

  if (Capacitor.isNativePlatform()) {
    await saveToNative(fileName, portableBytes)
    return { kind: 'native', fileName }
  }

  saveAs(new Blob([portableBytes], { type: workbookMime }), fileName)
  return { kind: 'web', fileName }
}

async function buildDetailSheet(
  sheet: ExcelJS.Worksheet,
  entries: LedgerEntry[],
  categories: Category[],
) {
  const categoryMap = new Map(categories.map((category) => [category.id, category]))

  sheet.columns = [
    { header: '日期', key: 'date', width: 16 },
    { header: '类型', key: 'type', width: 12 },
    { header: '分类', key: 'category', width: 16 },
    { header: '备注', key: 'note', width: 26 },
    { header: '金额', key: 'amount', width: 14 },
    { header: '支付截图', key: 'receipt', width: 18 },
  ]

  const headerRow = sheet.getRow(1)
  headerRow.height = 24
  headerRow.font = { bold: true, color: { argb: 'FF3E2E25' } }
  headerRow.alignment = { vertical: 'middle', horizontal: 'center' }
  headerRow.eachCell((cell) => {
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFE2D2' },
    }
    cell.border = {
      bottom: { style: 'thin', color: { argb: 'FFEAC5AF' } },
      left: { style: 'thin', color: { argb: 'FFEAC5AF' } },
      right: { style: 'thin', color: { argb: 'FFEAC5AF' } },
      top: { style: 'thin', color: { argb: 'FFEAC5AF' } },
    }
  })

  for (const [index, entry] of entries.entries()) {
    const category = categoryMap.get(entry.categoryId)
    const row = sheet.addRow({
      date: entry.date,
      type: entry.type === 'expense' ? '支出' : '收入',
      category: category?.name ?? '未分类',
      note: entry.note || '无备注',
      amount: entry.type === 'expense' ? -entry.amount : entry.amount,
      receipt: '',
    })

    row.height = entry.receipt ? 84 : 24
    row.getCell('amount').numFmt = '"¥"#,##0.00;[Red]-"¥"#,##0.00'
    row.getCell('type').font = {
      color: { argb: entry.type === 'expense' ? 'FFE86A45' : 'FF1D9B77' },
      bold: true,
    }
    row.eachCell((cell) => {
      cell.alignment = { vertical: 'middle', horizontal: 'left' }
      cell.border = {
        top: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        left: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        right: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        bottom: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      }
    })
    row.getCell('type').alignment = { horizontal: 'center', vertical: 'middle' }
    row.getCell('amount').alignment = { horizontal: 'right', vertical: 'middle' }
    row.getCell('receipt').alignment = { horizontal: 'center', vertical: 'middle' }

    if (index % 2 === 0) {
      row.eachCell((cell) => {
        cell.fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: { argb: 'FFFFFBF7' },
        }
      })
    }

    if (entry.receipt) {
      const receiptDataUrl = await getReceiptDataUrl(entry.receipt)
      if (receiptDataUrl) {
        const imageId = workbookImageId(sheet, receiptDataUrl)
        sheet.addImage(imageId, {
          tl: { col: 5.2, row: row.number - 0.82 },
          ext: { width: 66, height: 66 },
        })
      }
    }
  }
}

async function buildSummarySheet(
  sheet: ExcelJS.Worksheet,
  input: ExportLedgerWorkbookInput,
) {
  const income = input.reportMonthEntries
    .filter((entry) => entry.type === 'income')
    .reduce((sum, entry) => sum + entry.amount, 0)
  const expense = input.reportMonthEntries
    .filter((entry) => entry.type === 'expense')
    .reduce((sum, entry) => sum + entry.amount, 0)
  const balance = income - expense

  sheet.columns = [
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
    { width: 18 },
  ]

  sheet.mergeCells('A1:H2')
  const titleCell = sheet.getCell('A1')
  titleCell.value = `${input.reportMonthTitle}账本分析总览`
  titleCell.font = { name: 'Arial', bold: true, size: 18, color: { argb: 'FF3D2A1E' } }
  titleCell.alignment = { vertical: 'middle', horizontal: 'left' }
  titleCell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFFFF3E9' },
  }

  sheet.mergeCells('A4:B6')
  paintStatCard(sheet, 'A4', '本月收入', formatCurrency(income), 'FFE9FFF6')
  sheet.mergeCells('C4:D6')
  paintStatCard(sheet, 'C4', '本月支出', formatCurrency(expense), 'FFFFF1EA')
  sheet.mergeCells('E4:F6')
  paintStatCard(sheet, 'E4', '本月结余', formatCurrency(balance), 'FFFFF7DF')
  sheet.mergeCells('G4:H6')
  paintStatCard(
    sheet,
    'G4',
    '流水笔数',
    `${input.reportMonthEntries.length} 笔`,
    'FFF7F1FF',
  )

  sheet.mergeCells('A8:H8')
  sheet.getCell('A8').value = '图文结论'
  sheet.getCell('A8').font = { bold: true, size: 13, color: { argb: 'FF523B2D' } }

  input.insights.forEach((insight, index) => {
    const row = 9 + index
    sheet.mergeCells(`A${row}:H${row}`)
    const cell = sheet.getCell(`A${row}`)
    cell.value = `• ${insight}`
    cell.alignment = { wrapText: true }
    cell.font = { size: 11, color: { argb: 'FF6B5748' } }
  })

  const categoryTableStartRow = 15
  sheet.getCell(`A${categoryTableStartRow}`).value = '支出分类'
  sheet.getCell(`D${categoryTableStartRow}`).value = '收入分类'
  sheet.getCell(`G${categoryTableStartRow}`).value = '近 10 天趋势'
  ;['A', 'D', 'G'].forEach((column) => {
    const cell = sheet.getCell(`${column}${categoryTableStartRow}`)
    cell.font = { bold: true, color: { argb: 'FF523B2D' } }
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      left: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      right: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      bottom: { style: 'thin', color: { argb: 'FFE6D8CC' } },
    }
  })

  buildCategorySummaryTable(sheet, input.expenseBreakdown, 16, 'A')
  buildCategorySummaryTable(sheet, input.incomeBreakdown, 16, 'D')
  buildTrendTable(sheet, input.trendSeries, 16, 'G')

  const expenseImage = await captureChart(input.expenseChartElement)
  const trendImage = await captureChart(input.trendChartElement)

  if (expenseImage) {
    const imageId = workbookImageId(sheet, expenseImage)
    sheet.addImage(imageId, {
      tl: { col: 0.2, row: 23.2 },
      ext: { width: 440, height: 280 },
    })
  }

  if (trendImage) {
    const imageId = workbookImageId(sheet, trendImage)
    sheet.addImage(imageId, {
      tl: { col: 4.2, row: 23.2 },
      ext: { width: 440, height: 280 },
    })
  }
}

function paintStatCard(
  sheet: ExcelJS.Worksheet,
  cellAddress: string,
  label: string,
  value: string,
  fillColor: string,
) {
  const cell = sheet.getCell(cellAddress)
  cell.value = `${label}\n${value}`
  cell.font = { size: 15, bold: true, color: { argb: 'FF3D2A1E' } }
  cell.alignment = { vertical: 'middle', horizontal: 'left', wrapText: true }
  cell.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: fillColor },
  }
  cell.border = {
    top: { style: 'thin', color: { argb: 'FFE9CDB6' } },
    left: { style: 'thin', color: { argb: 'FFE9CDB6' } },
    right: { style: 'thin', color: { argb: 'FFE9CDB6' } },
    bottom: { style: 'thin', color: { argb: 'FFE9CDB6' } },
  }
}

function buildCategorySummaryTable(
  sheet: ExcelJS.Worksheet,
  rows: CategoryTotal[],
  startRow: number,
  startColumn: 'A' | 'D',
) {
  const nameColumn = startColumn
  const amountColumn = startColumn === 'A' ? 'B' : 'E'
  const shareColumn = startColumn === 'A' ? 'C' : 'F'

  sheet.getCell(`${nameColumn}${startRow}`).value = '分类'
  sheet.getCell(`${amountColumn}${startRow}`).value = '金额'
  sheet.getCell(`${shareColumn}${startRow}`).value = '占比'
  ;[nameColumn, amountColumn, shareColumn].forEach((column) => {
    const cell = sheet.getCell(`${column}${startRow}`)
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      left: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      right: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      bottom: { style: 'thin', color: { argb: 'FFE6D8CC' } },
    }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFFBF7' },
    }
  })

  for (let offset = 0; offset < Math.max(rows.length, 4); offset += 1) {
    const row = rows[offset]
    const targetRow = startRow + 1 + offset
    sheet.getCell(`${nameColumn}${targetRow}`).value = row
      ? `${row.icon} ${row.name}`
      : '—'
    sheet.getCell(`${amountColumn}${targetRow}`).value = row ? row.total : 0
    sheet.getCell(`${shareColumn}${targetRow}`).value = row ? row.shareLabel : '—'
    sheet.getCell(`${amountColumn}${targetRow}`).numFmt = '"¥"#,##0.00'
    ;[nameColumn, amountColumn, shareColumn].forEach((column) => {
      sheet.getCell(`${column}${targetRow}`).border = {
        top: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        left: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        right: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        bottom: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      }
    })
  }
}

function buildTrendTable(
  sheet: ExcelJS.Worksheet,
  rows: PeriodSummaryPoint[],
  startRow: number,
  startColumn: 'G',
) {
  sheet.getCell(`${startColumn}${startRow}`).value = '日期'
  sheet.getCell(`H${startRow}`).value = '收入'
  sheet.getCell(`I${startRow}`).value = '支出'
  ;[startColumn, 'H', 'I'].forEach((column) => {
    const cell = sheet.getCell(`${column}${startRow}`)
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      left: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      right: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      bottom: { style: 'thin', color: { argb: 'FFE6D8CC' } },
    }
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFFBF7' },
    }
  })

  rows.slice(-5).forEach((row, index) => {
    const targetRow = startRow + 1 + index
    sheet.getCell(`${startColumn}${targetRow}`).value = row.label
    sheet.getCell(`H${targetRow}`).value = row.income
    sheet.getCell(`I${targetRow}`).value = row.expense
    sheet.getCell(`H${targetRow}`).numFmt = '"¥"#,##0.00'
    sheet.getCell(`I${targetRow}`).numFmt = '"¥"#,##0.00'
    ;[startColumn, 'H', 'I'].forEach((column) => {
      sheet.getCell(`${column}${targetRow}`).border = {
        top: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        left: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        right: { style: 'thin', color: { argb: 'FFE6D8CC' } },
        bottom: { style: 'thin', color: { argb: 'FFE6D8CC' } },
      }
    })
  })
}

async function captureChart(element: HTMLElement | null) {
  if (!element) {
    return null
  }

  return toPng(element, {
    cacheBust: true,
    pixelRatio: 2,
    backgroundColor: '#fffaf5',
  })
}

function workbookImageId(sheet: ExcelJS.Worksheet, base64: string) {
  return sheet.workbook.addImage({
    base64,
    extension: 'png',
  })
}

async function saveToNative(fileName: string, bytes: Uint8Array) {
  const data = arrayBufferToBase64(bytes)
  const directories = [Directory.Documents, Directory.Data]

  let savedUri = ''
  let lastError: unknown

  for (const directory of directories) {
    try {
      await Filesystem.writeFile({
        path: fileName,
        data,
        directory,
        recursive: true,
      })
      const fileUri = await Filesystem.getUri({
        path: fileName,
        directory,
      })
      savedUri = fileUri.uri
      break
    } catch (error) {
      lastError = error
    }
  }

  if (!savedUri) {
    throw lastError
  }

  const canShare = await Share.canShare()
  if (canShare.value) {
    await Share.share({
      title: '账本 Excel 报表',
      text: '这是你的记账图文分析报表。',
      url: savedUri,
      dialogTitle: '分享账本报表',
    })
  }
}

function arrayBufferToBase64(bytes: Uint8Array) {
  const chunkSize = 0x8000
  let binary = ''

  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, index + chunkSize)
    binary += String.fromCharCode(...chunk)
  }

  return btoa(binary)
}
