<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'

const props = defineProps({
  totalReportsOverride: {
    type: Number,
    default: null
  }
})

const selectedDate = ref(new Date().toISOString().slice(0, 10))
const chartOrientation = ref('vertical') // 'vertical' | 'horizontal'
const chartMetric = ref('both') // 'both' | 'unit' | 'rupiah'
const searchQuery = ref('')
const statusFilter = ref('ALL')
const isModalOpen = ref(false)
const editingId = ref(null)
const statusBanner = ref({ text: '', type: '' })

const arrivals = ref([])
const oviReferenceList = ref([])
const totalReportsCount = ref(74)

const form = reactive({
  no_polisi: '',
  nama_customer: '',
  jasa: '',
  tanggal: new Date().toISOString().slice(0, 10),
  jam: '08:30',
  nominal: 0,
  status: 'Hadir'
})

const nominalInputText = ref('Rp 0')

const STATUS_STYLES = {
  Hadir: {
    label: 'Hadir',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    dot: 'bg-emerald-500'
  },
  Terjadwal: {
    label: 'Terjadwal',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
    dot: 'bg-sky-500'
  },
  Reschedule: {
    label: 'Reschedule',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
    dot: 'bg-amber-500'
  },
  Batal: {
    label: 'Batal',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
    dot: 'bg-rose-500'
  }
}

function getActiveProfile() {
  try {
    return JSON.parse(localStorage.getItem('active_profile')) || null
  } catch {
    return null
  }
}

function getStorageKey() {
  const profile = getActiveProfile()
  return `ovi_arrivals_${profile?.id || 'default'}`
}

function formatRupiah(val) {
  const num = Number(val || 0)
  return 'Rp ' + (Number.isFinite(num) ? num : 0).toLocaleString('id-ID')
}

function formatRupiahCompact(val) {
  const num = Number(val || 0)
  if (num >= 1_000_000_000) return `Rp ${(num / 1_000_000_000).toFixed(1)} M`
  if (num >= 1_000_000) return `Rp ${(num / 1_000_000).toFixed(1)} Jt`
  if (num >= 1_000) return `Rp ${Math.round(num / 1_000)} Rb`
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

function persistLocalArrivals(list) {
  try {
    localStorage.setItem(getStorageKey(), JSON.stringify(list))
  } catch (err) {
    console.error('Gagal menyimpan data kedatangan lokal:', err)
  }
}

function readLocalArrivals() {
  try {
    const parsed = JSON.parse(localStorage.getItem(getStorageKey()) || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function readLocalOviReferences() {
  const merged = []
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.startsWith('ovi_remappings_')) {
        const list = JSON.parse(localStorage.getItem(key) || '[]')
        if (Array.isArray(list)) merged.push(...list)
      }
    }
  } catch (err) {
    console.warn('Gagal membaca referensi OVI:', err)
  }
  return merged
}

async function loadInitialData() {
  const profile = getActiveProfile()
  const localArrivals = readLocalArrivals()
  const localOvi = readLocalOviReferences()
  oviReferenceList.value = localOvi

  if (props.totalReportsOverride !== null) {
    totalReportsCount.value = props.totalReportsOverride
  } else if (profile?.id) {
    try {
      const { count, error } = await supabase
        .from('inspeksi')
        .select('id', { count: 'exact', head: true })
        .eq('id_profile', profile.id)
      if (!error && typeof count === 'number' && count > 0) {
        totalReportsCount.value = count
      }
    } catch {
      // tetap gunakan default kumulatif
    }
  }

  if (profile?.id) {
    try {
      const { data, error } = await supabase
        .from('ovi_arrivals')
        .select('*')
        .eq('id_profile', profile.id)
        .order('tanggal', { ascending: false })

      if (!error && Array.isArray(data)) {
        const map = new Map()
        for (const item of localArrivals) if (item?.id) map.set(String(item.id), item)
        for (const item of data) if (item?.id) map.set(String(item.id), item)
        arrivals.value = Array.from(map.values())
        persistLocalArrivals(arrivals.value)
        return
      }
    } catch {
      // fallback ke localStorage
    }
  }

  arrivals.value = localArrivals
}

const arrivalsOnSelectedDate = computed(() => {
  return arrivals.value.filter(
    (item) => String(item.tanggal || '').slice(0, 10) === selectedDate.value
  )
})

const filteredArrivals = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  return arrivalsOnSelectedDate.value.filter((item) => {
    const matchStatus = statusFilter.value === 'ALL' || item.status === statusFilter.value
    const matchQuery =
      !q ||
      String(item.no_polisi || '').toLowerCase().includes(q) ||
      String(item.nama_customer || '').toLowerCase().includes(q) ||
      String(item.jasa || '').toLowerCase().includes(q)
    return matchStatus && matchQuery
  })
})

