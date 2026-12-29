/**
 * ==========================================================================================
 *  KYC REVIEW PAGE: applicants waiting for a KYC decision
 * ==========================================================================================
 *
 * How it works, start to end (Ctrl+Click a name to jump to its code):
 * ------------------------------------------------------------------------
 *   1. {@link KycReview}: loads the applicants waiting for KYC and lists them
 *   2. Each row opens the KYC decision dialog to approve or reject
 */

// ==========================================================================================
//  CODE STARTS HERE
// ==========================================================================================

import { AppIcon } from '../../components/appIcon'
import { TableTotals, type TableTotal } from '../../components/tableTotals'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import dayjs from 'dayjs'
import { ActionIcon, Badge, Text, Tooltip } from '@mantine/core'
import { DashboardLayout } from '../../components/layout/dashboardLayout'
import { CustomTable, type CustomTableColumn } from '../../components/customTable/customTable'
import type { Applicant } from './applicantsData'
import { PageState } from '../../components/pageState'
import { KycDecisionDialog } from './applicantKYCDecisionDialog'
import { usePageAccess } from '../auth/usePageAccess'
import { useAllIdentifications, useApplicants, usePendingKycSince } from '../../api/applicants'
import { useAllApplicantDocuments } from '../../api/applicantRecords'
import { isImage } from './documentDialogs'

// #region Settings

/** One applicant waiting for KYC. */
type Row = Applicant & {
  nida: string
  /** null when there is no NIDA row on file */
  nidaVerified: boolean | null
  /** the files on record: the NIDA/TIN scans plus the applicant documents */
  docs: { name: string; fileName: string }[]
  /** the day the applicant reached Pending KYC, the registration day until the history has loaded */
  since: string
  waiting: number
}

/** The New or Returning filter choices. */
const typeOptions = [
  { value: 'true', label: 'Returning' },
  { value: 'false', label: 'New' },
]

