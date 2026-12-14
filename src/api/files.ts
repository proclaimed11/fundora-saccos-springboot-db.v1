import { useEffect, useState } from 'react'
import { ApiError } from './client'
import { tokenStore } from './token'

// Stored files (API: "Uploading files (multipart)" and "Viewing stored files").
// The path saved on a record (e.g. /uploads/1796…-scan.png) is only a storage reference, never a link:
//   upload:  POST /api/applicant-documents/{id}/file, /api/applicant-identifications/{id}/file  or
//            /api/disbursements/{id}/file (proof of payment)  or  /api/payments/{id}/file (receipt)  (field "file")
//   view:    GET  the same address, with the login token, then show the bytes through an object URL

const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? ''

/** which record a file belongs to: an applicant document (ID scan, photo...), a NIDA/TIN identification,
 *  a loan contract (its signed copy; id is the contract id, view only), a disbursement (its proof of payment)
 *  or a repayment (its receipt) */
export type StoredFile = { kind: 'document' | 'identification' | 'contract' | 'disbursement' | 'payment'; id: number }

const FILE_PATHS: Record<Exclude<StoredFile['kind'], 'contract'>, string> = {
  document: 'applicant-documents',
  identification: 'applicant-identifications',
  disbursement: 'disbursements',
  payment: 'payments',
}

const fileAddress = ({ kind, id }: StoredFile) =>
  kind === 'contract'
    ? // the latest signed copy, stored in the database (contract_document.file_data)
      `${BASE_URL}/api/loan-origination/contracts/${id}/document`
    : `${BASE_URL}/api/${FILE_PATHS[kind]}/${id}/file`

const authHeader = (): Record<string, string> => {
  const token = tokenStore.get()
  return token ? { Authorization: `Bearer ${token}` } : {}
}

// sends the file to its record; the server stores it under a timestamped name and updates the record's path
export async function uploadStoredFile(target: StoredFile, file: File): Promise<void> {
  const form = new FormData()
  form.append('file', file)
  // no Content-Type header: the browser adds the multipart boundary itself
  const res = await fetch(fileAddress(target), { method: 'POST', headers: authHeader(), body: form })
  if (!res.ok) {
    let message = 'The file could not be uploaded. Please try again.'
    try {
      const body: unknown = await res.json()
      if (body && typeof body === 'object' && 'message' in body && typeof body.message === 'string') {
        message = body.message
      }
    } catch {
      // not JSON, keep the default message
    }
    throw new ApiError(message, res.status)
  }
}

export type StoredFileView = {
  /** a temporary address for the bytes, usable in <img>, <iframe> and links; null while loading or when missing */
  url: string | null
  /** the type the server sent, e.g. image/png or application/pdf */
  mimeType: string
  loading: boolean
  /** true when the record has no stored file yet (404) or it could not be loaded */
  missing: boolean
}

// loads a stored file with the login token and gives back a temporary address; released when it changes or closes
export function useStoredFile(target: StoredFile | null): StoredFileView {
  const key = target ? `${target.kind}-${target.id}` : ''
  const [view, setView] = useState<StoredFileView & { key: string }>({
    key: '',
    url: null,
    mimeType: '',
    loading: false,
    missing: false,
  })

  // a new target starts loading straight away (no flash of the previous file)
  if (view.key !== key) {
    setView({ key, url: null, mimeType: '', loading: !!target, missing: false })
  }

  useEffect(() => {
    if (!target) return
    let objectUrl: string | null = null
    let cancelled = false
    fetch(fileAddress(target), { headers: authHeader() })
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status))
        const blob = await res.blob()
        if (cancelled) return
        objectUrl = URL.createObjectURL(blob)
        setView({ key, url: objectUrl, mimeType: blob.type, loading: false, missing: false })
      })
      .catch(() => {
        if (!cancelled) setView({ key, url: null, mimeType: '', loading: false, missing: true })
      })
    return () => {
      cancelled = true
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
    // the key captures the target
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  return { url: view.url, mimeType: view.mimeType, loading: view.loading, missing: view.missing }
}
