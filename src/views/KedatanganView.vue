<script setup>
import { ref, reactive, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { supabase } from '../supabase'

const props = defineProps({
  totalReportsOverride: {
    type: Number,
    default: null
  }
})

const CITRA_BASE_TOTAL_REPORTS = 74
const CITRA_BASE_ARRIVED_UNITS = 16
const CITRA_BASE_SAMPLE_NOMINAL = 1500000 // 16 x 1.500.000 = Rp 24.000.000

const selectedDate = ref(new Date().toISOString().slice(0, 10))
const isModalOpen = ref(false)
const editingId = ref(null)
const statusBanner = ref({ text: '', type: '' })

const arrivals = ref([])
const oviReferenceList = ref([])
const totalReportsCount = ref(0)
let realtimeChannel = null

const form = reactive({
  no_polisi: '',
  nama_customer: '',
  jasa: '',
  tanggal: new Date().toISOString().slice(0, 10),
  jam: '08:30',
  nominal: 0,
  status: 'Hadir',
  sumber_ovi: 'Hadir', // 'Hadir' | 'Pengerjaan di Luar' | 'Others (Input Manual)'
  catatan_manual: '',
  ovi_source_id: null
})

const nominalInputText = ref('Rp 0')

function getActiveProfile() {
  try {
    return JSON.parse(localStorage.getItem('active_profile')) || null
  } catch {
    return null
  }
}

function isCitraRayaProfile(profile = getActiveProfile()) {
  if (!profile) return false
  const text = [
    profile.nama,
    profile.email,
    profile.username,
    profile.kota,
    profile.cabang,
    profile.branch,
    profile.pt,
    profile.company
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
  return text.includes('citra raya') || text.includes('citraraya')
}

// Gabungan langsung tanpa perlu file terpisah src/utils/citraRayaTeam.js
function getEffectiveProfileIds(profile = getActiveProfile()) {
  const ids = new Set()
  if (profile?.id) ids.add(String(profile.id))

  if (isCitraRayaProfile(profile)) {
    try {
      const teamIds = JSON.parse(localStorage.getItem('citra_raya_team_ids') || '[]')
      if (Array.isArray(teamIds)) {
        teamIds.filter(Boolean).forEach((id) => ids.add(String(id)))
      }
    } catch {
      // abaikan jika JSON tidak valid
    }
    const legacyId = localStorage.getItem('citra_raya_legacy_id')
    if (legacyId) ids.add(String(legacyId))
  }

  return Array.from(ids)
}

function getStorageKey(profile = getActiveProfile()) {
  const keyPart = profile?.id || profile?.cabang || profile?.branch || profile?.email || 'default'
  return `ovi_arrivals_${String(keyPart).toLowerCase().trim()}`
}

function normalizePlate(val) {
  return String(val || '').replace(/\s+/g, '').toUpperCase().trim()
}

function formatRupiah(val) {
  const num = Number(val || 0)
  return 'Rp ' + (Number.isFinite(num) ? num : 0).toLocaleString('id-ID')
}

function formatRupiahCompact(val) {
  const num = Number(val || 0)
  if (num >= 1_000_000_000) return `Rp ${(num / 1_000_000_000).toFixed(1)}M`
  if (num >= 1_000_000) return `Rp ${(num / 1_000_000).toFixed(1)}Jt`
  if (num >= 1_000) return `Rp ${Math.round(num / 1_000)}Rb`
  return formatRupiah(num)
}

function parseNumberFlexible(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0
  if (!val) return 0
  const cleaned = String(val).replace(/rp/gi, '').replace(/[^\d]/g, '')
  return Number(cleaned || 0)
}

function onNominalInput(e) {
  const num = parseNumberFlexible(e.target.value)
  form.nominal = num
  nominalInputText.value = formatRupiah(num)
}

function persistLocalArrivals(list, profile = getActiveProfile()) {
  try {
    localStorage.setItem(getStorageKey(profile), JSON.stringify(list))
  } catch (err) {
    console.error('Gagal menyimpan data kedatangan lokal:', err)
  }
}

function readLocalArrivals(profile = getActiveProfile()) {
  const effectiveIds = getEffectiveProfileIds(profile)
  const map = new Map()

  const pushList = (list) => {
    if (!Array.isArray(list)) return
    for (const item of list) {
      if (item?.id) map.set(String(item.id), item)
    }
  }

  try {
    pushList(JSON.parse(localStorage.getItem(getStorageKey(profile)) || '[]'))
    for (const id of effectiveIds) {
      const key = `ovi_arrivals_${String(id).toLowerCase().trim()}`
      pushList(JSON.parse(localStorage.getItem(key) || '[]'))
    }
  } catch {
    // abaikan jika JSON tidak valid
  }

  return Array.from(map.values())
}

function readLocalOviReferences(profile = getActiveProfile()) {
  const effectiveIds = getEffectiveProfileIds(profile)
  const map = new Map()

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith('ovi_remappings_')) continue
      if (effectiveIds.length > 0 && !effectiveIds.some((id) => key.endsWith(`_${id}`))) {
        continue
      }
      const list = JSON.parse(localStorage.getItem(key) || '[]')
      if (Array.isArray(list)) {
        for (const item of list) {
          const itemKey = item?.id ? String(item.id) : normalizePlate(item?.no_polisi || item?.polisi)
          if (itemKey) map.set(itemKey, item)
        }
      }
    }
  } catch (err) {
    console.warn('Gagal membaca referensi OVI:', err)
  }

  return Array.from(map.values())
}

