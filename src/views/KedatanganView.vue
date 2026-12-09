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
      // fallback default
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

// Daftar unit yang sudah hadir (prioritas tanggal terpilih; jika kosong, tampilkan seluruh unit hadir)
const hadirUnitsList = computed(() => {
  const hadirSelected = arrivals.value.filter(
    (item) =>
      item.status === 'Hadir' &&
      String(item.tanggal || '').slice(0, 10) === selectedDate.value
  )
  if (hadirSelected.length > 0) return hadirSelected
  return arrivals.value.filter((item) => item.status === 'Hadir')
})

const summary = computed(() => {
  const allRows = arrivals.value
  const totalLaporan = Math.max(Number(totalReportsCount.value || 0), allRows.length, 1)

  const unitMasuk = allRows.filter((r) => r.status === 'Hadir').length
  const unitMasukPersen = Math.min(100, Math.round((unitMasuk / totalLaporan) * 100))

  const totalRupiah = allRows
    .filter((r) => r.status === 'Hadir')
    .reduce((acc, r) => acc + Number(r.nominal || 0), 0)

  const potensiRupiah = Math.max(
    totalRupiah,
    allRows.filter((r) => r.status !== 'Batal').reduce((acc, r) => acc + Number(r.nominal || 0), 0),
    1
  )
  const rupiahPersen = Math.min(100, Math.round((totalRupiah / potensiRupiah) * 100))

  const oviCount = oviReferenceList.value.length
  const oviPersen = Math.min(100, Math.round((oviCount / totalLaporan) * 100))

  return {
    unitMasuk,
    totalLaporan,
    unitMasukPersen,
    totalRupiah,
    rupiahPersen,
    oviCount,
    oviPersen
  }
})

