<script setup>
import { ref, reactive, computed, watch, onMounted } from 'vue'
import { supabase } from '../supabase'
import { sampleData } from '../data'
import { sendKabengH7EmailIfEligible } from '../services/oviReportService'

const props = defineProps({
  rows: {
    type: Array,
    default: () => []
  }
})

const MAX_RENCANA = 5
const activeTab = ref('mapping') // 'mapping' | 'recap'
const filterPriority = ref('ALL')
const searchQuery = ref('')
const statusMsg = ref({ text: '', type: '' })
const oviItems = ref([])
const inspectionSources = ref([])
const matchedIrInfo = ref('')
const nominalInputText = ref('Rp 0')
const isSaving = ref(false)
const deletingId = ref('')

const PRIORITY_CONFIG = {
  1: {
    label: 'Prioritas 1',
    rangeText: '1–2 Bulan',
    defaultMonths: 2,
    badgeClass: 'bg-rose-100 text-rose-700 border-rose-200'
  },
  2: {
    label: 'Prioritas 2',
    rangeText: '3–5 Bulan',
    defaultMonths: 4,
    badgeClass: 'bg-amber-100 text-amber-800 border-amber-200'
  },
  3: {
    label: 'Prioritas 3',
    rangeText: '6–8 Bulan',
    defaultMonths: 7,
    badgeClass: 'bg-sky-100 text-sky-700 border-sky-200'
  }
}

const getTodayStr = () => new Date().toISOString().slice(0, 10)

function createRencanaRow(rencana = '', prioritas = 1) {
  const p = Number(prioritas) || 1
  const cfg = PRIORITY_CONFIG[p] || PRIORITY_CONFIG[1]
  return {
    rencana: String(rencana || ''),
    prioritas: p,
    bulan_target: cfg.defaultMonths
  }
}

const form = reactive({
  inspection_id: '',
  tanggal_inspeksi: getTodayStr(),
  no_polisi: '',
  nama_customer: '',
  advisor: '',
  jasa: '',
  jasa_list: [],
  nominal: 0,
  prioritas: 1,
  bulan_target: 2,
  rencana_items: [createRencanaRow('', 1)]
})

function formatRupiah(val) {
  const num = Number(val || 0)
  return 'Rp ' + (Number.isFinite(num) ? num : 0).toLocaleString('id-ID')
}

function parseNumberFlexible(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0
  }
  if (!val) return 0
  const str = String(val).trim()
  if (/^\d+(\.\d+)?$/.test(str)) {
    return Math.round(Number(str))
  }
  const cleaned = str.replace(/rp/gi, '').replace(/[^\d,-]/g, '')
  if (/,\d{1,2}$/.test(cleaned)) {
    const beforeComma = cleaned.split(',')[0].replace(/\D/g, '')
    return Number(beforeComma || 0)
  }
  return Number(cleaned.replace(/\D/g, '') || 0)
}

function safeParseJson(val) {
  if (typeof val !== 'string') return val
  const trimmed = val.trim()
  if (
    (trimmed.startsWith('[') && trimmed.endsWith(']')) ||
    (trimmed.startsWith('{') && trimmed.endsWith('}'))
  ) {
    try {
      return JSON.parse(trimmed)
    } catch {
      return val
    }
  }
  return val
}

function extractRencanaFromIr(ir) {
  if (!ir || typeof ir !== 'object') return []

  const directList = safeParseJson(
    ir.rencana_list ?? ir.rencanaList ?? ir.rencana_kegiatan_list ?? ir.payload?.rencana_list
  )
  if (Array.isArray(directList)) {
    return directList
      .map((item) => {
        if (typeof item === 'string') return item.trim()
        if (item && typeof item === 'object') {
          return String(item.rencana ?? item.kegiatan ?? item.nama ?? item.text ?? '').trim()
        }
        return ''
      })
      .filter(Boolean)
      .slice(0, MAX_RENCANA)
  }

  const rawText =
    ir.rencana ??
    ir.rencana_kegiatan ??
    ir.rencanaKegiatan ??
    ir.ovi ??
    ir.payload?.rencana ??
    ir.payload?.rencana_kegiatan ??
    ''

  const parsedText = safeParseJson(rawText)
  if (Array.isArray(parsedText)) {
    return parsedText
      .map((x) => (typeof x === 'string' ? x.trim() : String(x?.rencana ?? x?.nama ?? '').trim()))
      .filter(Boolean)
      .slice(0, MAX_RENCANA)
  }

  const str = String(parsedText || '').trim()
  if (!str || str === '-') return []

  return str
    .split(/\s*\|\s*|\s*;\s*|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, MAX_RENCANA)
}

function syncPrimaryPriorityFromRows() {
  const first = form.rencana_items[0]
  if (!first) return
  const p = Number(first.prioritas) || 1
  const cfg = PRIORITY_CONFIG[p] || PRIORITY_CONFIG[1]
  first.bulan_target = cfg.defaultMonths
  form.prioritas = p
  form.bulan_target = cfg.defaultMonths
}

