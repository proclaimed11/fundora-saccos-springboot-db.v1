import { AppIcon } from '../../components/appIcon'
import { useState } from 'react'
import { Alert, Button, FileInput, Modal, Text } from '@mantine/core'

/* ---------- simple confirm dialog (generate, send, create loan) ---------- */

type ConfirmProps = {
  opened: boolean
  title: string
  message: string
  confirmLabel: string
  /** red confirm button, for actions that delete something */
  danger?: boolean
  /** spinner on the confirm button while the request runs */
  loading?: boolean
  onClose: () => void
  onConfirm: () => void
}

export function ContractConfirmDialog({
  opened,
  title,
  message,
  confirmLabel,
  danger = false,
  loading = false,
  onClose,
  onConfirm,
}: ConfirmProps) {
  return (
    <Modal opened={opened} onClose={onClose} title={title} centered>
      <div className="space-y-4">
        <Text size="sm">{message}</Text>
        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" onClick={onClose} disabled={loading}>
            Cancel
          </Button>
          <Button size="xs" color={danger ? 'red' : undefined} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/* ---------- upload the signed copy ---------- */

type SignedProps = {
  opened: boolean
  contractNo: string
  onClose: () => void
  /** resolves to false when the upload failed, so the window stays open with the file still chosen */
  onUploaded: (file: File) => Promise<boolean>
  /** spinner on the upload button while the file goes up */
  uploading?: boolean
}

export function SignedContractDialog({ opened, contractNo, onClose, onUploaded, uploading = false }: SignedProps) {
  const [file, setFile] = useState<File | null>(null)
  const [error, setError] = useState<string>()

  const close = () => {
    setFile(null)
    setError(undefined)
    onClose()
  }

  const upload = async () => {
    if (!file) {
      setError('Choose the signed contract to upload')
      return
    }
    // the page calls POST /api/loan-origination/contracts/{contractId}/sign; close only when it went through
    if (await onUploaded(file)) close()
  }

  return (
    <Modal opened={opened} onClose={close} title="Upload signed contract" centered>
      <div className="space-y-4">
        <Text size="sm">
          Upload the copy the borrower printed, signed and returned for contract{' '}
          <span className="font-medium">{contractNo}</span>.
        </Text>

        <FileInput
          label="Signed contract"
          placeholder="Upload PDF or image"
          size="sm"
          accept="application/pdf,image/*"
          clearable
          leftSection={<AppIcon name="upload" />}
          value={file}
          onChange={(f) => {
            setFile(f)
            setError(undefined)
          }}
          error={error}
        />

        <Alert color="blue" variant="light" icon={<AppIcon name="info" />}>
          <Text size="sm">
            The contract will be marked as signed and the loan is created straight away, ready for
            disbursement.
          </Text>
        </Alert>

        <div className="flex justify-end gap-2">
          <Button size="xs" variant="default" onClick={close} disabled={uploading}>
            Cancel
          </Button>
          <Button
            size="xs"
            leftSection={<AppIcon name="upload" />}
            loading={uploading}
            onClick={() => void upload()}
          >
            Upload
          </Button>
        </div>
      </div>
    </Modal>
  )
}