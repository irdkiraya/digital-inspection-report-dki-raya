<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'

const props = defineProps({
  totalReportsOverride: {
    type: Number,
    default: null
  }
})

const BASE_TOTAL_REPORTS = 74
const BASE_ARRIVED_UNITS = 16
const BASE_SAMPLE_NOMINAL = 1500000

const selectedDate = ref(new Date().toISOString().slice(0, 10))
const isModalOpen = ref(false)
const editingId = ref(null)
const statusBanner = ref({ text: '', type: '' })

const arrivals = ref([])
const oviReferenceList = ref([])
const totalReportsCount = ref(BASE_TOTAL_REPORTS)
const baseArrivedCount = ref(BASE_ARRIVED_UNITS)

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

  if (props.totalReportsOverride !== null && Number(props.totalReportsOverride) > 0) {
    totalReportsCount.value = Math.max(BASE_TOTAL_REPORTS, Number(props.totalReportsOverride))
  } else if (profile?.id) {
    try {
      const { count, error } = await supabase
        .from('inspeksi')
        .select('id', { count: 'exact', head: true })
        .eq('id_profile', profile.id)
      if (!error && typeof count === 'number' && count > 0) {
        totalReportsCount.value = Math.max(BASE_TOTAL_REPORTS, count)
      }
    } catch {
      totalReportsCount.value = BASE_TOTAL_REPORTS
    }
  }

  let remoteArrivals = []
  if (profile?.id) {
    try {
      const { data, error } = await supabase
        .from('ovi_arrivals')
        .select('*')
        .eq('id_profile', profile.id)
        .order('tanggal', { ascending: false })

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
  persistLocalArrivals(mergedArrivals)

  const hadirRecorded = mergedArrivals.filter((r) => r.status === 'Hadir').length
  baseArrivedCount.value = hadirRecorded >= BASE_ARRIVED_UNITS ? 0 : BASE_ARRIVED_UNITS - hadirRecorded
}

const hadirUnitsList = computed(() => {
  const hadirRows = arrivals.value.filter((item) => item.status === 'Hadir')
  const hadirSelected = hadirRows.filter(
    (item) => String(item.tanggal || '').slice(0, 10) === selectedDate.value
  )
  return hadirSelected.length > 0 ? hadirSelected : hadirRows
})

const summary = computed(() => {
  const totalLaporan = Math.max(Number(totalReportsCount.value || BASE_TOTAL_REPORTS), 1)
  const hadirRecorded = arrivals.value.filter((r) => r.status === 'Hadir').length
  const unitMasuk = baseArrivedCount.value + hadirRecorded
  const unitMasukPersen = Math.min(100, Math.round((unitMasuk / totalLaporan) * 100))

  // 2. Total Rupiah dari kedatangan (16 unit + data input hadir) vs jumlah kedatangan
  const nominalFromRows = arrivals.value
    .filter((r) => r.status === 'Hadir')
    .reduce((acc, r) => acc + Number(r.nominal || 0), 0)
  const totalRupiah = baseArrivedCount.value * BASE_SAMPLE_NOMINAL + nominalFromRows
  const rataRataRupiahPerUnit = unitMasuk > 0 ? Math.round(totalRupiah / unitMasuk) : 0
  const rupiahPersen = unitMasukPersen

  // 3. OVI (1 hari aktif): tidak digabung dengan no 1 & 2; basis adalah 58 unit belum datang VS OVI
  const belumDatangBase = Math.max(totalLaporan - unitMasuk, 58)
  const oviCount = oviReferenceList.value.length
  const oviPersen = Math.min(100, Math.round((oviCount / belumDatangBase) * 100))

  return {
    unitMasuk,
    totalLaporan,
    unitMasukPersen,
    totalRupiah,
    rataRataRupiahPerUnit,
    rupiahPersen,
    belumDatangBase,
    oviCount,
    oviPersen
  }
})

const horizontalBars = computed(() => [
  {
    key: 'unit',
    label: '1. Unit Masuk',
    valueText: `${summary.value.unitMasuk}/${summary.value.totalLaporan} unit (${summary.value.unitMasukPersen}%)`,
    percent: Math.max(10, summary.value.unitMasukPersen),
    gradientClass: 'from-emerald-500 via-teal-500 to-cyan-500',
    badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200/80'
  },
  {
    key: 'rupiah',
    label: '2. Total Rupiah vs Kedatangan',
    valueText: `${formatRupiahCompact(summary.value.totalRupiah)} / ${summary.value.unitMasuk} unit`,
    percent: Math.max(10, summary.value.rupiahPersen),
    gradientClass: 'from-blue-600 via-indigo-500 to-sky-400',
    badgeClass: 'text-blue-700 bg-blue-50 border-blue-200/80'
  },
  {
    key: 'ovi',
    label: '3. OVI vs Belum Datang',
    valueText: `${summary.value.oviCount} OVI / ${summary.value.belumDatangBase} unit (${summary.value.oviPersen}%)`,
    percent: Math.max(8, summary.value.oviPersen),
    gradientClass: 'from-violet-600 via-purple-500 to-fuchsia-500',
    badgeClass: 'text-violet-700 bg-violet-50 border-violet-200/80'
  }
])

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
    text: `${payload.no_polisi} (${formatRupiah(payload.nominal)}) tersimpan.`,
    type: 'success'
  }
}