function addRencanaItem() {
  if (form.rencana_items.length >= MAX_RENCANA) return
  form.rencana_items.push(createRencanaRow('', 1))
}

function removeRencanaItem(idx) {
  if (form.rencana_items.length <= 1) return
  form.rencana_items.splice(idx, 1)
  syncPrimaryPriorityFromRows()
}

function onRowPriorityChange(rowItem, idx) {
  const p = Number(rowItem.prioritas) || 1
  const cfg = PRIORITY_CONFIG[p] || PRIORITY_CONFIG[1]
  rowItem.prioritas = p
  rowItem.bulan_target = cfg.defaultMonths
  if (idx === 0) {
    form.prioritas = p
    form.bulan_target = cfg.defaultMonths
  }
}

function normalizeItemsArray(rawVal) {
  const parsed = safeParseJson(rawVal)
  if (Array.isArray(parsed)) {
    return parsed
  }
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.items)) return parsed.items
    if (Array.isArray(parsed.jasa)) return parsed.jasa
    if (Array.isArray(parsed.detail)) return parsed.detail
    if (Array.isArray(parsed.temuan)) return parsed.temuan
  }
  return []
}

function pickItemServiceName(it) {
  if (!it) return ''
  if (typeof it === 'string') return it.trim()
  return String(
    it.jasa ??
      it.nama_jasa ??
      it.namaJasa ??
      it.jasa_sparepart ??
      it.jasaSparepart ??
      it.sparepart ??
      it.komponen ??
      it.pekerjaan ??
      it.temuan ??
      it.temuan_ir ??
      it.item ??
      it.nama ??
      it.name ??
      it.deskripsi ??
      it.keterangan ??
      ''
  ).trim()
}

function pickItemAmount(it) {
  if (!it || typeof it !== 'object') return 0
  const directTotal =
    it.total ??
    it.harga_total ??
    it.hargaTotal ??
    it.subtotal ??
    it.sub_total ??
    it.jumlah_harga ??
    it.nominal ??
    it.biaya ??
    it.estimasi ??
    it.estimasi_biaya
  if (directTotal !== undefined && directTotal !== null && directTotal !== '') {
    return parseNumberFlexible(directTotal)
  }
  const qtyRaw = it.qty ?? it.jumlah ?? 1
  const qty = parseNumberFlexible(qtyRaw) || 1
  const harga = parseNumberFlexible(
    it.harga ?? it.harga_satuan ?? it.hargaSatuan ?? it.tarif ?? it.price ?? 0
  )
  return qty * harga
}