// Metrik KPI Utama:
// 1. Unit Masuk (Kedatangan) di posisi paling atas / pertama
// 2. Total Rupiah Sudah Dicapai tepat di bawahnya
const kpiSummary = computed(() => {
  const allRows = arrivals.value
  const totalLaporan = Math.max(Number(totalReportsCount.value || 0), allRows.length, 1)

  const hadirKumulatif = allRows.filter((r) => r.status === 'Hadir').length
  const hadirHariIni = arrivalsOnSelectedDate.value.filter((r) => r.status === 'Hadir').length
  const terjadwalHariIni = arrivalsOnSelectedDate.value.filter(
    (r) => r.status === 'Terjadwal'
  ).length

  const persentaseCapaian = Math.min(100, Math.round((hadirKumulatif / totalLaporan) * 100))
  const sisaTargetUnit = Math.max(0, totalLaporan - hadirKumulatif)

  const rupiahRealisasi = allRows
    .filter((r) => r.status === 'Hadir')
    .reduce((acc, r) => acc + Number(r.nominal || 0), 0)

  const rupiahHariIni = arrivalsOnSelectedDate.value
    .filter((r) => r.status === 'Hadir')
    .reduce((acc, r) => acc + Number(r.nominal || 0), 0)

  const rupiahPotensi = allRows
    .filter((r) => r.status !== 'Batal')
    .reduce((acc, r) => acc + Number(r.nominal || 0), 0)

  const rupiahPersen =
    rupiahPotensi > 0 ? Math.min(100, Math.round((rupiahRealisasi / rupiahPotensi) * 100)) : 0

  return {
    totalLaporan,
    hadirKumulatif,
    hadirHariIni,
    terjadwalHariIni,
    persentaseCapaian,
    sisaTargetUnit,
    rupiahRealisasi,
    rupiahHariIni,
    rupiahPotensi,
    rupiahPersen
  }
})

// Data Grafik Batang Dinamis
const chartSeries = computed(() => {
  const dateRows = arrivalsOnSelectedDate.value

  if (dateRows.length > 0) {
    const maxNominal = Math.max(...dateRows.map((r) => Number(r.nominal || 0)), 1)
    return dateRows.slice(0, 7).map((row) => {
      const nom = Number(row.nominal || 0)
      const isHadir = row.status === 'Hadir'
      return {
        id: row.id,
        label: row.no_polisi || 'UNIT',
        subLabel: row.nama_customer || row.status,
        unitCount: isHadir ? 1 : 0,
        unitPercent: isHadir ? 100 : 45,
        nominal: nom,
        rupiahPercent: Math.max(12, Math.round((nom / maxNominal) * 100)),
        status: row.status
      }
    })
  }

  return [
    {
      id: 'bar-hadir',
      label: 'Unit Masuk (Hadir)',
      subLabel: `${kpiSummary.value.hadirKumulatif} org`,
      unitCount: kpiSummary.value.hadirKumulatif,
      unitPercent: Math.max(12, kpiSummary.value.persentaseCapaian),
      nominal: kpiSummary.value.rupiahRealisasi,
      rupiahPercent: Math.max(12, kpiSummary.value.rupiahPersen),
      status: 'Hadir'
    },
    {
      id: 'bar-laporan',
      label: 'Total Laporan OVI',
      subLabel: `${kpiSummary.value.totalLaporan} org`,
      unitCount: kpiSummary.value.totalLaporan,
      unitPercent: 100,
      nominal: kpiSummary.value.rupiahPotensi,
      rupiahPercent: 100,
      status: 'Terjadwal'
    },
    {
      id: 'bar-sisa',
      label: 'Sisa Target',
      subLabel: `${kpiSummary.value.sisaTargetUnit} org`,
      unitCount: kpiSummary.value.sisaTargetUnit,
      unitPercent: Math.max(12, 100 - kpiSummary.value.persentaseCapaian),
      nominal: Math.max(0, kpiSummary.value.rupiahPotensi - kpiSummary.value.rupiahRealisasi),
      rupiahPercent: Math.max(12, 100 - kpiSummary.value.rupiahPersen),
      status: 'Reschedule'
    }
  ]
})