// Grafik batang vertikal ringkas (1. Unit Masuk · 2. Total Rupiah · 3. OVI)
const verticalBars = computed(() => [
  {
    key: 'unit',
    label: '1. Unit Masuk',
    valueText: `${summary.value.unitMasuk} unit`,
    percent: Math.max(12, summary.value.unitMasukPersen),
    barClass: 'from-emerald-600 to-emerald-400',
    textClass: 'text-emerald-700'
  },
  {
    key: 'rupiah',
    label: '2. Total Rupiah',
    valueText: formatRupiahCompact(summary.value.totalRupiah),
    percent: Math.max(12, summary.value.rupiahPersen),
    barClass: 'from-blue-600 to-sky-400',
    textClass: 'text-blue-700'
  },
  {
    key: 'ovi',
    label: '3. OVI',
    valueText: `${summary.value.oviCount} data`,
    percent: Math.max(12, summary.value.oviPersen),
    barClass: 'from-indigo-600 to-violet-400',
    textClass: 'text-indigo-700'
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
  <!-- 1 FIXED LAYOUT PADA LAYAR HP: tanpa scroll berlebih, muat dalam 1 layar -->
  <div class="h-full max-h-full w-full overflow-hidden flex flex-col bg-slate-100/80 p-2 md:p-4 gap-2 font-sans text-slate-800 select-none">
    <!-- Bar Kontrol Tanggal & Tambah -->
    <div class="bg-white rounded-xl border border-slate-200 px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
      <div class="min-w-0">
        <p class="text-[11px] font-extrabold text-slate-900 truncate">Kedatangan & Pencapaian</p>
      </div>
      <div class="flex items-center gap-1.5 shrink-0">
        <input
          type="date"
          v-model="selectedDate"
          class="bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 text-[10px] font-bold text-slate-700"
        />
        <button
          type="button"
          @click="openAddModal"
          class="px-2.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold cursor-pointer"
        >
          + Tambah
        </button>
      </div>
    </div>

    <div
      v-if="statusBanner.text"
      class="px-2.5 py-1 rounded-lg border text-[10px] font-bold flex items-center justify-between shrink-0"
      :class="statusBanner.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'"
    >
      <span class="truncate">{{ statusBanner.text }}</span>
      <button type="button" @click="statusBanner.text = ''" class="ml-2 cursor-pointer">✕</button>
    </div>

    <!-- URUTAN VERTIKAL 1 -> 2 -> 3:
         1. Unit Masuk
         2. Total Rupiah
         3. OVI -->
    <div class="flex flex-col gap-1.5 shrink-0">
      <!-- 1. UNIT MASUK -->
      <div class="bg-emerald-600 text-white rounded-xl px-3 py-2 flex items-center justify-between shadow-2xs">
        <div>
          <p class="text-[9px] font-extrabold uppercase tracking-wider text-emerald-100">1. Unit Masuk</p>
          <p class="text-base font-black leading-tight">{{ summary.unitMasuk }} <span class="text-[10px] font-bold text-emerald-100">/ {{ summary.totalLaporan }} lap</span></p>
        </div>
        <div class="w-24 text-right">
          <p class="text-[10px] font-extrabold">{{ summary.unitMasukPersen }}%</p>
          <div class="w-full h-1.5 bg-black/20 rounded-full overflow-hidden mt-0.5">
            <div class="h-full bg-white rounded-full" :style="{ width: `${summary.unitMasukPersen}%` }"></div>
          </div>
        </div>
      </div>

      <!-- 2. TOTAL RUPIAH -->
      <div class="bg-white rounded-xl border border-blue-200 px-3 py-2 flex items-center justify-between shadow-2xs">
        <div class="min-w-0">
          <p class="text-[9px] font-extrabold uppercase tracking-wider text-blue-700">2. Total Rupiah</p>
          <p class="text-sm font-black text-slate-900 leading-tight truncate">{{ formatRupiah(summary.totalRupiah) }}</p>
        </div>
        <div class="w-24 text-right shrink-0">
          <p class="text-[10px] font-extrabold text-blue-700">{{ summary.rupiahPersen }}%</p>
          <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-0.5">
            <div class="h-full bg-blue-600 rounded-full" :style="{ width: `${summary.rupiahPersen}%` }"></div>
          </div>
        </div>
      </div>

      <!-- 3. OVI -->
      <div class="bg-white rounded-xl border border-indigo-200 px-3 py-2 flex items-center justify-between shadow-2xs">
        <div>
          <p class="text-[9px] font-extrabold uppercase tracking-wider text-indigo-700">3. OVI</p>
          <p class="text-sm font-black text-slate-900 leading-tight">{{ summary.oviCount }} <span class="text-[10px] font-bold text-slate-500">data</span></p>
        </div>
        <div class="w-24 text-right">
          <p class="text-[10px] font-extrabold text-indigo-700">{{ summary.oviPersen }}%</p>
          <div class="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mt-0.5">
            <div class="h-full bg-indigo-600 rounded-full" :style="{ width: `${summary.oviPersen}%` }"></div>
          </div>
        </div>
      </div>
    </div>

    <!-- GRAFIK BATANG VERTIKAL (1. Unit Masuk · 2. Total Rupiah · 3. OVI) -->
    <div class="bg-white rounded-xl border border-slate-200 px-3 py-2 shrink-0">
      <div class="h-24 flex items-end justify-around gap-3 border-b border-slate-200 pb-1">
        <div
          v-for="bar in verticalBars"
          :key="bar.key"
          class="flex-1 h-full flex flex-col justify-end items-center"
        >
          <span class="text-[9px] font-extrabold mb-0.5 leading-none" :class="bar.textClass">
            {{ bar.valueText }}
          </span>
          <div class="w-full h-16 flex items-end justify-center">
            <div
              class="w-7 rounded-t-md bg-gradient-to-t transition-all duration-300"
              :class="bar.barClass"
              :style="{ height: `${bar.percent}%` }"
            ></div>
          </div>
        </div>
      </div>
      <div class="flex items-center justify-around gap-3 pt-1 text-center">
        <span
          v-for="bar in verticalBars"
          :key="`${bar.key}-lbl`"
          class="flex-1 text-[9px] font-extrabold text-slate-700 truncate"
        >
          {{ bar.label }}
        </span>
      </div>
    </div>

    <!-- DAFTAR UNIT YANG SUDAH HADIR BESERTA JUMLAH RUPIAHNYA -->
    <div class="flex-1 min-h-0 bg-white rounded-xl border border-slate-200 p-2 flex flex-col overflow-hidden">
      <div class="flex items-center justify-between px-1 pb-1 border-b border-slate-100 shrink-0">
        <span class="text-[10px] font-extrabold text-slate-800 uppercase">
          Unit Sudah Hadir ({{ hadirUnitsList.length }})
        </span>
        <span class="text-[10px] font-extrabold text-emerald-700">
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
              class="px-1.5 py-0.5 rounded bg-slate-100 text-slate-700 font-bold text-[9px] cursor-pointer"
            >
              Edit
            </button>
            <button
              type="button"
              @click="deleteArrival(item)"
              class="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 font-bold text-[9px] cursor-pointer"
            >
              Hapus
            </button>
          </div>
        </div>

        <div v-if="!hadirUnitsList.length" class="h-full flex items-center justify-center text-center px-2">
          <p class="text-[10px] text-slate-400">
            Belum ada unit berstatus Hadir. Klik <strong>+ Tambah</strong> untuk mencatat.
          </p>
        </div>
      </div>
    </div>

    <!-- Modal Tambah / Edit -->
    <div
      v-if="isModalOpen"
      class="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-3"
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
              list="ovi-plates-fixed"
              placeholder="B1633RKN"
              class="mt-0.5 w-full bg-slate-50 border border-slate-300 rounded-lg px-2 py-1 font-bold uppercase text-[11px]"
            />
            <datalist id="ovi-plates-fixed">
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
            class="px-3 py-1 rounded-lg bg-blue-600 text-white text-[11px] font-bold cursor-pointer"
          >
            Simpan
          </button>
        </div>
      </div>
    </div>
  </div>
</template>