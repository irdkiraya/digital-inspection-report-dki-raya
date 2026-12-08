import { supabase } from '../supabase'

const PRIORITY_DURATION_MAP = {
  1: '1 bulan ke depan, maksimal 2 bulan',
  2: '3 bulan ke depan, maksimal 5 bulan',
  3: '6 bulan ke depan, maksimal 8 bulan'
}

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

/**
 * Hanya menyusun email Kepala Bengkel jika SA menginput OVI dan sudah masuk periode H-7.
 * Jika tidak ada OVI atau belum H-7, mengembalikan null (email tidak dikirim).
 */
export function buildKabengH7EmailPayload(
  record = {},
  oviData = null,
  todayStr = new Date().toISOString().slice(0, 10)
) {
  if (!oviData) {
    return null
  }

  const h7Date = String(oviData.tanggal_reminder_h7 || '').slice(0, 10)
  const isDueH7 = h7Date ? h7Date <= todayStr : true
  if (!isDueH7) {
    return null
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

  const subject = `Reminder H-7 Inspection Report - ${polisi} (${namaCustomer})`
  const body = [
    'Kepada Yth. Kepala Bengkel,',
    '',
    `Sehubungan dengan telah masuknya periode H-7 untuk unit ${polisi} atas nama ${namaCustomer}, kami lampirkan kembali dokumen Inspection Report beserta rincian estimasi biaya. Mohon dikoordinasikan ke bagian terkait.`
  ].join('\n')

  return {
    toRole: 'kabeng',
    polisi,
    namaCustomer,
    subject,
    body
  }
}

export async function sendKabengH7EmailIfEligible(record = {}, oviData = null) {
  if (!oviData) {
    return { sent: false, reason: 'OVI belum diinput' }
  }

  const payload = buildKabengH7EmailPayload(record, oviData)
  if (!payload) {
    return {
      sent: false,
      reason: 'Belum memasuki periode H-7 atau data unit/customer belum lengkap'
    }
  }

  try {
    const { error } = await supabase.functions.invoke('send-ovi-h7-email', {
      body: payload
    })
    if (error) {
      return { sent: false, reason: error.message, payload }
    }
    return { sent: true, payload }
  } catch (err) {
    return { sent: false, reason: err?.message || 'Gagal memanggil fungsi email', payload }
  }
}