/** The KYC Review page. */
export function KycReview() {
  const navigate = useNavigate()
  const [reviewing, setReviewing] = useState<Row | null>(null)
  const { canApprove } = usePageAccess('applicants', 'kyc-review')

  // GET /api/applicants, the queue is the ones still waiting for a KYC decision
  const { data: all = [], isLoading, error, refetch } = useApplicants()
  // GET /api/applicant-identifications and /api/applicant-documents
  const { data: identifications = [] } = useAllIdentifications()
  const { data: documents = [] } = useAllApplicantDocuments()

  const pending = all.filter((a) => a.status === 'PENDING_KYC')
  // GET /api/applicant-status-historys/applicant/{id} for each one, the day the code was verified
  const pendingSince = usePendingKycSince(pending.map((a) => a.id))

  const rows: Row[] = pending.map((a) => {
    const ids = identifications.filter((i) => i.applicantId === a.id)
    const nida = ids.find((i) => i.type === 'NIDA')
    const fileOf = (path: string) => path.split('/').pop() ?? path
    const docs = [
      ...ids.filter((i) => i.documentPath).map((i) => ({ name: i.type, fileName: fileOf(i.documentPath as string) })),
      ...documents.filter((d) => d.applicantId === a.id).map((d) => ({ name: d.type, fileName: d.fileName })),
    ]
    const since = pendingSince[a.id] ?? a.registered
    return {
      ...a,
      nida: nida?.number || '—',
      nidaVerified: nida ? nida.verified : null,
      docs,
      since,
      waiting: dayjs().startOf('day').diff(dayjs(since), 'day'),
    }
  })

  // the key figures beside the tabs (they replace the stat cards); counts the tabs already show are left out
  const totals: TableTotal[] = [
    { label: 'Awaiting review', value: rows.length, tone: 'pending' },
    { label: 'Waiting over 7 days', value: rows.filter((r) => r.waiting > 7).length, tone: 'bad' },
  ]

  // one value per cell: each detail has its own column instead of a second line under another value
  const columns: CustomTableColumn<Row>[] = [
    {
      accessor: 'applicantNo',
      header: 'Applicant No.',
    },
    {
      accessor: 'name',
      header: 'Applicant',
    },
    // waiting time, NIDA status and type come early, so they are in view without scrolling sideways
    {
      accessor: 'waiting',
      header: 'Waiting',
      render: (a) => (
        <Text size="sm" c={a.waiting > 7 ? 'red' : undefined} fw={a.waiting > 7 ? 600 : 400}>
          {a.waiting} {a.waiting === 1 ? 'day' : 'days'}
        </Text>
      ),
      exportValue: (a) => `${a.waiting} days`,
    },
    {
      accessor: 'nidaVerified',
      header: 'NIDA status',
      render: (a) =>
        a.nidaVerified === null ? (
          '—'
        ) : (
          <Badge variant="light" color={a.nidaVerified ? 'green' : 'gray'} radius="sm" size="sm">
            {a.nidaVerified ? 'Verified' : 'Not verified'}
          </Badge>
        ),
      exportValue: (a) => (a.nidaVerified === null ? '' : a.nidaVerified ? 'Verified' : 'Not verified'),
    },
    {
      accessor: 'isReturning',
      header: 'Type',
      render: (a) => (
        <Badge variant="light" color={a.isReturning ? 'brand' : 'gray'} radius="sm" size="sm">
          {a.isReturning ? 'Returning' : 'New'}
        </Badge>
      ),
      exportValue: (a) => (a.isReturning ? 'Returning' : 'New'),
    },
    {
      accessor: 'nida',
      header: 'NIDA number',
    },
    {
      accessor: 'phone',
      header: 'Documents',
      sortable: false,
      render: (a) =>
        a.docs.length === 0 ? (
          <span className="text-xs text-red-500">None on file</span>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-600">
            {a.docs.map((d, i) => (
              <span key={`${d.name}-${i}`} className="whitespace-nowrap">
                <AppIcon name={isImage(d.fileName) ? 'file-image' : 'file-text'} className="mr-1 text-gray-400" />
                {d.name}
              </span>
            ))}
          </div>
        ),
      exportValue: (a) => a.docs.map((d) => d.name).join(', ') || 'None',
    },
    { accessor: 'registered', header: 'Registered', type: 'date' },
    {
      accessor: 'id',
      header: 'Action',
      sortable: false,
      align: 'center',
      width: 80,
      // a compact icon button with a tooltip, centred in its own narrow column
      render: (a) =>
        canApprove ? (
          <Tooltip label="Review KYC" withArrow openDelay={200}>
            <ActionIcon
              // just the icon: no box at rest, a faint tint only while hovered
              variant="subtle"
              color="brand"
              size="xl"
              radius="md"
              aria-label={`Review KYC for ${a.name}`}
              onClick={(e) => {
                e.stopPropagation()
                setReviewing(a)
              }}
            >
              <AppIcon name="contact-round" size={22} strokeWidth={1.75} />
            </ActionIcon>
          </Tooltip>
        ) : (
          <Tooltip label="You can view, but not decide, KYC" withArrow openDelay={200}>
            <span className="inline-flex text-gray-300" aria-label="View only">
              <AppIcon name="lock-keyhole" size={15} />
            </span>
          </Tooltip>
        ),
      exportValue: () => '',
    },
  ]

  return (
    <DashboardLayout
      title="KYC Review"
      subtitle="Applicants waiting for a KYC decision"
      breadcrumbs={[
        { label: 'Home', to: '/' },
        { label: 'Applicants', to: '/applicants' },
        { label: 'KYC Review' },
      ]}
    >

      <PageState loading={isLoading} error={error?.message ?? null} onRetry={() => void refetch()}>

      <div className="rounded-md bg-white p-4 shadow-[0_10px_30px_rgba(76,87,125,0.12)]">
        <div className="mb-3">
          <TableTotals items={totals} />
        </div>
        <CustomTable<Row>
          size="md"
          data={rows}
          columns={columns}
          searchInput
          searchPlaceholder="Search applicant"
          searchKeys={['name', 'applicantNo', 'nida']}
          filters={{ isReturning: typeOptions, registered: 'date' }}
          defaultSort={{ accessor: 'waiting', direction: 'desc' }}
          onRowClick={(row) => navigate(`/applicants/${row.id}`)}
          exportCsv
          exportFileName="kyc-review"
          print
          printTitle="KYC review queue"
          noRecordText="No applicants are waiting for KYC review"
        />
      </div>
      </PageState>

      <KycDecisionDialog applicant={reviewing} onClose={() => setReviewing(null)} />
    </DashboardLayout>
  )
}

// #endregion
