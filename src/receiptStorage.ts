import { Capacitor } from '@capacitor/core'
import { Directory, Filesystem } from '@capacitor/filesystem'
import type { EntryReceipt } from './types'

const RECEIPT_FOLDER = 'receipts'

export async function saveReceiptFromFile(file: File): Promise<EntryReceipt> {
  if (!file.type.startsWith('image/')) {
    throw new Error('请选择图片格式的支付截图。')
  }

  const normalized = await normalizeReceiptFile(file)
  const receiptId = createId()
  const extension = getExtension(normalized.mimeType)
  const fileName = `${stripFileExtension(file.name) || 'receipt'}-${receiptId}.${extension}`

  if (Capacitor.isNativePlatform()) {
    const path = `${RECEIPT_FOLDER}/${fileName}`
    const dataUrl = await blobToDataUrl(normalized.blob)
    const result = await Filesystem.writeFile({
      path,
      data: dataUrl.split(',')[1],
      directory: Directory.Data,
      recursive: true,
    })

    return {
      id: receiptId,
      fileName,
      mimeType: normalized.mimeType,
      storage: 'filesystem',
      path,
      uri: result.uri,
    }
  }

  return {
    id: receiptId,
    fileName,
    mimeType: normalized.mimeType,
    storage: 'inline',
    dataUrl: await blobToDataUrl(normalized.blob),
  }
}

export async function restoreReceiptFromDataUrl(input: {
  dataUrl: string
  fileName: string
  mimeType: string
}): Promise<EntryReceipt> {
  if (Capacitor.isNativePlatform()) {
    const receiptId = createId()
    const extension = getExtension(input.mimeType)
    const safeName = `${stripFileExtension(input.fileName) || 'receipt'}-${receiptId}.${extension}`
    const path = `${RECEIPT_FOLDER}/${safeName}`
    const result = await Filesystem.writeFile({
      path,
      data: input.dataUrl.split(',')[1],
      directory: Directory.Data,
      recursive: true,
    })

    return {
      id: receiptId,
      fileName: safeName,
      mimeType: input.mimeType,
      storage: 'filesystem',
      path,
      uri: result.uri,
    }
  }

  return {
    id: createId(),
    fileName: input.fileName,
    mimeType: input.mimeType,
    storage: 'inline',
    dataUrl: input.dataUrl,
  }
}

export async function deleteReceiptAsset(receipt: EntryReceipt | null | undefined) {
  if (!receipt || receipt.storage !== 'filesystem' || !receipt.path) {
    return
  }

  try {
    await Filesystem.deleteFile({
      path: receipt.path,
      directory: Directory.Data,
    })
  } catch {
    // Ignore missing files so deleting or replacing entries stays resilient.
  }
}

export async function getReceiptDataUrl(receipt: EntryReceipt | null | undefined) {
  if (!receipt) {
    return null
  }

  if (receipt.storage === 'inline') {
    return receipt.dataUrl ?? null
  }

  if (!receipt.path) {
    return null
  }

  const result = await Filesystem.readFile({
    path: receipt.path,
    directory: Directory.Data,
  })

  const base64 = typeof result.data === 'string' ? result.data : ''
  return `data:${receipt.mimeType};base64,${base64}`
}

export function getReceiptPreviewUrl(receipt: EntryReceipt | null | undefined) {
  if (!receipt) {
    return null
  }

  if (receipt.storage === 'inline') {
    return receipt.dataUrl ?? null
  }

  if (receipt.uri) {
    return Capacitor.convertFileSrc(receipt.uri)
  }

  return null
}

async function normalizeReceiptFile(file: File) {
  if (file.type === 'image/png' || file.type === 'image/jpeg') {
    return {
      blob: file,
      mimeType: file.type,
    }
  }

  const dataUrl = await blobToDataUrl(file)
  const image = await loadImage(dataUrl)
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const context = canvas.getContext('2d')

  if (!context) {
    throw new Error('无法处理这张支付截图，请换一张图片试试。')
  }

  context.drawImage(image, 0, 0)

  const blob = await canvasToBlob(canvas, 'image/jpeg', 0.92)
  return {
    blob,
    mimeType: 'image/jpeg',
  } as const
}

function blobToDataUrl(blob: Blob) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result)
        return
      }

      reject(new Error('读取图片失败。'))
    }
    reader.onerror = () => reject(reader.error ?? new Error('读取图片失败。'))
    reader.readAsDataURL(blob)
  })
}

function loadImage(src: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('加载图片失败。'))
    image.src = src
  })
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob)
        return
      }

      reject(new Error('转换图片失败。'))
    }, type, quality)
  })
}

function getExtension(mimeType: string) {
  return mimeType === 'image/png' ? 'png' : 'jpg'
}

function stripFileExtension(fileName: string) {
  return fileName.replace(/\.[^.]+$/, '')
}

function createId() {
  return globalThis.crypto?.randomUUID?.() ?? `receipt-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