function getOviDueDate(oviItem) {
  return String(
    oviItem?.tanggal_jatuh_tempo ||
      oviItem?.target_follow_up ||
      oviItem?.tanggal_inspeksi ||
      oviItem?.tgl_input ||
      ''
  ).slice(0, 10)
}

function isOviResolved(oviItem) {
  const plate = normalizePlate(oviItem?.no_polisi || oviItem?.polisi)
  if (!plate) return false
  return arrivals.value.some((arr) => {
    const samePlate = normalizePlate(arr.no_polisi) === plate
    const sameRefId =
      oviItem?.id && arr.ovi_source_id && String(arr.ovi_source_id) === String(oviItem.id)
    const activeStatus = ['Hadir', 'Pengerjaan di Luar', 'Others (Input Manual)'].includes(arr.status)
    return activeStatus && (samePlate || sameRefId)
  })
}

const pendingDueOviList = computed(() => {
  const refDate = String(selectedDate.value || new Date().toISOString().slice(0, 10)).slice(0, 10)
  return oviReferenceList.value.filter((ovi) => {
    const due = getOviDueDate(ovi)
    const isDueReached = !due || due <= refDate
    return isDueReached && !isOviResolved(ovi)
  })
})

const resolvedDueOviCount = computed(() => {
  const refDate = String(selectedDate.value || new Date().toISOString().slice(0, 10)).slice(0, 10)
  return oviReferenceList.value.filter((ovi) => {
    const due = getOviDueDate(ovi)
    const isDueReached = !due || due <= refDate
    return isDueReached && isOviResolved(ovi)
  }).length
})

async function loadInitialData() {
  const profile = getActiveProfile()
  const isCitra = isCitraRayaProfile(profile)
  const effectiveIds = getEffectiveProfileIds(profile)
  const localArrivals = readLocalArrivals(profile)
  oviReferenceList.value = readLocalOviReferences(profile)

  const defaultReports = isCitra ? CITRA_BASE_TOTAL_REPORTS : 0

  if (props.totalReportsOverride !== null && Number(props.totalReportsOverride) > 0) {
    totalReportsCount.value = Math.max(defaultReports, Number(props.totalReportsOverride))
  } else if (effectiveIds.length > 0) {
    try {
      const { count, error } = await supabase
        .from('inspeksi')
        .select('id', { count: 'exact', head: true })
        .in('id_profile', effectiveIds)
      if (!error && typeof count === 'number') {
        totalReportsCount.value = Math.max(defaultReports, count)
      } else {
        totalReportsCount.value = defaultReports
      }
    } catch {
      totalReportsCount.value = defaultReports
    }
  } else {
    totalReportsCount.value = defaultReports
  }

  let remoteArrivals = []
  if (effectiveIds.length > 0) {
    try {
      const { data, error } = await supabase
        .from('ovi_arrivals')
        .select('*')
        .in('id_profile', effectiveIds)
        .order('created_at', { ascending: false })

      if (!error && Array.isArray(data)) {
        remoteArrivals = data
      }
    } catch {
      remoteArrivals = []
    }
  }

  const map = new Map()
  for (const item of localArrivals) if (item?.id) map.set(String(item.id), item)
  for (const item of remoteArrivals) if (item?.id) map.set(String(item.id), item)
  const mergedArrivals = Array.from(map.values())
  arrivals.value = mergedArrivals
  persistLocalArrivals(mergedArrivals, profile)
}

