/**
 * ==========================================================================================
 *  STORED FILES: uploads files to their record and loads them back with the login token
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link fileAddress}: works out the server address for a record's file
 *   2. {@link uploadStoredFile}: sends a picked file to its record
 *   3. {@link useStoredFile}: loads a stored file (a scan, proof of payment or receipt PDF) and gives back a temporary address to show it
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useEffect, useState } from 'react'
import { ApiError } from './client'
import { tokenStore } from './token'

// Stored files (API: "Uploading files (multipart)" and "Viewing stored files").
// The path saved on a record (e.g. /uploads/1796…-scan.png) is only a storage reference, never a link:
//   upload:  POST /api/applicant-documents/{id}/file, /api/applicant-identifications/{id}/file  or
//            /api/disbursements/{id}/file (proof of payment)  or  /api/payments/{id}/file (receipt)  (field "file")
//   view:    GET  the same address, with the login token, then show the bytes through an object URL

// #region Addresses

/** The backend address (empty in development, the proxy is used). */
const BASE_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? ''

/** which record a file belongs to: an applicant document (ID scan, photo...), a NIDA/TIN identification,
 *  a loan contract (its signed copy; id is the contract id, view only), a disbursement (its proof of payment)
 *  a repayment (its proof of payment), a repayment's receipt PDF (made by the server; id is the payment id, view only)
 *  a staff member's signature image (id is the user id) or the company logo (id is the company profile id) */
export type StoredFile = {
  kind: 'document' | 'identification' | 'contract' | 'disbursement' | 'payment' | 'receipt' | 'signature' | 'logo'
  id: number
  /** bump it to load the file again after it was replaced */
  rev?: number
}

/** The record folder each uploadable file lives under. */
const FILE_PATHS: Record<Exclude<StoredFile['kind'], 'contract' | 'receipt' | 'signature' | 'logo'>, string> = {
  document: 'applicant-documents',
  identification: 'applicant-identifications',
  disbursement: 'disbursements',
  payment: 'payments',
}

/** The server address of a record's file. */
const fileAddress = ({ kind, id }: StoredFile) =>
  kind === 'contract'
    ? // the latest signed copy, stored in the database (contract_document.file_data)
      `${BASE_URL}/api/loan-origination/contracts/${id}/document`
    : kind === 'receipt'
      ? // the payment receipt PDF the server generated (or the one uploaded in its place)
        `${BASE_URL}/api/payments/${id}/receipt`
      : kind === 'signature'
        ? // POST, GET and DELETE all use this address (Admin only)
          `${BASE_URL}/api/users/${id}/signature`
        : kind === 'logo'
          ? // POST, GET and DELETE all use this address; receipts and contracts embed it
            `${BASE_URL}/api/company-profiles/${id}/logo`
          : `${BASE_URL}/api/${FILE_PATHS[kind]}/${id}/file`

/** The login token header. */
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

/** What a loaded file gives back. */
export type StoredFileView = {
  /** a temporary address for the bytes, usable in <img>, <iframe> and links; null while loading or when missing */
  url: string | null
  /** the type the server sent, e.g. image/png or application/pdf */
  mimeType: string
  loading: boolean
  /** true when the record has no stored file yet (404) or it could not be loaded */
  missing: boolean
}

/** loads a stored file with the login token and gives back a temporary address; released when it changes or closes */
export function useStoredFile(target: StoredFile | null): StoredFileView {
  const key = target ? `${target.kind}-${target.id}-${target.rev ?? 0}` : ''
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

// #endregion