async function deleteArrival(item) {
  if (!window.confirm(`Hapus data ${item.no_polisi}?`)) return
  arrivals.value = arrivals.value.filter((r) => String(r.id) !== String(item.id))
  persistLocalArrivals(arrivals.value)

  try {
    await supabase.from('ovi_arrivals').delete().eq('id', item.id)
  } catch {
    // abaikan jika offline
  }
}

onMounted(loadInitialData)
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
          @click="openAddModal"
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

      <!-- 3. OVI (1 HARI AKTIF: 58 UNIT BELUM DATANG VS OVI) -->
      <div class="bg-gradient-to-r from-white via-violet-50/50 to-purple-50/60 rounded-2xl border border-violet-200/80 px-3 py-2 flex items-center justify-between shadow-2xs">
        <div>
          <p class="text-[9px] font-extrabold uppercase tracking-wider bg-gradient-to-r from-violet-700 to-fuchsia-600 bg-clip-text text-transparent">
            3. OVI (1 Hari Aktif · vs {{ summary.belumDatangBase }} Belum Datang)
          </p>
          <p class="text-sm font-black text-slate-900 leading-tight">
            {{ summary.oviCount }} <span class="text-[10px] font-bold text-slate-500">OVI / {{ summary.belumDatangBase }} unit</span>
          </p>
        </div>
        <div class="w-24 text-right">
          <p class="text-[10px] font-extrabold text-violet-700">{{ summary.oviPersen }}%</p>
          <div class="w-full h-1.5 bg-violet-100 rounded-full overflow-hidden mt-0.5">
            <div class="h-full bg-gradient-to-r from-violet-600 to-fuchsia-500 rounded-full transition-all duration-300" :style="{ width: `${summary.oviPersen}%` }"></div>
          </div>
        </div>
      </div>
    </div>

    <div class="bg-white/95 backdrop-blur-md rounded-2xl border border-slate-200/80 px-3 py-2 shadow-2xs space-y-1.5 shrink-0">
      <div class="flex items-center justify-between">
        <span class="text-[9px] font-extrabold uppercase tracking-wider text-slate-500">
          Grafik Pencapaian Horizontal
        </span>
        <span class="text-[9px] font-bold text-indigo-600">Modern UI</span>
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
            <p class="font-extrabold text-slate-900 truncate">
              {{ item.no_polisi }} <span class="font-semibold text-slate-500">· {{ item.nama_customer }}</span>
            </p>
            <p class="text-[9px] text-slate-400 truncate">{{ item.tanggal }} · {{ item.jasa }}</p>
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
    </div>

    <div
      v-if="isModalOpen"
      class="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-2xs flex items-center justify-center p-3"
    >
      <div class="bg-white rounded-2xl border border-slate-200 w-full max-w-sm p-3.5 space-y-2.5 shadow-xl text-xs">
        <div class="flex items-center justify-between border-b border-slate-100 pb-1.5">
          <h4 class="font-extrabold text-slate-900">
            {{ editingId ? 'Edit Kedatangan' : 'Tambah Unit Masuk' }}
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
            <label class="text-[9px] font-bold text-slate-600 uppercase">Status</label>
            <select
              v-model="form.status"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 font-bold text-[11px]"
            >
              <option value="Hadir">Hadir</option>
              <option value="Terjadwal">Terjadwal</option>
              <option value="Reschedule">Reschedule</option>
              <option value="Batal">Batal</option>
            </select>
          </div>

          <div class="col-span-2">
            <label class="text-[9px] font-bold text-slate-600 uppercase">Customer</label>
            <input
              v-model="form.nama_customer"
              placeholder="Nama customer"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-[11px]"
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