function subscribeRealtime() {
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel)
    realtimeChannel = null
  }
  const profile = getActiveProfile()
  const effectiveIds = getEffectiveProfileIds(profile)
  const channelName = `ovi-arrivals-${profile?.id || 'global'}`

  try {
    realtimeChannel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'ovi_arrivals' },
        (payload) => {
          const changedProfileId = String(
            payload?.new?.id_profile || payload?.old?.id_profile || ''
          )
          if (!effectiveIds.length || !changedProfileId || effectiveIds.includes(changedProfileId)) {
            loadInitialData()
          }
        }
      )
      .subscribe()
  } catch {
    // abaikan jika realtime tidak aktif
  }
}

const hadirUnitsList = computed(() => {
  const validRows = arrivals.value.filter((item) =>
    ['Hadir', 'Pengerjaan di Luar', 'Others (Input Manual)'].includes(item.status)
  )
  const targetDate = String(selectedDate.value || '').slice(0, 10)
  const byDate = validRows.filter(
    (item) => !targetDate || String(item.tanggal || '').slice(0, 10) === targetDate
  )
  return byDate.length > 0 ? byDate : validRows
})

const summary = computed(() => {
  const isCitra = isCitraRayaProfile()
  const validRows = arrivals.value.filter((r) =>
    ['Hadir', 'Pengerjaan di Luar', 'Others (Input Manual)'].includes(r.status)
  )
  const recordedCount = validRows.length
  const recordedNominal = validRows.reduce((acc, r) => acc + Number(r.nominal || 0), 0)

  const baseUnits = isCitra
    ? Math.max(0, CITRA_BASE_ARRIVED_UNITS - recordedCount)
    : 0
  const baseNominal = baseUnits * CITRA_BASE_SAMPLE_NOMINAL

  const unitMasuk = baseUnits + recordedCount
  const totalLaporan = Math.max(
    Number(totalReportsCount.value || (isCitra ? CITRA_BASE_TOTAL_REPORTS : 0)),
    unitMasuk
  )
  const unitMasukPersen =
    totalLaporan > 0 ? Math.min(100, Math.round((unitMasuk / totalLaporan) * 100)) : 0

  const totalRupiah = baseNominal + recordedNominal
  const rataRataRupiahPerUnit = unitMasuk > 0 ? Math.round(totalRupiah / unitMasuk) : 0
  const rupiahPersen = unitMasukPersen

  const belumDatangOviCount = pendingDueOviList.value.length
  const totalOviJatuhTempo = belumDatangOviCount + resolvedDueOviCount.value
  const oviPersen =
    totalOviJatuhTempo > 0
      ? Math.min(100, Math.round((resolvedDueOviCount.value / totalOviJatuhTempo) * 100))
      : 0

  return {
    unitMasuk,
    totalLaporan,
    unitMasukPersen,
    totalRupiah,
    rataRataRupiahPerUnit,
    rupiahPersen,
    belumDatangOviCount,
    totalOviJatuhTempo,
    resolvedDueOviCount: resolvedDueOviCount.value,
    oviPersen
  }
})