function openAddModal() {
  editingId.value = null
  form.no_polisi = ''
  form.nama_customer = ''
  form.jasa = ''
  form.tanggal = selectedDate.value
  form.jam = '09:00'
  form.nominal = 0
  nominalInputText.value = 'Rp 0'
  form.status = 'Hadir'
  isModalOpen.value = true
}

function openEditModal(item) {
  editingId.value = item.id
  form.no_polisi = item.no_polisi || ''
  form.nama_customer = item.nama_customer || ''
  form.jasa = item.jasa || ''
  form.tanggal = String(item.tanggal || selectedDate.value).slice(0, 10)
  form.jam = item.jam || '09:00'
  form.nominal = Number(item.nominal || 0)
  nominalInputText.value = formatRupiah(form.nominal)
  form.status = item.status || 'Hadir'
  isModalOpen.value = true
}

function onPlateAutocomplete() {
  const clean = form.no_polisi.replace(/\s+/g, '').toUpperCase()
  if (!clean) return
  const matched = oviReferenceList.value.find(
    (item) => String(item.no_polisi || '').replace(/\s+/g, '').toUpperCase() === clean
  )
  if (matched) {
    if (!form.nama_customer) form.nama_customer = matched.nama_customer || ''
    if (!form.jasa) form.jasa = matched.jasa || ''
    if (!form.nominal && Number(matched.nominal) > 0) {
      form.nominal = Number(matched.nominal)
      nominalInputText.value = formatRupiah(form.nominal)
    }
  }
}

async function saveArrival() {
  if (!form.no_polisi.trim()) {
    statusBanner.value = { text: 'No. Polisi wajib diisi.', type: 'error' }
    return
  }

  const profile = getActiveProfile()
  const payload = {
    id:
      editingId.value ||
      (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `arr-${Date.now()}`),
    id_profile: profile?.id || null,
    no_polisi: form.no_polisi.trim().toUpperCase(),
    nama_customer: form.nama_customer.trim() || 'Pelanggan Umum',
    jasa: form.jasa.trim() || 'Servis Berkala / OVI',
    tanggal: form.tanggal || selectedDate.value,
    jam: form.jam || '09:00',
    nominal: Number(form.nominal || 0),
    status: form.status
  }

  if (editingId.value) {
    arrivals.value = arrivals.value.map((r) =>
      String(r.id) === String(editingId.value) ? payload : r
    )
  } else {
    arrivals.value = [payload, ...arrivals.value]
  }
  persistLocalArrivals(arrivals.value)

  if (profile?.id) {
    try {
      await supabase.from('ovi_arrivals').upsert([payload])
    } catch {
      // tetap tersimpan lokal
    }
  }

  isModalOpen.value = false
  statusBanner.value = {
    text: `Data kedatangan ${payload.no_polisi} (${formatRupiah(payload.nominal)}) berhasil disimpan.`,
    type: 'success'
  }
}

async function toggleQuickStatus(item) {
  const order = ['Terjadwal', 'Hadir', 'Reschedule', 'Batal']
  const nextStatus = order[(order.indexOf(item.status) + 1) % order.length]
  const updatedItem = { ...item, status: nextStatus }

  arrivals.value = arrivals.value.map((r) => (String(r.id) === String(item.id) ? updatedItem : r))
  persistLocalArrivals(arrivals.value)

  try {
    await supabase.from('ovi_arrivals').update({ status: nextStatus }).eq('id', item.id)
  } catch {
    // abaikan jika offline
  }
}

async function deleteArrival(item) {
  if (!window.confirm(`Hapus data kedatangan ${item.no_polisi}?`)) return
  arrivals.value = arrivals.value.filter((r) => String(r.id) !== String(item.id))
  persistLocalArrivals(arrivals.value)

  try {
    await supabase.from('ovi_arrivals').delete().eq('id', item.id)
  } catch {
    // abaikan jika offline
  }

  statusBanner.value = {
    text: `Data kedatangan ${item.no_polisi} telah dihapus.`,
    type: 'success'
  }
}

