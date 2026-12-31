/**
 * ==========================================================================================
 *  GUARANTOR CODE DIALOG: verifies a guarantor with the 6-digit code emailed to them
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link GuarantorCodeDialog}: opens for one guarantee (one guarantor on one application)
 *   2. Send code: emails the code ({@link sendGuaranteeCode}); a new one can be sent after {@link RESEND_SECONDS}
 *   3. Verify: checks the code the guarantor read out ({@link checkGuaranteeCode}); success marks them VERIFIED
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { Alert, Button, Checkbox, Group, Modal, Text, TextInput } from '@mantine/core'
import { AppIcon } from '../../components/appIcon'
import { checkGuaranteeCode, sendGuaranteeCode } from '../../api/securities'
import type { Guaranteed } from './securitiesData'

// #region Rules

/** The API's rules (v5): a code lasts 5 minutes. */
const VALID_MS = 5 * 60 * 1000
/** Seconds before a new code can be sent. */
const RESEND_SECONDS = 60

/** Seconds as m:ss. */
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

// #endregion

// #region Dialog

/** What the dialog needs. */
type Props = {
  /** the guarantee being verified; null keeps the dialog closed */
  item: Guaranteed | null
  /** the guarantor's name, for the title line */
  name: string
  /** the signed-in user, saved as who verified */
  userId: number | null
  onClose: () => void
  /** called after the code was accepted */
  onVerified: (item: Guaranteed) => void
}

/** Sends and checks a guarantor's email code (give it key={item.key} so each guarantee starts fresh). */
export function GuarantorCodeDialog({ item, name, userId, onClose, onVerified }: Props) {
  const [sentAt, setSentAt] = useState<number | null>(null)
  const [now, setNow] = useState(() => Date.now())
  const [code, setCode] = useState('')
  const [checked, setChecked] = useState(false)
  const [busy, setBusy] = useState<'send' | 'verify' | null>(null)
  const [message, setMessage] = useState<{ text: string; ok: boolean } | null>(null)

  // ticks every second during the resend wait
  useEffect(() => {
    if (sentAt === null) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [sentAt])

  const resendIn = sentAt === null ? 0 : Math.max(0, RESEND_SECONDS - Math.floor((now - sentAt) / 1000))
  const hasEmail = /^\S+@\S+\.\S+$/.test(item?.email ?? '')

  const close = () => {
    if (busy) return
    onClose()
  }

  const act = async (kind: 'send' | 'verify') => {
    if (!item || busy) return
    setBusy(kind)
    setMessage(null)
    try {
      if (kind === 'send') {
        await sendGuaranteeCode(item)
        const at = Date.now()
        setSentAt(at)
        setNow(at)
        setCode('')
        setMessage({ text: `Code sent to ${item.email}.`, ok: true })
      } else {
        if (userId === null) throw new Error('Your user could not be read. Log out and back in, then try again.')
        await checkGuaranteeCode(item, code, userId)
        onVerified(item)
      }
    } catch (err) {
      setMessage({ text: err instanceof Error ? err.message : 'Something went wrong. Please try again.', ok: false })
    } finally {
      setBusy(null)
    }
  }

  return (
    <Modal opened={item !== null} onClose={close} title="Verify guarantor" centered>
      {item && (
        <div className="space-y-4">
          <Text size="sm" c="dimmed">
            {name} for {item.borrower} · {item.applicationNo}
          </Text>

          {!hasEmail ? (
            <Alert color="yellow" variant="light" icon={<AppIcon name="triangle-alert" />}>
              <Text size="sm">
                This guarantor has no email address, so no code can be sent. Add their email on the application first.
              </Text>
            </Alert>
          ) : (
            <Text size="xs" c="dimmed">
              The guarantor confirms by reading back the 6-digit code emailed to {item.email}. It stays valid for 5
              minutes.
            </Text>
          )}

          <Checkbox
            label="I checked this guarantor's existing debts and guarantees"
            checked={checked}
            onChange={(e) => setChecked(e.currentTarget.checked)}
          />

          <Group gap="xs" align="flex-end">
            <TextInput
              label="6-digit code"
              placeholder="000000"
              size="sm"
              w={170}
              maxLength={6}
              inputMode="numeric"
              disabled={sentAt === null || busy !== null}
              styles={{ input: { letterSpacing: 6, textAlign: 'center' } }}
              value={code}
              onChange={(e) => setCode(e.currentTarget.value.replace(/\D/g, ''))}
            />
            <Button
              size="sm"
              variant={sentAt === null ? 'light' : 'subtle'}
              color={sentAt === null ? 'brand' : 'gray'}
              leftSection={<AppIcon name="mail" />}
              loading={busy === 'send'}
              disabled={!hasEmail || resendIn > 0 || busy === 'verify'}
              onClick={() => void act('send')}
            >
              {sentAt === null ? 'Send code' : resendIn > 0 ? `Resend in ${mmss(resendIn)}` : 'Resend code'}
            </Button>
          </Group>

          <Text size="xs" c={message && !message.ok ? 'red' : 'dimmed'}>
            {message
              ? message.text
              : sentAt !== null
                ? `Valid until ${dayjs(sentAt + VALID_MS).format('D MMM, HH:mm')}.`
                : 'Send the code, then type in the code the guarantor reads back to you.'}
          </Text>

          <div className="flex justify-end gap-2">
            <Button size="xs" variant="default" disabled={busy !== null} onClick={close}>
              Cancel
            </Button>
            <Button
              size="xs"
              leftSection={<AppIcon name="check" />}
              loading={busy === 'verify'}
              disabled={code.length !== 6 || !checked || busy === 'send'}
              onClick={() => void act('verify')}
            >
              Verify
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}

// #endregion