const horizontalBars = computed(() => [
  {
    key: 'unit',
    label: '1. Unit Masuk',
    valueText: `${summary.value.unitMasuk}/${summary.value.totalLaporan} unit (${summary.value.unitMasukPersen}%)`,
    percent: summary.value.unitMasukPersen,
    gradientClass: 'from-emerald-500 via-teal-500 to-cyan-500',
    badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200/80'
  },
  {
    key: 'rupiah',
    label: '2. Total Rupiah vs Kedatangan',
    valueText: `${formatRupiahCompact(summary.value.totalRupiah)} / ${summary.value.unitMasuk} unit`,
    percent: summary.value.rupiahPersen,
    gradientClass: 'from-blue-600 via-indigo-500 to-sky-400',
    badgeClass: 'text-blue-700 bg-blue-50 border-blue-200/80'
  },
  {
    key: 'ovi',
    label: '3. OVI vs Belum Datang',
    valueText: `${summary.value.belumDatangOviCount} belum datang · ${summary.value.resolvedDueOviCount} selesai (${summary.value.oviPersen}%)`,
    percent: summary.value.oviPersen,
    gradientClass: 'from-violet-600 via-purple-500 to-fuchsia-500',
    badgeClass: 'text-violet-700 bg-violet-50 border-violet-200/80'
  }
])

function openAddModal(preset = null) {
  editingId.value = null
  form.no_polisi = normalizePlate(preset?.no_polisi || preset?.polisi || '')
  form.nama_customer = String(preset?.nama_customer || preset?.nama || '').toUpperCase()
  const rencanaLabel = preset?.rencana_kegiatan || preset?.rencana || ''
  const jasaLabel = preset?.jasa || ''
  form.jasa = String(
    rencanaLabel && jasaLabel ? `${rencanaLabel} · ${jasaLabel}` : rencanaLabel || jasaLabel || ''
  ).toUpperCase()
  form.tanggal = selectedDate.value
  form.jam = '09:00'
  form.nominal = Number(preset?.nominal || 0)
  nominalInputText.value = formatRupiah(form.nominal)
  form.status = preset?.mode || 'Hadir'
  form.sumber_ovi = preset?.mode || 'Hadir'
  form.catatan_manual = ''
  form.ovi_source_id = preset?.id || null
  isModalOpen.value = true
}

function openSaOptionForOvi(oviItem, mode) {
  openAddModal({
    ...oviItem,
    mode
  })
}

function openEditModal(item) {
  editingId.value = item.id
  form.no_polisi = normalizePlate(item.no_polisi || '')
  form.nama_customer = String(item.nama_customer || '').toUpperCase()
  form.jasa = String(item.jasa || '').toUpperCase()
  form.tanggal = String(item.tanggal || selectedDate.value).slice(0, 10)
  form.jam = item.jam || '09:00'
  form.nominal = Number(item.nominal || 0)
  nominalInputText.value = formatRupiah(form.nominal)
  form.status = item.status || 'Hadir'
  form.sumber_ovi = item.sumber_ovi || item.status || 'Hadir'
  form.catatan_manual = String(item.catatan_manual || '').toUpperCase()
  form.ovi_source_id = item.ovi_source_id || null
  isModalOpen.value = true
}

function onPlateAutocomplete() {
  form.no_polisi = normalizePlate(form.no_polisi)
  const clean = form.no_polisi.replace(/\s+/g, '')
  if (!clean) return
  const matched = oviReferenceList.value.find(
    (item) => normalizePlate(item.no_polisi || item.polisi) === clean
  )
  if (matched) {
    form.ovi_source_id = matched.id || form.ovi_source_id
    if (!form.nama_customer) {
      form.nama_customer = String(matched.nama_customer || matched.nama || '').toUpperCase()
    }
    if (!form.jasa) {
      form.jasa = String(matched.rencana_kegiatan || matched.jasa || '').toUpperCase()
    }
    if (!form.nominal && Number(matched.nominal) > 0) {
      form.nominal = Number(matched.nominal)
      nominalInputText.value = formatRupiah(form.nominal)
    }
  }
}