function collectTextFromUnknown(rawVal) {
  const parsed = safeParseJson(rawVal)
  if (!parsed) return []
  if (Array.isArray(parsed)) {
    return parsed
      .map((x, i) => {
        const name = pickItemServiceName(x)
        if (!name) return ''
        const qty =
          typeof x === 'object' && x !== null
            ? parseNumberFlexible(x.qty ?? x.jumlah ?? 1)
            : 1
        return qty > 1 ? `${i + 1}. ${name} (${qty}x)` : `${i + 1}. ${name}`
      })
      .filter(Boolean)
  }
  if (typeof parsed === 'object') {
    const name = pickItemServiceName(parsed)
    return name ? [name] : []
  }
  const str = String(parsed).trim()
  if (!str || str === '-') return []
  return str
    .split(/\n|;/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function extractIrJasaAndNominal(ir) {
  const candidateArrays = [
    normalizeItemsArray(ir?.items),
    normalizeItemsArray(ir?.rincian),
    normalizeItemsArray(ir?.detail_items),
    normalizeItemsArray(ir?.detailItems),
    normalizeItemsArray(ir?.jasa_items),
    normalizeItemsArray(ir?.jasaItems),
    normalizeItemsArray(ir?.temuan_items),
    normalizeItemsArray(ir?.payload?.items),
    normalizeItemsArray(ir?.data?.items)
  ]

  const items = candidateArrays.find((arr) => arr.length > 0) || []

  const orderedJasa = items
    .map((it, idx) => {
      const label = pickItemServiceName(it)
      if (!label) return ''
      const qty =
        typeof it === 'object' && it !== null
          ? parseNumberFlexible(it.qty ?? it.jumlah ?? 1)
          : 1
      return qty > 1 ? `${idx + 1}. ${label} (${qty}x)` : `${idx + 1}. ${label}`
    })
    .filter(Boolean)

  let jasaText = orderedJasa.join(', ')

  if (!jasaText) {
    const fallbackCandidates = [
      ir?.jasa,
      ir?.nama_jasa,
      ir?.jasa_sparepart,
      ir?.komponen,
      ir?.pekerjaan,
      ir?.temuan,
      ir?.temuan_ir,
      ir?.keluhan,
      ir?.catatan,
      ir?.keterangan,
      ir?.payload?.jasa,
      ir?.data?.jasa
    ]

    for (const cand of fallbackCandidates) {
      const list = collectTextFromUnknown(cand)
      if (list.length > 0) {
        jasaText = list.join(', ')
        if (orderedJasa.length === 0) {
          orderedJasa.push(...list)
        }
        break
      }
    }
  }

  const sumFromItems = items.reduce((acc, it) => acc + pickItemAmount(it), 0)

  const headerNominal = parseNumberFlexible(
    ir?.nominal ??
      ir?.total ??
      ir?.total_biaya ??
      ir?.totalBiaya ??
      ir?.grand_total ??
      ir?.grandTotal ??
      ir?.estimasi ??
      ir?.estimasi_biaya ??
      ir?.biaya_jasa ??
      ir?.biaya ??
      ir?.payload?.nominal ??
      ir?.payload?.total ??
      ir?.data?.nominal ??
      ir?.data?.total ??
      0
  )

  const nominalVal = sumFromItems > 0 ? sumFromItems : headerNominal

  return {
    jasaText,
    jasaList: orderedJasa,
    nominalVal
  }
}

function applyIrRecordToForm(ir) {
  if (!ir) return
  form.inspection_id = ir.id ? String(ir.id) : ''
  form.tanggal_inspeksi = String(
    ir.tanggal || ir.tanggal_inspeksi || ir.created_at || getTodayStr()
  ).slice(0, 10)
  form.nama_customer = String(
    ir.nama || ir.nama_customer || ir.customer || ir.pelanggan || ''
  ).trim()
  form.advisor = String(ir.advisor || ir.nama_sa || ir.sa || '').trim()

  const { jasaText, jasaList, nominalVal } = extractIrJasaAndNominal(ir)
  const extractedPlans = extractRencanaFromIr(ir)

  const plateKey = normalizePlate(ir.polisi || ir.no_polisi || form.no_polisi)
  const existingOvi = oviItems.value.find(
    (item) => normalizePlate(item.no_polisi) === plateKey && (item.jasa || Number(item.nominal) > 0)
  )

  const finalJasaText = jasaText || existingOvi?.jasa || ''
  const finalJasaList =
    jasaList.length > 0
      ? jasaList
      : Array.isArray(existingOvi?.jasa_list) && existingOvi.jasa_list.length
        ? existingOvi.jasa_list
        : finalJasaText
          ? [finalJasaText]
          : []
  const finalNominal = nominalVal > 0 ? nominalVal : Number(existingOvi?.nominal || 0)

  const plansToRender =
    extractedPlans.length > 0
      ? extractedPlans
      : existingOvi?.rencana_kegiatan
        ? String(existingOvi.rencana_kegiatan)
            .split(/\s*\|\s*|\s*;\s*/)
            .map((s) => s.trim())
            .filter(Boolean)
            .slice(0, MAX_RENCANA)
        : ['']

  form.rencana_items = (plansToRender.length ? plansToRender : ['']).map((txt, idx) =>
    createRencanaRow(txt, idx === 0 ? form.prioritas : 1)
  )
  syncPrimaryPriorityFromRows()

  form.jasa = finalJasaText
  form.jasa_list = finalJasaList
  form.nominal = finalNominal
  nominalInputText.value = formatRupiah(finalNominal)

  const tglLabel = form.tanggal_inspeksi || '-'
  const rencanaCount = form.rencana_items.filter((r) => r.rencana.trim()).length
  matchedIrInfo.value =
    finalJasaText || finalNominal > 0 || rencanaCount > 0
      ? `Data IR ditemukan (${tglLabel}) · ${rencanaCount} rencana · ${formatRupiah(finalNominal)}`
      : `Data IR ditemukan (${tglLabel}) — jasa/nominal di IR kosong, silakan lengkapi`
}

function onNominalInput(e) {
  const val = parseNumberFlexible(e.target.value)
  form.nominal = val
  nominalInputText.value = formatRupiah(val)
}

function normalizePlate(val) {
  return String(val || '')
    .replace(/\s+/g, '')
    .toUpperCase()
}

function findMatchingIr(plateRaw) {
  const cleanInput = normalizePlate(plateRaw)
  if (!cleanInput) return null

  const exact = inspectionSources.value.find(
    (item) => normalizePlate(item.polisi || item.no_polisi) === cleanInput
  )
  if (exact) return exact

  if (cleanInput.length >= 4) {
    return (
      inspectionSources.value.find((item) =>
        normalizePlate(item.polisi || item.no_polisi).startsWith(cleanInput)
      ) || null
    )
  }
  return null
}

async function fetchRemoteIrByPlate(plateRaw) {
  const cleanInput = normalizePlate(plateRaw)
  if (!cleanInput || cleanInput.length < 4) return null

  try {
    const { data, error } = await supabase
      .from('inspeksi')
      .select('*')
      .ilike('polisi', `%${cleanInput}%`)
      .order('tanggal', { ascending: false })
      .limit(1)

    if (!error && Array.isArray(data) && data.length > 0) {
      return data[0]
    }
  } catch (err) {
    console.warn('Pencarian IR ke Supabase gagal:', err)
  }
  return null
}

watch(
  () => form.no_polisi,
  async (newVal) => {
    const matched = findMatchingIr(newVal)
    if (matched) {
      applyIrRecordToForm(matched)
      return
    }

    const remoteMatched = await fetchRemoteIrByPlate(newVal)
    if (remoteMatched && normalizePlate(form.no_polisi) === normalizePlate(newVal)) {
      inspectionSources.value = [remoteMatched, ...inspectionSources.value]
      applyIrRecordToForm(remoteMatched)
    } else {
      form.inspection_id = ''
      matchedIrInfo.value = ''
    }
  }
)

function getActiveProfile() {
  try {
    return JSON.parse(localStorage.getItem('active_profile')) || null
  } catch {
    return null
  }
}

function getTargetProfileIds() {
  const profile = getActiveProfile()
  if (!profile) return []
  const email = (profile.email || '').toLowerCase()
  if (email === 'kabeng@serang.com') {
    try {
      const teamIds = JSON.parse(localStorage.getItem('serang_team_ids') || '[]')
      return Array.from(new Set([...teamIds, profile.id].filter(Boolean)))
    } catch {
      return profile.id ? [profile.id] : []
    }
  }
  return profile.id ? [profile.id] : []
}

function formatDateLocal(dateObj) {
  const y = dateObj.getFullYear()
  const m = String(dateObj.getMonth() + 1).padStart(2, '0')
  const d = String(dateObj.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function addMonthsSafe(dateStr, monthsToAdd) {
  const parts = (dateStr || getTodayStr()).split('-').map(Number)
  const year = parts[0] || new Date().getFullYear()
  const monthIdx = (parts[1] || 1) - 1
  const day = parts[2] || 1

  const targetMonthIndex = monthIdx + Number(monthsToAdd || 1)
  const targetYear = year + Math.floor(targetMonthIndex / 12)
  const normalizedMonth = ((targetMonthIndex % 12) + 12) % 12
  const maxDayInTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate()
  const safeDay = Math.min(day, maxDayInTargetMonth)

  return formatDateLocal(new Date(targetYear, normalizedMonth, safeDay))
}

function minusDaysSafe(dateStr, daysToSubtract) {
  const parts = (dateStr || getTodayStr()).split('-').map(Number)
  const dt = new Date(parts[0], (parts[1] || 1) - 1, parts[2] || 1)
  dt.setDate(dt.getDate() - Number(daysToSubtract || 7))
  return formatDateLocal(dt)
}

const computedDueDate = computed(() =>
  addMonthsSafe(form.tanggal_inspeksi, form.bulan_target)
)

const computedH7Date = computed(() =>
  minusDaysSafe(computedDueDate.value, 7)
)

function onPriorityChange() {
  const cfg = PRIORITY_CONFIG[Number(form.prioritas)] || PRIORITY_CONFIG[1]
  form.bulan_target = cfg.defaultMonths
  if (form.rencana_items.length > 0) {
    form.rencana_items[0].prioritas = Number(form.prioritas)
    form.rencana_items[0].bulan_target = cfg.defaultMonths
  }
}

function buildCompleteKabengEmail(data) {
  const jasaFormatted =
    Array.isArray(data.jasa_list) && data.jasa_list.length
      ? data.jasa_list.join('\n')
      : data.jasa

  const rencanaFormatted =
    Array.isArray(data.rencana_items) && data.rencana_items.length
      ? data.rencana_items
          .map(
            (r, idx) =>
              `${idx + 1}. ${r.rencana} — Prioritas ${r.prioritas} (${PRIORITY_CONFIG[r.prioritas]?.rangeText || ''}, Target: ${r.tanggal_jatuh_tempo})`
          )
          .join('\n')
      : data.rencana_kegiatan || '-'

  return [
    'Kepada Yth. Kepala Bengkel,',
    '',
    `Sehubungan dengan telah masuknya periode H-7 untuk unit ${data.no_polisi} atas nama ${data.nama_customer}, kami lampirkan kembali dokumen Inspection Report beserta rincian estimasi biaya. Mohon dikoordinasikan ke bagian terkait.`,
    '',
    'Rincian Data OVI & Estimasi:',
    `- No. Polisi: ${data.no_polisi}`,
    `- Nama Customer: ${data.nama_customer}`,
    `- Tanggal Pemeriksaan IR: ${data.tanggal_inspeksi}`,
    `- Rencana Kegiatan & Skala Prioritas:\n${rencanaFormatted}`,
    `- Target Penggantian Utama: ${data.tanggal_jatuh_tempo}`,
    `- Jasa (Urutan IR):\n${jasaFormatted}`,
    `- Estimasi Nominal: ${formatRupiah(data.nominal)}`
  ].join('\n')
}

async function loadInspections() {
  const ids = getTargetProfileIds()
  const mergedMap = new Map()

  const addSourceRows = (arr) => {
    if (!Array.isArray(arr)) return
    for (const row of arr) {
      if (!row) continue
      const key = row.id ? String(row.id) : normalizePlate(row.polisi || row.no_polisi)
      if (key) mergedMap.set(key, row)
    }
  }

  addSourceRows(sampleData)
  addSourceRows(props.rows)

  try {
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from('inspeksi')
        .select('*')
        .in('id_profile', ids)
        .order('tanggal', { ascending: false })
        .limit(100)

      if (!error && Array.isArray(data) && data.length > 0) {
        addSourceRows(data)
      }
    } else {
      const { data, error } = await supabase
        .from('inspeksi')
        .select('*')
        .order('tanggal', { ascending: false })
        .limit(50)

      if (!error && Array.isArray(data) && data.length > 0) {
        addSourceRows(data)
      }
    }
  } catch (err) {
    console.warn('Fallback sumber inspeksi lokal:', err)
  }

  inspectionSources.value = Array.from(mergedMap.values())

  if (form.no_polisi) {
    const matched = findMatchingIr(form.no_polisi)
    if (matched) applyIrRecordToForm(matched)
  }
}

function getLocalStorageKey() {
  const profile = getActiveProfile()
  return `ovi_remappings_${profile?.id || 'default'}`
}

function readLocalOvi() {
  try {
    const raw = JSON.parse(localStorage.getItem(getLocalStorageKey()) || '[]')
    return Array.isArray(raw) ? raw : []
  } catch {
    return []
  }
}

function persistLocalOvi(list) {
  try {
    localStorage.setItem(getLocalStorageKey(), JSON.stringify(list))
  } catch (e) {
    console.error('Gagal menyimpan OVI lokal:', e)
  }
}

function mergeOviLists(remoteRows, localRows) {
  const map = new Map()
  for (const r of localRows) {
    if (r?.id) map.set(String(r.id), r)
  }
  for (const r of remoteRows) {
    if (r?.id) map.set(String(r.id), r)
  }
  return Array.from(map.values()).sort((a, b) =>
    String(b.tanggal_inspeksi || '').localeCompare(String(a.tanggal_inspeksi || ''))
  )
}

async function loadOviData() {
  const ids = getTargetProfileIds()
  const localRows = readLocalOvi()

  try {
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from('ovi_remappings')
        .select('*')
        .in('id_profile', ids)
        .order('created_at', { ascending: false })

      if (!error && Array.isArray(data)) {
        const merged = mergeOviLists(data, localRows)
        oviItems.value = merged
        persistLocalOvi(merged)
        return
      }
    }
  } catch (err) {
    console.warn('Menggunakan penyimpanan lokal OVI:', err)
  }
  oviItems.value = localRows
}

async function saveMapping() {
  if (isSaving.value) return
  statusMsg.value = { text: '', type: '' }

  const validRencanaItems = form.rencana_items
    .slice(0, MAX_RENCANA)
    .map((item) => {
      const p = Number(item.prioritas) || 1
      const cfg = PRIORITY_CONFIG[p] || PRIORITY_CONFIG[1]
      const months = Number(item.bulan_target) || cfg.defaultMonths
      const dueDate = addMonthsSafe(form.tanggal_inspeksi, months)
      return {
        rencana: String(item.rencana || '').trim(),
        prioritas: p,
        bulan_target: months,
        tanggal_jatuh_tempo: dueDate,
        tanggal_reminder_h7: minusDaysSafe(dueDate, 7)
      }
    })
    .filter((item) => item.rencana !== '')

  if (
    !form.no_polisi.trim() ||
    !form.nama_customer.trim() ||
    !form.jasa.trim() ||
    validRencanaItems.length === 0
  ) {
    statusMsg.value = {
      text: 'No. Polisi, Nama Customer, Jasa, dan minimal 1 Rencana Kegiatan wajib diisi.',
      type: 'error'
    }
    return
  }

  isSaving.value = true
  try {
    const profile = getActiveProfile()
    const jasaListFinal =
      Array.isArray(form.jasa_list) && form.jasa_list.length
        ? form.jasa_list
        : form.jasa
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)

    const primaryRencana = validRencanaItems[0]
    const joinedRencana = validRencanaItems.map((r) => r.rencana).join(' | ')

    const basePayload = {
      id:
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : `ovi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      id_profile: profile?.id || null,
      inspection_id: form.inspection_id || null,
      tanggal_inspeksi: form.tanggal_inspeksi,
      no_polisi: form.no_polisi.trim().toUpperCase(),
      nama_customer: form.nama_customer.trim(),
      advisor: form.advisor.trim() || profile?.nama || 'Service Advisor',
      rencana_kegiatan: joinedRencana,
      rencana_items: validRencanaItems,
      jasa: form.jasa.trim(),
      jasa_list: jasaListFinal,
      nominal: Number(form.nominal || 0),
      prioritas: primaryRencana.prioritas,
      estimasi_bulan: primaryRencana.bulan_target,
      tanggal_jatuh_tempo: primaryRencana.tanggal_jatuh_tempo,
      tanggal_reminder_h7: primaryRencana.tanggal_reminder_h7
    }

    const payload = {
      ...basePayload,
      email_kabeng_body: buildCompleteKabengEmail(basePayload)
    }

    if (profile?.id) {
      try {
        const { data, error } = await supabase
          .from('ovi_remappings')
          .insert([payload])
          .select()
          .single()
        if (!error && data?.id) {
          payload.id = data.id
        }
      } catch (err) {
        console.warn('Simpan ke Supabase gagal, tetap tersimpan lokal:', err)
      }
    }

    const updated = [payload, ...oviItems.value]
    oviItems.value = updated
    persistLocalOvi(updated)

    const emailResult = await sendKabengH7EmailIfEligible(
      {
        id: payload.inspection_id,
        polisi: payload.no_polisi,
        nama: payload.nama_customer,
        tanggal: payload.tanggal_inspeksi,
        total: payload.nominal,
        id_profile: payload.id_profile,
        cabang: profile?.cabang || profile?.branch || '',
        branch: profile?.branch || profile?.cabang || ''
      },
      payload,
      { requireH7: false }
    )

    form.no_polisi = ''
    form.nama_customer = ''
    form.jasa = ''
    form.jasa_list = []
    form.nominal = 0
    form.prioritas = 1
    form.bulan_target = 2
    form.rencana_items = [createRencanaRow('', 1)]
    nominalInputText.value = 'Rp 0'
    form.inspection_id = ''
    matchedIrInfo.value = ''

    if (emailResult.sent) {
      const targetText = Array.isArray(emailResult.payload?.to)
        ? emailResult.payload.to.join(', ')
        : 'Kepala Bengkel'
      statusMsg.value = {
        text: `Data OVI ${payload.no_polisi} (${formatRupiah(payload.nominal)}) tersimpan & email terkirim ke ${targetText}.`,
        type: 'success'
      }
    } else {
      statusMsg.value = {
        text: `Data OVI ${payload.no_polisi} tersimpan, namun email belum terkirim: ${emailResult.reason || 'cek konfigurasi email'}.`,
        type: 'error'
      }
    }
  } finally {
    isSaving.value = false
  }
}

async function deleteMapping(item) {
  if (!item || deletingId.value) return
  const plateLabel = item.no_polisi || 'data ini'
  const confirmed = window.confirm(
    `Hapus data OVI unit ${plateLabel}? Setelah dihapus, data bisa diinput ulang pada tab Remapping.`
  )
  if (!confirmed) return

  statusMsg.value = { text: '', type: '' }
  deletingId.value = String(item.id)

  try {
    if (item.id && !String(item.id).startsWith('ovi-')) {
      const { error } = await supabase
        .from('ovi_remappings')
        .delete()
        .eq('id', item.id)
      if (error) {
        console.warn('Hapus dari Supabase gagal, hapus data lokal:', error)
      }
    }

    const filtered = oviItems.value.filter((row) => String(row.id) !== String(item.id))
    oviItems.value = filtered
    persistLocalOvi(filtered)

    statusMsg.value = {
      text: `Data OVI ${plateLabel} dihapus. Silakan buka tab Remapping untuk input ulang.`,
      type: 'success'
    }
  } finally {
    deletingId.value = ''
  }
}

const recapCounts = computed(() => ({
  total: oviItems.value.length,
  p1: oviItems.value.filter((i) => Number(i.prioritas) === 1).length,
  p2: oviItems.value.filter((i) => Number(i.prioritas) === 2).length,
  p3: oviItems.value.filter((i) => Number(i.prioritas) === 3).length
}))

const filteredRecapItems = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return oviItems.value.filter((item) => {
    const matchPrio =
      filterPriority.value === 'ALL' || Number(item.prioritas) === Number(filterPriority.value)
    const matchQuery =
      !q ||
      (item.no_polisi || '').toLowerCase().includes(q) ||
      (item.nama_customer || '').toLowerCase().includes(q) ||
      (item.jasa || '').toLowerCase().includes(q) ||
      (item.rencana_kegiatan || '').toLowerCase().includes(q)
    return matchPrio && matchQuery
  })
})

onMounted(async () => {
  await Promise.all([loadInspections(), loadOviData()])
})
</script>

<template>
  <div class="h-full max-h-full w-full flex flex-col bg-slate-50/70 font-sans overflow-hidden overscroll-none select-none">
    <div class="px-3 py-2 bg-white border-b border-slate-200/80 flex items-center justify-between gap-2 shrink-0">
      <h1 class="text-xs font-extrabold text-slate-900 tracking-tight truncate">OVI Remapping Prioritas</h1>

      <div class="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl shrink-0">
        <button
          type="button"
          @click="activeTab = 'mapping'"
          class="px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer"
          :class="activeTab === 'mapping' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
        >
          Remapping
        </button>
        <button
          type="button"
          @click="activeTab = 'recap'"
          class="px-2.5 py-1 rounded-lg text-[10px] font-bold transition cursor-pointer"
          :class="activeTab === 'recap' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'"
        >
          Rekap ({{ recapCounts.total }})
        </button>
      </div>
    </div>

    <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-2 md:p-4 space-y-2">
      <div class="grid grid-cols-4 gap-1.5">
        <div class="bg-white p-1.5 rounded-xl border border-slate-200/80 text-center">
          <p class="text-[8px] font-bold text-slate-400 uppercase">Total</p>
          <p class="text-xs font-extrabold text-slate-900">{{ recapCounts.total }}</p>
        </div>
        <div class="bg-white p-1.5 rounded-xl border border-rose-200/80 text-center">
          <p class="text-[8px] font-bold text-rose-600 uppercase">P1 (1–2B)</p>
          <p class="text-xs font-extrabold text-rose-700">{{ recapCounts.p1 }}</p>
        </div>
        <div class="bg-white p-1.5 rounded-xl border border-amber-200/80 text-center">
          <p class="text-[8px] font-bold text-amber-700 uppercase">P2 (3–5B)</p>
          <p class="text-xs font-extrabold text-amber-800">{{ recapCounts.p2 }}</p>
        </div>
        <div class="bg-white p-1.5 rounded-xl border border-sky-200/80 text-center">
          <p class="text-[8px] font-bold text-sky-600 uppercase">P3 (6–8B)</p>
          <p class="text-xs font-extrabold text-sky-700">{{ recapCounts.p3 }}</p>
        </div>
      </div>

      <div
        v-if="statusMsg.text"
        class="p-2 rounded-xl border text-[10px] font-bold flex items-center gap-1.5"
        :class="statusMsg.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'"
      >
        <i :class="statusMsg.type === 'error' ? 'fa-solid fa-circle-exclamation' : 'fa-solid fa-circle-check'"></i>
        <span>{{ statusMsg.text }}</span>
      </div>

      <div v-if="activeTab === 'mapping'" class="bg-white rounded-2xl border border-slate-200/90 p-2.5 space-y-2 shadow-2xs">
        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          <div class="space-y-0.5">
            <label class="text-[9px] font-bold text-slate-700 uppercase">No. Polisi (Cari IR) *</label>
            <input
              v-model="form.no_polisi"
              list="ir-plate-options"
              placeholder="Ketik A1224XG"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] font-bold text-slate-800 uppercase focus:bg-white focus:outline-none focus:border-blue-600"
            />
            <datalist id="ir-plate-options">
              <option v-for="ins in inspectionSources" :key="ins.id" :value="ins.polisi || ins.no_polisi">
                {{ ins.nama }} ({{ ins.tanggal }})
              </option>
            </datalist>
            <p v-if="matchedIrInfo" class="text-[8px] font-bold text-emerald-600 truncate">{{ matchedIrInfo }}</p>
          </div>

          <div class="space-y-0.5">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Tgl Input *</label>
            <input
              type="date"
              v-model="form.tanggal_inspeksi"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800"
            />
          </div>

          <div class="space-y-0.5 col-span-2 sm:col-span-1">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Customer *</label>
            <input
              v-model="form.nama_customer"
              placeholder="Otomatis dari IR"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800"
            />
          </div>

          <div class="space-y-0.5 col-span-2">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Jasa (Urutan IR) *</label>
            <input
              v-model="form.jasa"
              placeholder="Otomatis sesuai urutan Jasa pada IR"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800"
            />
          </div>

          <div class="space-y-0.5">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Nominal *</label>
            <input
              type="text"
              :value="nominalInputText"
              @input="onNominalInput"
              placeholder="Rp 0"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] font-bold text-slate-800"
            />
          </div>
        </div>

        <!-- RENCANA KEGIATAN BERDAMPINGAN LANGSUNG DENGAN SKALA PRIORITAS (1 - 5 BARIS) -->
        <div class="space-y-1.5 pt-1 border-t border-slate-100">
          <div class="flex items-center justify-between gap-2">
            <span class="text-[9px] font-bold text-slate-700 uppercase">
              Rencana Kegiatan & Skala Prioritas * ({{ form.rencana_items.length }}/{{ MAX_RENCANA }})
            </span>
            <button
              v-if="form.rencana_items.length < MAX_RENCANA"
              type="button"
              @click="addRencanaItem"
              class="px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[9px] font-bold border border-slate-200 cursor-pointer"
            >
              + Tambah Rencana
            </button>
          </div>

          <div
            v-for="(rowItem, idx) in form.rencana_items"
            :key="idx"
            class="grid grid-cols-1 sm:grid-cols-12 gap-1.5 items-center bg-slate-50/80 p-1.5 rounded-xl border border-slate-200/80"
          >
            <div class="sm:col-span-7 space-y-0.5">
              <label class="text-[8px] font-bold text-slate-600 uppercase">
                Rencana Kegiatan {{ idx + 1 }} *
              </label>
              <input
                v-model="rowItem.rencana"
                placeholder="Otomatis dari Rencana Kegiatan IR / isi rencana"
                class="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] text-slate-800 focus:outline-none focus:border-blue-600"
              />
            </div>

            <div class="sm:col-span-4 space-y-0.5">
              <label class="text-[8px] font-bold text-slate-600 uppercase">
                Skala Prioritas
              </label>
              <select
                v-model.number="rowItem.prioritas"
                @change="onRowPriorityChange(rowItem, idx)"
                class="w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-800"
              >
                <option :value="1">Prioritas 1 (1–2 Bulan)</option>
                <option :value="2">Prioritas 2 (3–5 Bulan)</option>
                <option :value="3">Prioritas 3 (6–8 Bulan)</option>
              </select>
              <p class="text-[8px] font-semibold text-slate-500">
                Target: {{ addMonthsSafe(form.tanggal_inspeksi, rowItem.bulan_target) }}
              </p>
            </div>

            <div class="sm:col-span-1 flex justify-end">
              <button
                v-if="form.rencana_items.length > 1"
                type="button"
                @click="removeRencanaItem(idx)"
                class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[10px] font-bold cursor-pointer"
                title="Hapus rencana"
              >
                ×
              </button>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 pt-1">
          <span class="text-[10px] font-bold text-slate-600">Target: {{ computedDueDate }}</span>
          <button
            type="button"
            :disabled="isSaving"
            @click="saveMapping"
            class="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-xl font-bold text-[11px] shadow-2xs cursor-pointer shrink-0"
          >
            {{ isSaving ? 'Menyimpan...' : 'Simpan' }}
          </button>
        </div>
      </div>

      <div v-else class="bg-white rounded-2xl border border-slate-200/90 p-2.5 space-y-2 shadow-2xs">
        <div class="flex items-center gap-1.5">
          <input
            v-model="searchQuery"
            placeholder="Cari nopol, nama, rencana, jasa..."
            class="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1 text-[11px] text-slate-800 flex-1 min-w-0"
          />
          <select
            v-model="filterPriority"
            class="bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[10px] font-bold text-slate-700 shrink-0"
          >
            <option value="ALL">Semua</option>
            <option value="1">P1</option>
            <option value="2">P2</option>
            <option value="3">P3</option>
          </select>
        </div>

        <div class="overflow-x-auto">
          <table class="w-full text-left border-collapse">
            <thead>
              <tr class="bg-slate-100/80 border-b border-slate-200 text-[9px] font-bold text-slate-700 uppercase">
                <th class="py-1.5 px-2">Unit</th>
                <th class="py-1.5 px-2">Rencana & Jasa</th>
                <th class="py-1.5 px-2">Nominal</th>
                <th class="py-1.5 px-2">Prioritas</th>
                <th class="py-1.5 px-2 text-right">Delete</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-[10px]">
              <tr v-for="item in filteredRecapItems" :key="item.id">
                <td class="py-1.5 px-2">
                  <span class="font-extrabold text-slate-900">{{ item.no_polisi }}</span>
                  <span class="text-slate-500 block text-[9px]">{{ item.nama_customer }}</span>
                </td>
                <td class="py-1.5 px-2 text-slate-800">
                  <span v-if="item.rencana_kegiatan" class="font-bold text-blue-700 block text-[9px]">
                    Rencana: {{ item.rencana_kegiatan }}
                  </span>
                  <span class="font-semibold">{{ item.jasa }}</span>
                </td>
                <td class="py-1.5 px-2 font-bold text-slate-700 whitespace-nowrap">
                  {{ formatRupiah(item.nominal) }}
                </td>
                <td class="py-1.5 px-2">
                  <span
                    class="px-1.5 py-0.5 rounded-md border text-[9px] font-bold inline-block"
                    :class="PRIORITY_CONFIG[item.prioritas]?.badgeClass"
                  >
                    P{{ item.prioritas }}
                  </span>
                </td>
                <td class="py-1.5 px-2 text-right whitespace-nowrap">
                  <button
                    type="button"
                    :disabled="deletingId === String(item.id)"
                    @click="deleteMapping(item)"
                    class="px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[9px] transition cursor-pointer disabled:opacity-50"
                  >
                    {{ deletingId === String(item.id) ? 'Menghapus...' : 'Delete' }}
                  </button>
                </td>
              </tr>
              <tr v-if="!filteredRecapItems.length">
                <td colspan="5" class="text-center py-4 text-slate-400 text-[10px]">
                  Belum ada data rekapan.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div class="pt-1 text-center">
        <p class="text-[9px] font-medium text-slate-600">
          @2026 Fathin Fikry dev. All rights reserved
        </p>
      </div>
    </div>
  </div>
</template>