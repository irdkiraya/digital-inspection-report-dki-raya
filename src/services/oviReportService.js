import { supabase } from '../supabase'

const PRIORITY_DURATION_MAP = {
  1: '1 bulan ke depan, maksimal 2 bulan',
  2: '3 bulan ke depan, maksimal 5 bulan',
  3: '6 bulan ke depan, maksimal 8 bulan'
}

export const OVI_BRANCH_CONFIG = {
  citra: {
    sender: 'OVI Citraraya <ircitraraya@gmail.com>',
    recipients: ['panji.suhardiman@dso.astra.co.id']
  },
  serang: {
    sender: 'OVI Serang <irserang@gmail.com>',
    recipients: ['bejo.margono@dso.astra.co.id']
  }
}

export const OVI_SENDER_BY_BRANCH = {
  citra: OVI_BRANCH_CONFIG.citra.sender,
  serang: OVI_BRANCH_CONFIG.serang.sender,
  default: OVI_BRANCH_CONFIG.citra.sender
}

export const KABENG_EMAIL_RECIPIENTS_BY_BRANCH = {
  citra: OVI_BRANCH_CONFIG.citra.recipients,
  serang: OVI_BRANCH_CONFIG.serang.recipients,
  default: OVI_BRANCH_CONFIG.citra.recipients
}

export const KABENG_EMAIL_RECIPIENTS = [
  'panji.suhardiman@dso.astra.co.id',
  'bejo.margono@dso.astra.co.id'
]

export function getActiveProfileSafe() {
  try {
    return JSON.parse(localStorage.getItem('active_profile')) || null
  } catch {
    return null
  }
}

export function normalizePriorityLabel(prioritas) {
  if (prioritas === null || prioritas === undefined || prioritas === '') return ''
  const str = String(prioritas).trim()
  const numMatch = str.match(/\d+/)
  if (numMatch) {
    return `Prioritas ${numMatch[0]}`
  }
  return str
}

export function getPriorityDurationText(prioritas) {
  const numMatch = String(prioritas || '').match(/\d+/)
  const prioNum = numMatch ? Number(numMatch[0]) : null
  return prioNum && PRIORITY_DURATION_MAP[prioNum]
    ? PRIORITY_DURATION_MAP[prioNum]
    : '1 bulan ke depan, maksimal 2 bulan'
}

export function resolveOviBranchKey(record = {}, oviData = null) {
  const profile = getActiveProfileSafe()
  const branchText = [
    record.id_profile,
    record.cabang,
    record.branch,
    oviData?.id_profile,
    oviData?.cabang,
    oviData?.branch,
    profile?.id_profile,
    profile?.cabang,
    profile?.branch,
    profile?.email,
    profile?.nama
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()

  if (branchText.includes('serang') || branchText.includes('irserang')) {
    return 'serang'
  }
  if (
    branchText.includes('citra') ||
    branchText.includes('ircitra') ||
    branchText.includes('ircitraraya')
  ) {
    return 'citra'
  }
  return 'citra'
}

export function resolveOviSenderByContext(record = {}, oviData = null) {
  const branchKey = resolveOviBranchKey(record, oviData)
  return OVI_SENDER_BY_BRANCH[branchKey] || OVI_SENDER_BY_BRANCH.default
}

export function resolveKabengRecipientsByContext(record = {}, oviData = null) {
  const branchKey = resolveOviBranchKey(record, oviData)
  return (
    KABENG_EMAIL_RECIPIENTS_BY_BRANCH[branchKey] ||
    KABENG_EMAIL_RECIPIENTS_BY_BRANCH.default
  )
}

function readLocalOviAllProfiles() {
  const results = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith('ovi_remappings_')) {
        const parsed = JSON.parse(localStorage.getItem(key) || '[]')
        if (Array.isArray(parsed)) {
          results.push(...parsed)
        }
      }
    }
  } catch (err) {
    console.warn('Gagal membaca data OVI lokal:', err)
  }
  return results
}

export async function findOviMappingForRecord(record = {}) {
  const polisiClean = String(record.polisi || record.no_polisi || '')
    .trim()
    .toUpperCase()
  const inspectionId = record.id ? String(record.id) : ''

  if (!polisiClean && !inspectionId) return null

  try {
    let query = supabase
      .from('ovi_remappings')
      .select('*')
      .order('created_at', { ascending: false })

    if (polisiClean) {
      query = query.ilike('no_polisi', polisiClean)
    } else {
      query = query.eq('inspection_id', inspectionId)
    }

    const { data, error } = await query.limit(5)
    if (!error && Array.isArray(data) && data.length > 0) {
      const exactMatch =
        (inspectionId && data.find((d) => String(d.inspection_id) === inspectionId)) || data[0]
      return exactMatch
    }
  } catch (err) {
    console.warn('Fallback pencarian OVI ke lokal:', err)
  }

  const localItems = readLocalOviAllProfiles()
  if (!localItems.length) return null

  const byInspection = inspectionId
    ? localItems.find((item) => String(item.inspection_id) === inspectionId)
    : null
  if (byInspection) return byInspection

  const byPolisi = polisiClean
    ? localItems.find(
        (item) => String(item.no_polisi || '').trim().toUpperCase() === polisiClean
      )
    : null

  return byPolisi || null
}

/**
 * Hanya mengembalikan teks rekomendasi prioritas jika SA menginput OVI.
 * Jika tidak ada OVI, mengembalikan '' agar hasil PDF tetap memakai format lama.
 */
