<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { supabase } from '../supabase'
import { sampleData } from '../data'

const props = defineProps({
  rows: {
    type: Array,
    default: () => []
  }
})

const activeTab = ref('mapping') // 'mapping' | 'recap'
const filterPriority = ref('ALL')
const searchQuery = ref('')
const statusMsg = ref({ text: '', type: '' })
const oviItems = ref([])
const inspectionSources = ref([])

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

const form = reactive({
  selectedInspectionId: '',
  tanggal_inspeksi: getTodayStr(),
  nama_customer: '',
  no_polisi: '',
  advisor: '',
  komponen: '',
  prioritas: 1,
  bulan_target: 2
})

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

const computedDueDate = computed(() =>
  addMonthsSafe(form.tanggal_inspeksi, form.bulan_target)
)

function onPriorityChange() {
  const cfg = PRIORITY_CONFIG[Number(form.prioritas)] || PRIORITY_CONFIG[1]
  form.bulan_target = cfg.defaultMonths
}

function onSelectInspection() {
  const found = inspectionSources.value.find(
    (item) => String(item.id) === String(form.selectedInspectionId)
  )
  if (!found) return
  form.tanggal_inspeksi = (found.tanggal || getTodayStr()).slice(0, 10)
  form.nama_customer = found.nama || ''
  form.no_polisi = found.polisi || ''
  form.advisor = found.advisor || ''
  if (Array.isArray(found.items) && found.items.length > 0) {
    form.komponen = found.items[0].jasa || ''
  }
}

async function loadInspections() {
  const ids = getTargetProfileIds()
  try {
    if (ids.length > 0) {
      const { data, error } = await supabase
        .from('inspeksi')
        .select('*')
        .in('id_profile', ids)
        .order('tanggal', { ascending: false })
        .limit(50)

      if (!error && Array.isArray(data) && data.length > 0) {
        inspectionSources.value = data
        return
      }
    }
  } catch (err) {
    console.warn('Fallback sumber inspeksi lokal:', err)
  }
  inspectionSources.value = props.rows && props.rows.length ? props.rows : sampleData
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
  statusMsg.value = { text: '', type: '' }
  if (!form.nama_customer.trim() || !form.no_polisi.trim() || !form.komponen.trim()) {
    statusMsg.value = {
      text: 'Nama customer, nomor polisi, dan komponen wajib diisi.',
      type: 'error'
    }
    return
  }

  const profile = getActiveProfile()
  const payload = {
    id:
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `ovi-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    id_profile: profile?.id || null,
    inspection_id: form.selectedInspectionId ? String(form.selectedInspectionId) : null,
    tanggal_inspeksi: form.tanggal_inspeksi,
    nama_customer: form.nama_customer.trim(),
    no_polisi: form.no_polisi.trim().toUpperCase(),
    advisor: form.advisor.trim() || profile?.nama || 'Service Advisor',
    komponen: form.komponen.trim(),
    prioritas: Number(form.prioritas),
    estimasi_bulan: Number(form.bulan_target),
    tanggal_jatuh_tempo: computedDueDate.value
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

  form.komponen = ''
  statusMsg.value = {
    text: `Prioritas ${payload.prioritas} tersimpan (${payload.no_polisi}).`,
    type: 'success'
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
      (item.komponen || '').toLowerCase().includes(q)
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
        <div class="space-y-0.5">
          <label class="text-[9px] font-bold text-slate-700 uppercase">Inspection Report</label>
          <select
            v-model="form.selectedInspectionId"
            @change="onSelectInspection"
            class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600"
          >
            <option value="">-- Pilih Data Inspeksi (Opsional) --</option>
            <option v-for="ins in inspectionSources" :key="ins.id" :value="ins.id">
              {{ ins.polisi }} · {{ ins.nama }} ({{ ins.tanggal }})
            </option>
          </select>
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          <div class="space-y-0.5">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Tgl Input *</label>
            <input
              type="date"
              v-model="form.tanggal_inspeksi"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800"
            />
          </div>
          <div class="space-y-0.5">
            <label class="text-[9px] font-bold text-slate-700 uppercase">No. Polisi *</label>
            <input
              v-model="form.no_polisi"
              placeholder="B 1234 XYZ"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800 uppercase"
            />
          </div>
          <div class="space-y-0.5">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Customer *</label>
            <input
              v-model="form.nama_customer"
              placeholder="Nama pelanggan"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800"
            />
          </div>
          <div class="space-y-0.5">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Komponen *</label>
            <input
              v-model="form.komponen"
              placeholder="Mis. Kopling"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] text-slate-800"
            />
          </div>
          <div class="space-y-0.5 col-span-2">
            <label class="text-[9px] font-bold text-slate-700 uppercase">Skala Prioritas</label>
            <select
              v-model.number="form.prioritas"
              @change="onPriorityChange"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-2 py-1 text-[11px] font-bold text-slate-800"
            >
              <option :value="1">Prioritas 1 (1–2 Bulan)</option>
              <option :value="2">Prioritas 2 (3–5 Bulan)</option>
              <option :value="3">Prioritas 3 (6–8 Bulan)</option>
            </select>
          </div>
        </div>

        <div class="flex items-center justify-between gap-2 pt-1">
          <span class="text-[10px] font-bold text-slate-600">Target: {{ computedDueDate }}</span>
          <button
            type="button"
            @click="saveMapping"
            class="px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-[11px] shadow-2xs cursor-pointer shrink-0"
          >
            Simpan
          </button>
        </div>
      </div>

      <div v-else class="bg-white rounded-2xl border border-slate-200/90 p-2.5 space-y-2 shadow-2xs">
        <div class="flex items-center gap-1.5">
          <input
            v-model="searchQuery"
            placeholder="Cari nopol, nama, komponen..."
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
                <th class="py-1.5 px-2">Komponen</th>
                <th class="py-1.5 px-2">Prioritas</th>
                <th class="py-1.5 px-2">Target</th>
              </tr>
            </thead>
            <tbody class="divide-y divide-slate-100 text-[10px]">
              <tr v-for="item in filteredRecapItems" :key="item.id">
                <td class="py-1.5 px-2">
                  <span class="font-extrabold text-slate-900">{{ item.no_polisi }}</span>
                  <span class="text-slate-500 block text-[9px]">{{ item.nama_customer }}</span>
                </td>
                <td class="py-1.5 px-2 font-semibold text-slate-800">{{ item.komponen }}</td>
                <td class="py-1.5 px-2">
                  <span
                    class="px-1.5 py-0.5 rounded-md border text-[9px] font-bold inline-block"
                    :class="PRIORITY_CONFIG[item.prioritas]?.badgeClass"
                  >
                    P{{ item.prioritas }}
                  </span>
                </td>
                <td class="py-1.5 px-2 font-bold text-slate-700">
                  {{ item.tanggal_jatuh_tempo }}
                </td>
              </tr>
              <tr v-if="!filteredRecapItems.length">
                <td colspan="4" class="text-center py-4 text-slate-400 text-[10px]">
                  Belum ada data rekapan.
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  </div>
</template>