onMounted(loadInitialData)
</script>

<template>
  <div class="w-full min-h-full bg-slate-50/80 p-3 md:p-5 space-y-4 font-sans text-slate-800">
    <!-- Header Kontrol -->
    <div class="bg-white rounded-2xl border border-slate-200/80 p-3.5 md:p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
      <div>
        <div class="flex items-center gap-2">
          <span class="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
          <h2 class="text-sm md:text-base font-extrabold text-slate-900 tracking-tight">
            Kedatangan Pelanggan & Pencapaian Rupiah
          </h2>
        </div>
        <p class="text-[11px] text-slate-500 mt-0.5">
          Urutan hierarki: Unit Masuk (Kedatangan) di atas diikuti realisasi Total Rupiah yang sudah dicapai
        </p>
      </div>

      <div class="flex items-center gap-2">
        <input
          type="date"
          v-model="selectedDate"
          class="bg-slate-50 hover:bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:border-blue-600 transition"
        />

        <button
          type="button"
          @click="openAddModal"
          class="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold shadow-xs flex items-center gap-1.5 cursor-pointer transition"
        >
          <span>+ Tambah</span>
        </button>
      </div>
    </div>

    <!-- Banner Status -->
    <div
      v-if="statusBanner.text"
      class="px-3.5 py-2.5 rounded-xl border text-xs font-bold flex items-center justify-between"
      :class="statusBanner.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'"
    >
      <span>{{ statusBanner.text }}</span>
      <button type="button" @click="statusBanner.text = ''" class="text-[11px] opacity-70 hover:opacity-100 cursor-pointer">
        Tutup
      </button>
    </div>

    <!-- HIERARKI UTAMA:
         1. ATAS: UNIT MASUK (KEDATANGAN)
         2. TEPAT DI BAWAHNYA: TOTAL RUPIAH YANG SUDAH DICAPAI
         3. DIIKUTI: TOTAL LAPORAN & PERSENTASE CAPAIAN -->
    <div class="space-y-3">
      <!-- Baris 1 (Paling Atas): UNIT MASUK (KEDATANGAN) -->
      <div class="bg-gradient-to-r from-emerald-600 via-teal-600 to-emerald-700 text-white rounded-2xl p-4 shadow-sm">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-emerald-100">
              1 · Unit Masuk (Kedatangan Kumulatif)
            </span>
            <div class="mt-1 flex items-baseline gap-2">
              <span class="text-3xl font-black tracking-tight">{{ kpiSummary.hadirKumulatif }}</span>
              <span class="text-xs font-bold text-emerald-100">unit / org masuk</span>
            </div>
            <p class="text-[11px] text-emerald-100/90 mt-1">
              Masuk tanggal {{ selectedDate }}: <strong>+{{ kpiSummary.hadirHariIni }} unit</strong> · Terjadwal: <strong>{{ kpiSummary.terjadwalHariIni }} unit</strong>
            </p>
          </div>

          <div class="text-right">
            <span class="px-3 py-1 rounded-full bg-white/15 border border-white/25 text-xs font-extrabold">
              Capaian Unit: {{ kpiSummary.persentaseCapaian }}%
            </span>
            <p class="text-[10px] text-emerald-100 mt-1.5">
              Target {{ kpiSummary.totalLaporan }} org · Sisa {{ kpiSummary.sisaTargetUnit }} org
            </p>
          </div>
        </div>

        <div class="mt-3 w-full h-2 bg-black/20 rounded-full overflow-hidden">
          <div
            class="h-full bg-white rounded-full transition-all duration-500"
            :style="{ width: `${kpiSummary.persentaseCapaian}%` }"
          ></div>
        </div>
      </div>

      <!-- Baris 2 (Tepat di Bawah Unit Masuk): TOTAL RUPIAH YANG SUDAH DICAPAI -->
      <div class="bg-white rounded-2xl border-2 border-blue-200/90 p-4 shadow-2xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-blue-700">
              2 · Total Rupiah Sudah Dicapai (Realisasi Hadir)
            </span>
            <div class="mt-1 flex items-baseline gap-2">
              <span class="text-2xl md:text-3xl font-black text-slate-900 tracking-tight">
                {{ formatRupiah(kpiSummary.rupiahRealisasi) }}
              </span>
              <span class="text-xs font-bold text-blue-600">
                ({{ kpiSummary.rupiahPersen }}% dari potensi)
              </span>
            </div>
            <p class="text-[11px] text-slate-500 mt-1">
              Realisasi tanggal {{ selectedDate }}: <strong class="text-slate-800">{{ formatRupiah(kpiSummary.rupiahHariIni) }}</strong> · Potensi total: <strong class="text-slate-800">{{ formatRupiah(kpiSummary.rupiahPotensi) }}</strong>
            </p>
          </div>

          <div class="px-3 py-1.5 rounded-xl bg-blue-50 border border-blue-200 text-right">
            <p class="text-[9px] font-bold uppercase text-blue-600">Selisih Potensi</p>
            <p class="text-xs font-extrabold text-blue-900">
              {{ formatRupiah(Math.max(0, kpiSummary.rupiahPotensi - kpiSummary.rupiahRealisasi)) }}
            </p>
          </div>
        </div>

        <div class="mt-3 w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <div
            class="h-full bg-gradient-to-r from-blue-600 to-indigo-600 rounded-full transition-all duration-500"
            :style="{ width: `${kpiSummary.rupiahPersen}%` }"
          ></div>
        </div>
      </div>

      <!-- Baris 3: Metrik Pendukung (Total Laporan & Persentase Kumulatif) -->
      <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div class="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-slate-500">
              Total Laporan OVI
            </span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-600">
              Kumulatif
            </span>
          </div>
          <div class="mt-1.5 flex items-baseline gap-1.5">
            <span class="text-2xl font-black text-slate-900">{{ kpiSummary.totalLaporan }}</span>
            <span class="text-xs font-bold text-slate-500">org</span>
          </div>
          <p class="text-[10px] text-slate-500 mt-1">
            Belum hadir: <strong class="text-slate-700">{{ kpiSummary.sisaTargetUnit }} org</strong>
          </p>
          <div class="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div class="h-full bg-slate-400 rounded-full w-full"></div>
          </div>
        </div>

        <div class="bg-white rounded-2xl border border-indigo-200/90 p-3.5 shadow-2xs">
          <div class="flex items-center justify-between">
            <span class="text-[10px] font-extrabold uppercase tracking-wider text-indigo-700">
              Persentase Kedatangan
            </span>
            <span class="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              Rasio Hadir
            </span>
          </div>
          <div class="mt-1.5 flex items-baseline gap-1.5">
            <span class="text-2xl font-black text-indigo-600">{{ kpiSummary.persentaseCapaian }}%</span>
            <span class="text-xs font-bold text-slate-500">tercapai</span>
          </div>
          <p class="text-[10px] text-slate-500 mt-1">
            {{ kpiSummary.hadirKumulatif }} hadir dari {{ kpiSummary.totalLaporan }} total laporan
          </p>
          <div class="mt-2 w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              class="h-full bg-gradient-to-r from-indigo-600 to-violet-500 rounded-full transition-all duration-500"
              :style="{ width: `${kpiSummary.persentaseCapaian}%` }"
            ></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Grafik Batang Dinamis (Vertikal & Kesamping/Horizontal) -->
    <div class="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-2xs space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 class="text-xs md:text-sm font-extrabold text-slate-900">
            Visualisasi Grafik Pencapaian (Unit Masuk & Total Rupiah)
          </h3>
          <p class="text-[10px] text-slate-500">
            Beralih cepat antara grafik batang vertikal dan grafik batang kesamping sesuai kebutuhan analisis
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-1.5">
          <!-- Filter Metrik -->
          <div class="flex items-center bg-slate-100 p-0.5 rounded-xl text-[10px] font-bold">
            <button
              type="button"
              @click="chartMetric = 'both'"
              class="px-2.5 py-1 rounded-lg transition cursor-pointer"
              :class="chartMetric === 'both' ? 'bg-white text-slate-900 shadow-2xs' : 'text-slate-600'"
            >
              Semua
            </button>
            <button
              type="button"
              @click="chartMetric = 'unit'"
              class="px-2.5 py-1 rounded-lg transition cursor-pointer"
              :class="chartMetric === 'unit' ? 'bg-white text-emerald-700 shadow-2xs' : 'text-slate-600'"
            >
              Unit
            </button>
            <button
              type="button"
              @click="chartMetric = 'rupiah'"
              class="px-2.5 py-1 rounded-lg transition cursor-pointer"
              :class="chartMetric === 'rupiah' ? 'bg-white text-blue-700 shadow-2xs' : 'text-slate-600'"
            >
              Rupiah
            </button>
          </div>

          <!-- Switcher Batang Vertikal vs Batang Kesamping -->
          <div class="flex items-center bg-slate-100 p-0.5 rounded-xl text-[10px] font-bold">
            <button
              type="button"
              @click="chartOrientation = 'vertical'"
              class="px-2.5 py-1 rounded-lg transition cursor-pointer"
              :class="chartOrientation === 'vertical' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600'"
            >
              Batang Vertikal
            </button>
            <button
              type="button"
              @click="chartOrientation = 'horizontal'"
              class="px-2.5 py-1 rounded-lg transition cursor-pointer"
              :class="chartOrientation === 'horizontal' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600'"
            >
              Batang Kesamping
            </button>
          </div>
        </div>
      </div>

      <!-- Legenda -->
      <div class="flex items-center gap-4 text-[10px] font-bold text-slate-600">
        <div v-if="chartMetric !== 'rupiah'" class="flex items-center gap-1.5">
          <span class="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block"></span>
          <span>Unit Masuk (Atas)</span>
        </div>
        <div v-if="chartMetric !== 'unit'" class="flex items-center gap-1.5">
          <span class="w-2.5 h-2.5 rounded-xs bg-blue-600 inline-block"></span>
          <span>Total Rupiah Tercapai (Bawah)</span>
        </div>
      </div>

      <!-- GRAFIK BATANG VERTIKAL -->
      <div
        v-if="chartOrientation === 'vertical'"
        class="pt-4 pb-1 px-2 border border-slate-100 rounded-xl bg-slate-50/50"
      >
        <div class="h-44 flex items-end justify-around gap-3 border-b border-slate-200 px-2">
          <div
            v-for="bar in chartSeries"
            :key="bar.id"
            class="flex-1 max-w-[96px] h-full flex flex-col justify-end items-center group"
          >
            <div class="text-[9px] font-extrabold text-slate-700 text-center mb-1 leading-tight">
              <span v-if="chartMetric !== 'rupiah'" class="block text-emerald-700">
                {{ bar.unitCount }} unit
              </span>
              <span v-if="chartMetric !== 'unit'" class="block text-blue-700">
                {{ formatRupiahCompact(bar.nominal) }}
              </span>
            </div>

            <div class="w-full flex items-end justify-center gap-1 h-28">
              <div
                v-if="chartMetric !== 'rupiah'"
                class="flex-1 max-w-[26px] bg-gradient-to-t from-emerald-600 to-emerald-400 rounded-t-lg transition-all duration-500 group-hover:brightness-105"
                :style="{ height: `${bar.unitPercent}%` }"
              ></div>
              <div
                v-if="chartMetric !== 'unit'"
                class="flex-1 max-w-[26px] bg-gradient-to-t from-blue-600 to-sky-400 rounded-t-lg transition-all duration-500 group-hover:brightness-105"
                :style="{ height: `${bar.rupiahPercent}%` }"
              ></div>
            </div>
          </div>
        </div>

        <div class="flex items-start justify-around gap-3 pt-2 px-2">
          <div
            v-for="bar in chartSeries"
            :key="`${bar.id}-lbl`"
            class="flex-1 max-w-[96px] text-center"
          >
            <p class="text-[10px] font-extrabold text-slate-800 truncate">{{ bar.label }}</p>
            <p class="text-[9px] text-slate-500 truncate">{{ bar.subLabel }}</p>
          </div>
        </div>
      </div>

      <!-- GRAFIK BATANG KESAMPING (HORIZONTAL: Unit di Atas, Rupiah tepat di Bawahnya) -->
      <div
        v-else
        class="p-3 border border-slate-100 rounded-xl bg-slate-50/50 space-y-3"
      >
        <div
          v-for="bar in chartSeries"
          :key="`${bar.id}-horiz`"
          class="bg-white p-2.5 rounded-xl border border-slate-200/70 space-y-1.5"
        >
          <div class="flex items-center justify-between text-[11px]">
            <div>
              <span class="font-extrabold text-slate-900">{{ bar.label }}</span>
              <span class="text-slate-500 ml-1.5 text-[10px]">({{ bar.subLabel }})</span>
            </div>
            <div class="text-right font-extrabold text-[10px] leading-tight">
              <div v-if="chartMetric !== 'rupiah'" class="text-emerald-700">
                Unit Masuk: {{ bar.unitCount }} Unit
              </div>
              <div v-if="chartMetric !== 'unit'" class="text-blue-700">
                Rupiah: {{ formatRupiah(bar.nominal) }}
              </div>
            </div>
          </div>

          <!-- Batang Kesamping Atas: Unit Masuk -->
          <div v-if="chartMetric !== 'rupiah'" class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              class="h-full bg-gradient-to-r from-emerald-500 to-teal-400 rounded-full transition-all duration-500"
              :style="{ width: `${bar.unitPercent}%` }"
            ></div>
          </div>

          <!-- Batang Kesamping Bawah: Total Rupiah -->
          <div v-if="chartMetric !== 'unit'" class="w-full h-2.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              class="h-full bg-gradient-to-r from-blue-600 to-sky-400 rounded-full transition-all duration-500"
              :style="{ width: `${bar.rupiahPercent}%` }"
            ></div>
          </div>
        </div>
      </div>
    </div>

    <!-- Tabel Rincian Kedatangan -->
    <div class="bg-white rounded-2xl border border-slate-200/90 p-3.5 md:p-4 shadow-2xs space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <h3 class="text-xs md:text-sm font-extrabold text-slate-900">
          Daftar Kedatangan Tanggal {{ selectedDate }} ({{ filteredArrivals.length }})
        </h3>

        <div class="flex items-center gap-2 flex-1 sm:flex-initial justify-end">
          <input
            v-model="searchQuery"
            placeholder="Cari no. polisi, nama, jasa..."
            class="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 w-full sm:w-52 focus:bg-white focus:outline-none focus:border-blue-600"
          />
          <select
            v-model="statusFilter"
            class="bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs font-bold text-slate-700"
          >
            <option value="ALL">Semua Status</option>
            <option value="Hadir">Hadir</option>
            <option value="Terjadwal">Terjadwal</option>
            <option value="Reschedule">Reschedule</option>
            <option value="Batal">Batal</option>
          </select>
        </div>
      </div>

      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-100/80 border-b border-slate-200 text-[10px] font-extrabold text-slate-600 uppercase">
              <th class="py-2.5 px-3">No. Polisi & Customer</th>
              <th class="py-2.5 px-3">Tanggal & Jam</th>
              <th class="py-2.5 px-3">Nominal (Rp)</th>
              <th class="py-2.5 px-3">Status</th>
              <th class="py-2.5 px-3 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-xs">
            <tr
              v-for="item in filteredArrivals"
              :key="item.id"
              class="hover:bg-slate-50/80 transition"
            >
              <td class="py-2.5 px-3">
                <p class="font-extrabold text-slate-900">{{ item.no_polisi }}</p>
                <p class="text-[11px] text-slate-500">{{ item.nama_customer }} · {{ item.jasa }}</p>
              </td>
              <td class="py-2.5 px-3 whitespace-nowrap text-slate-700 font-semibold">
                {{ item.tanggal }} <span class="text-slate-400">({{ item.jam || '08:30' }})</span>
              </td>
              <td class="py-2.5 px-3 whitespace-nowrap font-extrabold text-slate-900">
                {{ formatRupiah(item.nominal) }}
              </td>
              <td class="py-2.5 px-3 whitespace-nowrap">
                <button
                  type="button"
                  @click="toggleQuickStatus(item)"
                  title="Klik untuk ubah status cepat"
                  class="px-2.5 py-1 rounded-full border text-[10px] font-bold inline-flex items-center gap-1.5 cursor-pointer transition"
                  :class="STATUS_STYLES[item.status]?.badge || STATUS_STYLES.Terjadwal.badge"
                >
                  <span
                    class="w-1.5 h-1.5 rounded-full"
                    :class="STATUS_STYLES[item.status]?.dot || 'bg-slate-400'"
                  ></span>
                  <span>{{ item.status }}</span>
                </button>
              </td>
              <td class="py-2.5 px-3 text-right whitespace-nowrap space-x-1.5">
                <button
                  type="button"
                  @click="openEditModal(item)"
                  class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold text-[10px] cursor-pointer"
                >
                  Edit
                </button>
                <button
                  type="button"
                  @click="deleteArrival(item)"
                  class="px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold text-[10px] cursor-pointer"
                >
                  Hapus
                </button>
              </td>
            </tr>

            <tr v-if="!filteredArrivals.length">
              <td colspan="5" class="py-8 px-4 text-center">
                <p class="text-xs font-bold text-slate-600">
                  Belum ada data kedatangan pada tanggal {{ selectedDate }}.
                </p>
                <p class="text-[11px] text-slate-400 mt-1">
                  Klik tombol <strong class="text-blue-600">+ Tambah</strong> untuk mencatat unit masuk beserta nominal rupiahnya.
                </p>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- Modal Tambah / Edit Kedatangan -->
    <div
      v-if="isModalOpen"
      class="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-2xs flex items-center justify-center p-3"
    >
      <div class="bg-white rounded-2xl border border-slate-200 w-full max-w-md p-4 space-y-3 shadow-xl">
        <div class="flex items-center justify-between border-b border-slate-100 pb-2">
          <h4 class="text-sm font-extrabold text-slate-900">
            {{ editingId ? 'Edit Data Kedatangan' : 'Catat Unit Masuk / Kedatangan' }}
          </h4>
          <button
            type="button"
            @click="isModalOpen = false"
            class="text-xs font-bold text-slate-400 hover:text-slate-700 cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div class="grid grid-cols-2 gap-2.5 text-xs">
          <div>
            <label class="text-[10px] font-bold text-slate-600 uppercase">No. Polisi *</label>
            <input
              v-model="form.no_polisi"
              @input="onPlateAutocomplete"
              list="ovi-arrival-plates"
              placeholder="Contoh: B1633RKN"
              class="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 font-bold uppercase"
            />
            <datalist id="ovi-arrival-plates">
              <option v-for="ovi in oviReferenceList" :key="ovi.id" :value="ovi.no_polisi">
                {{ ovi.nama_customer }} - {{ formatRupiah(ovi.nominal) }}
              </option>
            </datalist>
          </div>

          <div>
            <label class="text-[10px] font-bold text-slate-600 uppercase">Status</label>
            <select
              v-model="form.status"
              class="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 font-bold"
            >
              <option value="Hadir">Hadir</option>
              <option value="Terjadwal">Terjadwal</option>
              <option value="Reschedule">Reschedule</option>
              <option value="Batal">Batal</option>
            </select>
          </div>

          <div class="col-span-2">
            <label class="text-[10px] font-bold text-slate-600 uppercase">Nama Customer</label>
            <input
              v-model="form.nama_customer"
              placeholder="Otomatis terisi jika ada di OVI"
              class="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5"
            />
          </div>

          <div class="col-span-2">
            <label class="text-[10px] font-bold text-slate-600 uppercase">Jasa / Pekerjaan</label>
            <input
              v-model="form.jasa"
              placeholder="Rincian pekerjaan servis"
              class="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5"
            />
          </div>

          <div>
            <label class="text-[10px] font-bold text-slate-600 uppercase">Tanggal</label>
            <input
              type="date"
              v-model="form.tanggal"
              class="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5"
            />
          </div>

          <div>
            <label class="text-[10px] font-bold text-slate-600 uppercase">Nominal (Rp)</label>
            <input
              type="text"
              :value="nominalInputText"
              @input="onNominalInput"
              class="mt-1 w-full bg-slate-50 border border-slate-300 rounded-xl px-2.5 py-1.5 font-bold"
            />
          </div>
        </div>

        <div class="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
          <button
            type="button"
            @click="isModalOpen = false"
            class="px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-bold text-slate-600 cursor-pointer"
          >
            Batal
          </button>
          <button
            type="button"
            @click="saveArrival"
            class="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
          >
            Simpan Kedatangan
          </button>
        </div>
      </div>
    </div>
  </div>
</template>