async function saveArrival() {
  form.no_polisi = normalizePlate(form.no_polisi)
  form.nama_customer = String(form.nama_customer || '').trim().toUpperCase()
  form.jasa = String(form.jasa || '').trim().toUpperCase()
  form.catatan_manual = String(form.catatan_manual || '').trim().toUpperCase()

  if (!form.no_polisi) {
    statusBanner.value = { text: 'No. Polisi wajib diisi.', type: 'error' }
    return
  }

  if (form.sumber_ovi === 'Others (Input Manual)' && !form.catatan_manual) {
    statusBanner.value = {
      text: 'Catatan / Keterangan Manual SA wajib diisi untuk pilihan Others.',
      type: 'error'
    }
    return
  }

  const finalStatus =
    form.sumber_ovi === 'Pengerjaan di Luar' || form.sumber_ovi === 'Others (Input Manual)'
      ? form.sumber_ovi
      : form.status || 'Hadir'

  const jasaDisplay = form.catatan_manual
    ? `${form.jasa || 'OVI'} (${form.catatan_manual})`
    : form.jasa || finalStatus

  const profile = getActiveProfile()
  const payload = {
    id:
      editingId.value ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `arr-${Date.now()}`),
    id_profile: profile?.id || null,
    ovi_source_id: form.ovi_source_id || null,
    no_polisi: form.no_polisi,
    nama_customer: form.nama_customer || 'PELANGGAN UMUM',
    jasa: jasaDisplay,
    catatan_manual: form.catatan_manual,
    sumber_ovi: finalStatus,
    tanggal: form.tanggal || selectedDate.value,
    jam: form.jam || '09:00',
    nominal: Number(form.nominal || 0),
    status: finalStatus,
    created_at: new Date().toISOString()
  }

  if (editingId.value) {
    arrivals.value = arrivals.value.map((r) =>
      String(r.id) === String(editingId.value) ? payload : r
    )
  } else {
    arrivals.value = [payload, ...arrivals.value]
  }
  persistLocalArrivals(arrivals.value, profile)

  if (profile?.id) {
    try {
      await supabase.from('ovi_arrivals').upsert([payload])
    } catch {
      // tetap tersimpan lokal
    }
  }

  isModalOpen.value = false
  statusBanner.value = {
    text: `${payload.no_polisi} (${finalStatus} · ${formatRupiah(payload.nominal)}) tersimpan.`,
    type: 'success'
  }
}

async function deleteArrival(item) {
  if (!window.confirm(`Hapus data ${item.no_polisi}?`)) return
  const profile = getActiveProfile()
  arrivals.value = arrivals.value.filter((r) => String(r.id) !== String(item.id))
  persistLocalArrivals(arrivals.value, profile)

  try {
    await supabase.from('ovi_arrivals').delete().eq('id', item.id)
  } catch {
    // abaikan jika offline
  }
}

watch(
  () => props.totalReportsOverride,
  () => {
    loadInitialData()
  }
)

onMounted(async () => {
  await loadInitialData()
  subscribeRealtime()
})

onBeforeUnmount(() => {
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel)
  }
})
</script>