export function buildPdfOviFooterNote(record = {}, oviData = null) {
  if (!oviData) {
    return ''
  }

  const polisi = String(record.polisi || record.no_polisi || oviData.no_polisi || '')
    .trim()
    .toUpperCase()
  const prioritasLabel = normalizePriorityLabel(oviData.prioritas)
  if (!polisi || !prioritasLabel) {
    return ''
  }

  const durasiText = getPriorityDurationText(oviData.prioritas)

  return `Agar perjalanan tetap aman dan nyaman, komponen ${polisi} (${prioritasLabel}) sebaiknya diganti ${durasiText}.`
}

function formatRupiahSafe(val) {
  const num = Number(val || 0)
  return 'Rp ' + (Number.isFinite(num) ? num : 0).toLocaleString('id-ID')
}

/**
 * Menyusun payload email Kepala Bengkel sesuai cabang.
 * - Jika requireH7 = true, hanya dikirim saat sudah masuk periode H-7.
 * - Jika requireH7 = false, dikirim langsung saat SA menyimpan data OVI.
 */
export function buildKabengH7EmailPayload(
  record = {},
  oviData = null,
  todayStr = new Date().toISOString().slice(0, 10),
  {
    requireH7 = true,
    recipients = null,
    sender = ''
  } = {}
) {
  if (!oviData) {
    return null
  }

  if (requireH7) {
    const h7Date = String(oviData.tanggal_reminder_h7 || '').slice(0, 10)
    const isDueH7 = h7Date ? h7Date <= todayStr : true
    if (!isDueH7) {
      return null
    }
  }

  const polisi = String(record.polisi || record.no_polisi || oviData.no_polisi || '')
    .trim()
    .toUpperCase()
  const namaCustomer = String(
    record.nama || record.nama_customer || oviData.nama_customer || ''
  ).trim()

  if (!polisi || !namaCustomer) {
    return null
  }

  const branchKey = resolveOviBranchKey(record, oviData)
  const resolvedSender = sender || resolveOviSenderByContext(record, oviData)
  const resolvedRecipients =
    Array.isArray(recipients) && recipients.length > 0
      ? recipients
      : resolveKabengRecipientsByContext(record, oviData)

  const jasaText =
    Array.isArray(oviData.jasa_list) && oviData.jasa_list.length
      ? oviData.jasa_list.join('\n')
      : String(oviData.jasa || '').trim()

  const nominalFormatted = formatRupiahSafe(oviData.nominal ?? record.total ?? 0)
  const prioritasLabel = normalizePriorityLabel(oviData.prioritas) || '-'
  const tanggalInspeksi = oviData.tanggal_inspeksi || record.tanggal || '-'
  const tanggalJatuhTempo = oviData.tanggal_jatuh_tempo || '-'
  const tanggalH7 = oviData.tanggal_reminder_h7 || '-'

  const subject = requireH7
    ? `Reminder H-7 Inspection Report - ${polisi} (${namaCustomer})`
    : `Laporan OVI - ${polisi} (${namaCustomer})`

  const body =
    oviData.email_kabeng_body && !requireH7
      ? oviData.email_kabeng_body
      : [
          'Kepada Yth. Kepala Bengkel,',
          '',
          requireH7
            ? `Sehubungan dengan telah masuknya periode H-7 untuk unit ${polisi} atas nama ${namaCustomer}, kami lampirkan kembali dokumen Inspection Report beserta rincian estimasi biaya. Mohon dikoordinasikan ke bagian terkait.`
            : `Berikut kami sampaikan informasi data OVI untuk unit ${polisi} atas nama ${namaCustomer}. Mohon dikoordinasikan ke bagian terkait.`,
          '',
          'Rincian Data OVI & Estimasi:',
          `- No. Polisi: ${polisi}`,
          `- Nama Customer: ${namaCustomer}`,
          `- Tanggal Pemeriksaan IR: ${tanggalInspeksi}`,
          `- Prioritas: ${prioritasLabel}`,
          `- Tanggal Reminder H-7: ${tanggalH7}`,
          `- Target Penggantian: ${tanggalJatuhTempo}`,
          `- Jasa (Urutan IR):\n${jasaText || '-'}`,
          `- Estimasi Nominal: ${nominalFormatted}`
        ].join('\n')

  return {
    id: oviData.id || null,
    branch: branchKey,
    cabang: branchKey,
    from: resolvedSender,
    id_profile: oviData.id_profile || record.id_profile || null,
    toRole: 'kabeng',
    to: resolvedRecipients,
    recipients: resolvedRecipients,
    polisi,
    namaCustomer,
    subject,
    body
  }
}

export async function sendKabengH7EmailIfEligible(
  record = {},
  oviData = null,
  options = {}
) {
  if (!oviData) {
    return { sent: false, reason: 'OVI belum diinput' }
  }

  const payload = buildKabengH7EmailPayload(
    record,
    oviData,
    new Date().toISOString().slice(0, 10),
    options
  )

  if (!payload) {
    return {
      sent: false,
      reason: 'Belum memasuki periode H-7 atau data unit/customer belum lengkap'
    }
  }

  try {
    const { data, error } = await supabase.functions.invoke('send-ovi-h7-email', {
      body: payload
    })
    if (error) {
      return { sent: false, reason: error.message, payload }
    }
    return { sent: true, data, payload }
  } catch (err) {
    return {
      sent: false,
      reason: err?.message || 'Gagal memanggil fungsi email',
      payload
    }
  }
}