<template>
  <div class="h-full max-h-full w-full overflow-hidden flex flex-col bg-gradient-to-b from-slate-100 via-blue-50/40 to-indigo-50/50 p-2 md:p-4 gap-2 font-sans text-slate-800 select-none">
    <div class="bg-white/90 backdrop-blur-md rounded-2xl border border-slate-200/80 px-2.5 py-1.5 flex items-center justify-between gap-2 shadow-2xs shrink-0">
      <div class="flex items-center gap-1.5 min-w-0">
        <span class="w-2 h-2 rounded-full bg-gradient-to-r from-blue-600 to-indigo-500 shrink-0"></span>
        <p class="text-[11px] font-extrabold bg-gradient-to-r from-slate-900 to-blue-800 bg-clip-text text-transparent truncate">
          Kedatangan & Pencapaian
        </p>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <input
          type="date"
          v-model="selectedDate"
          class="bg-slate-50/90 border border-slate-200 rounded-lg px-2 py-0.5 text-[10px] font-bold text-slate-700 focus:outline-none focus:border-blue-500"
        />
        <button
          type="button"
          @click="openAddModal()"
          class="px-2.5 py-1 rounded-lg bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600 hover:brightness-105 text-white text-[10px] font-bold shadow-2xs cursor-pointer transition"
        >
          + Tambah
        </button>
      </div>
    </div>

    <div
      v-if="statusBanner.text"
      class="px-2.5 py-1 rounded-xl border text-[10px] font-bold flex items-center justify-between shrink-0"
      :class="statusBanner.type === 'error' ? 'bg-rose-50/95 border-rose-200 text-rose-700' : 'bg-emerald-50/95 border-emerald-200 text-emerald-800'"
    >
      <span class="truncate">{{ statusBanner.text }}</span>
      <button type="button" @click="statusBanner.text = ''" class="ml-2 cursor-pointer">✕</button>
    </div>

    <div class="flex flex-col gap-1.5 shrink-0">
      <!-- 1. UNIT MASUK -->
      <div class="bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 text-white rounded-2xl px-3 py-2 flex items-center justify-between shadow-xs">
        <div>
          <p class="text-[9px] font-extrabold uppercase tracking-wider text-emerald-100">1. Unit Masuk</p>
          <p class="text-base font-black leading-tight">
            {{ summary.unitMasuk }} <span class="text-[10px] font-bold text-emerald-100">/ {{ summary.totalLaporan }} total</span>
          </p>
        </div>
        <div class="w-24 text-right">
          <p class="text-[10px] font-extrabold">{{ summary.unitMasukPersen }}%</p>
          <div class="w-full h-1.5 bg-white/25 rounded-full overflow-hidden mt-0.5">
            <div class="h-full bg-white rounded-full transition-all duration-300" :style="{ width: `${summary.unitMasukPersen}%` }"></div>
          </div>
        </div>
      </div>

      <!-- 2. TOTAL RUPIAH VS JUMLAH KEDATANGAN -->
      <div class="bg-gradient-to-r from-white via-blue-50/60 to-indigo-50/70 rounded-2xl border border-blue-200/80 px-3 py-2 flex items-center justify-between shadow-2xs">
        <div class="min-w-0">
          <p class="text-[9px] font-extrabold uppercase tracking-wider bg-gradient-to-r from-blue-700 to-indigo-600 bg-clip-text text-transparent">
            2. Total Rupiah vs Kedatangan ({{ summary.unitMasuk }} Unit)
          </p>
          <p class="text-sm font-black text-slate-900 leading-tight truncate">
            {{ formatRupiah(summary.totalRupiah) }}
            <span class="text-[9px] font-bold text-slate-500">· rata2 {{ formatRupiahCompact(summary.rataRataRupiahPerUnit) }}/unit</span>
          </p>
        </div>
        <div class="w-24 text-right shrink-0">
          <p class="text-[10px] font-extrabold text-blue-700">{{ summary.unitMasuk }} unit</p>
          <div class="w-full h-1.5 bg-blue-100 rounded-full overflow-hidden mt-0.5">
            <div class="h-full bg-gradient-to-r from-blue-600 to-indigo-500 rounded-full transition-all duration-300" :style="{ width: `${summary.rupiahPersen}%` }"></div>
          </div>
        </div>
      </div>

      <!-- 3. OVI BERJENJANG -->
      <div class="bg-gradient-to-r from-white via-violet-50/50 to-purple-50/60 rounded-2xl border border-violet-200/80 px-3 py-2 space-y-1.5 shadow-2xs">
        <div class="flex items-center justify-between">
          <div>
            <p class="text-[9px] font-extrabold uppercase tracking-wider bg-gradient-to-r from-violet-700 to-fuchsia-600 bg-clip-text text-transparent">
              3. OVI Berjenjang · {{ summary.belumDatangOviCount }} Belum Datang vs {{ summary.resolvedDueOviCount }} Selesai
            </p>
            <p class="text-sm font-black text-slate-900 leading-tight">
              {{ summary.belumDatangOviCount }} <span class="text-[10px] font-bold text-rose-600">belum datang</span>
              <span class="text-[10px] font-bold text-slate-500"> / {{ summary.totalOviJatuhTempo }} jatuh tempo</span>
            </p>
          </div>
          <div class="w-24 text-right">
            <p class="text-[10px] font-extrabold text-violet-700">{{ summary.oviPersen }}%</p>
            <div class="w-full h-1.5 bg-violet-100 rounded-full overflow-hidden mt-0.5">
              <div class="h-full bg-gradient-to-r from-violet-600 to-fuchsia-500 rounded-full transition-all duration-300" :style="{ width: `${summary.oviPersen}%` }"></div>
            </div>
          </div>
        </div>

        <div v-if="pendingDueOviList.length" class="pt-1 border-t border-violet-100 space-y-1 max-h-28 overflow-y-auto">
          <div
            v-for="ovi in pendingDueOviList"
            :key="ovi.id"
            class="bg-white/90 border border-rose-200/80 rounded-xl px-2 py-1 flex flex-wrap items-center justify-between gap-1.5 text-[9px]"
          >
            <div class="min-w-0">
              <span class="font-extrabold text-rose-700 uppercase">
                {{ ovi.no_polisi }} · {{ ovi.nama_customer }}
              </span>
              <span class="text-slate-500 block truncate">
                Target: {{ getOviDueDate(ovi) || '-' }} · {{ ovi.rencana_kegiatan || ovi.jasa || 'OVI' }}
              </span>
            </div>
            <div class="flex items-center gap-1 shrink-0">
              <button
                type="button"
                @click="openSaOptionForOvi(ovi, 'Pengerjaan di Luar')"
                class="px-1.5 py-0.5 rounded-md bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200 font-bold cursor-pointer"
              >
                1. Pengerjaan di Luar
              </button>
              <button
                type="button"
                @click="openSaOptionForOvi(ovi, 'Others (Input Manual)')"
                class="px-1.5 py-0.5 rounded-md bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold cursor-pointer"
              >
                2. Others (Input Manual)
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <div class="bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/80 px-3 py-2 shadow-2xs space-y-1.5 shrink-0">
      <div class="flex items-center justify-between">
        <span class="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
          GRAFIK PENCAPAIAN
        </span>
      </div>

      <div class="space-y-1.5">
        <div v-for="bar in horizontalBars" :key="bar.key" class="space-y-0.5">
          <div class="flex items-center justify-between text-[9px] font-extrabold gap-2">
            <span class="text-slate-700 truncate">{{ bar.label }}</span>
            <span class="px-1.5 py-0.5 rounded-md border shrink-0" :class="bar.badgeClass">
              {{ bar.valueText }}
            </span>
          </div>
          <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden p-[1px]">
            <div
              class="h-full rounded-full bg-gradient-to-r transition-all duration-500"
              :class="bar.gradientClass"
              :style="{ width: `${bar.percent}%` }"
            ></div>
          </div>
        </div>
      </div>
    </div>

    <div class="flex-1 min-h-0 bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/80 p-2 shadow-2xs flex flex-col overflow-hidden">
      <div class="flex items-center justify-between px-1 pb-1 border-b border-slate-100 shrink-0">
        <span class="text-[10px] font-extrabold text-slate-800 uppercase">
          Unit Hadir ({{ summary.unitMasuk }} Unit)
        </span>
        <span class="text-[10px] font-extrabold bg-gradient-to-r from-emerald-600 to-teal-600 bg-clip-text text-transparent">
          {{ formatRupiah(summary.totalRupiah) }}
        </span>
      </div>

      <div class="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-100">
        <div
          v-for="item in hadirUnitsList"
          :key="item.id"
          class="py-1.5 px-1 flex items-center justify-between gap-2 text-[10px]"
        >
          <div class="min-w-0">
            <p class="font-extrabold text-slate-900 uppercase truncate">
              {{ item.no_polisi }} <span class="font-semibold text-slate-500">· {{ item.nama_customer }}</span>
            </p>
            <p class="text-[9px] text-slate-400 uppercase truncate">
              {{ item.tanggal }} · {{ item.status }} · {{ item.jasa }}
            </p>
          </div>
          <div class="flex items-center gap-1.5 shrink-0">
            <span class="font-extrabold text-slate-900">{{ formatRupiah(item.nominal) }}</span>
            <button
              type="button"
              @click="openEditModal(item)"
              class="px-1.5 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[9px] cursor-pointer"
            >
              Edit
            </button>
            <button
              type="button"
              @click="deleteArrival(item)"
              class="px-1.5 py-0.5 rounded-md bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold text-[9px] cursor-pointer"
            >
              Hapus
            </button>
          </div>
        </div>

        <div v-if="!hadirUnitsList.length" class="h-full flex items-center justify-center text-center px-2">
          <p class="text-[10px] text-slate-400">
            {{ summary.unitMasuk }} unit kedatangan tercatat. Klik <strong>+ Tambah</strong> untuk mencatat unit hadir baru.
          </p>
        </div>
      </div>

      <div class="pt-1 border-t border-slate-100 text-center shrink-0">
        <p class="text-[8px] font-medium text-slate-600">
          @2026 Fathin Fikry dev. All rights reserved
        </p>
      </div>
    </div>

    <div
      v-if="isModalOpen"
      class="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-2xs flex items-center justify-center p-3"
    >
      <div class="bg-white rounded-2xl border border-slate-200 w-full max-w-sm p-3.5 space-y-2.5 shadow-xl text-xs">
        <div class="flex items-center justify-between border-b border-slate-100 pb-1.5">
          <h4 class="font-extrabold text-slate-900">
            {{ editingId ? 'Edit Kedatangan' : 'Catat Kedatangan / OVI' }}
          </h4>
          <button type="button" @click="isModalOpen = false" class="text-slate-400 font-bold cursor-pointer">✕</button>
        </div>

        <div class="grid grid-cols-2 gap-2">
          <div>
            <label class="text-[9px] font-bold text-slate-600 uppercase">No. Polisi *</label>
            <input
              v-model="form.no_polisi"
              @input="onPlateAutocomplete"
              list="ovi-plates-horiz"
              placeholder="B1633RKN"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 font-bold uppercase text-[11px]"
            />
            <datalist id="ovi-plates-horiz">
              <option v-for="ovi in oviReferenceList" :key="ovi.id" :value="ovi.no_polisi">
                {{ ovi.nama_customer }} - {{ formatRupiah(ovi.nominal) }}
              </option>
            </datalist>
          </div>

          <div>
            <label class="text-[9px] font-bold text-slate-600 uppercase">Pilihan SA</label>
            <select
              v-model="form.sumber_ovi"
              @change="form.status = form.sumber_ovi"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 font-bold text-[11px]"
            >
              <option value="Hadir">Hadir di Bengkel</option>
              <option value="Pengerjaan di Luar">1. Pengerjaan di Luar</option>
              <option value="Others (Input Manual)">2. Others (Input Manual)</option>
            </select>
          </div>

          <div class="col-span-2">
            <label class="text-[9px] font-bold text-slate-600 uppercase">Customer</label>
            <input
              v-model="form.nama_customer"
              @input="form.nama_customer = String(form.nama_customer || '').toUpperCase()"
              placeholder="NAMA CUSTOMER"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 uppercase text-[11px]"
            />
          </div>

          <div class="col-span-2">
            <label class="text-[9px] font-bold text-slate-600 uppercase">Jasa / Rencana OVI</label>
            <input
              v-model="form.jasa"
              @input="form.jasa = String(form.jasa || '').toUpperCase()"
              placeholder="SERVIS BERKALA / OVI"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 uppercase text-[11px]"
            />
          </div>

          <div v-if="form.sumber_ovi === 'Others (Input Manual)'" class="col-span-2">
            <label class="text-[9px] font-bold text-indigo-700 uppercase">Catatan / Keterangan Manual SA *</label>
            <input
              v-model="form.catatan_manual"
              @input="form.catatan_manual = String(form.catatan_manual || '').toUpperCase()"
              placeholder="CONTOH: RESCHEDULE / KONFIRMASI SA / PART INDEN"
              class="mt-0.5 w-full bg-indigo-50/50 border border-indigo-300 rounded-lg px-2 py-1 uppercase text-[11px]"
            />
          </div>

          <div>
            <label class="text-[9px] font-bold text-slate-600 uppercase">Tanggal</label>
            <input
              type="date"
              v-model="form.tanggal"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-[11px]"
            />
          </div>

          <div>
            <label class="text-[9px] font-bold text-slate-600 uppercase">Nominal (Rp)</label>
            <input
              type="text"
              :value="nominalInputText"
              @input="onNominalInput"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 font-bold text-[11px]"
            />
          </div>
        </div>

        <div class="flex justify-end gap-1.5 pt-2 border-t border-slate-100">
          <button
            type="button"
            @click="isModalOpen = false"
            class="px-3 py-1 rounded-lg border border-slate-300 text-[11px] font-bold text-slate-600 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            @click="saveArrival"
            class="px-3 py-1 rounded-lg bg-gradient-to-r from-blue-600 to-indigo-600 text-white text-[11px] font-bold cursor-pointer"
          >
            Simpan
          </button>
        </div>
      </div>
    </div>
  </div>
</template>