<script setup>
import { ref, computed, onMounted } from 'vue'
import { rp, fd, getAllowedProfileIds } from '../utils'
import { supabase } from '../supabase'
import { sampleData } from '../data'
import * as XLSX from 'xlsx'

const emit = defineEmits(['detail', 'remove', 'edit'])

const rows = ref([])
const loading = ref(false)
const q = ref('')
const startDate = ref('')
const endDate = ref('')
const currentPage = ref(1)
const pageSize = 10
const totalRowsCount = ref(0)
const exporting = ref(false)

function normalizePlate(val) {
  return String(val || '')
    .replace(/\s+/g, '')
    .toUpperCase()
    .trim()
}

function parseJsonSafe(val, fallback) {
  if (val === null || val === undefined) return fallback
  if (typeof val !== 'string') return val
  const trimmed = val.trim()
  if (!trimmed) return fallback
  try {
    return JSON.parse(trimmed)
  } catch {
    return fallback
  }
}

function parseAmountSafe(val) {
  if (typeof val === 'number') {
    return Number.isFinite(val) ? val : 0
  }
  if (val === null || val === undefined || val === '') return 0
  const str = String(val).trim()
  if (/^-?\d+(\.\d+)?$/.test(str)) {
    return Math.round(Number(str))
  }
  const cleaned = str.replace(/rp/gi, '').replace(/[^\d,-]/g, '')
  if (/,\d{1,2}$/.test(cleaned)) {
    const beforeComma = cleaned.split(',')[0].replace(/\D/g, '')
    return Number(beforeComma || 0)
  }
  return Number(cleaned.replace(/\D/g, '') || 0)
}

function normalizeItemsList(rawItems) {
  const parsed = parseJsonSafe(rawItems, [])
  if (Array.isArray(parsed)) return parsed
  if (parsed && typeof parsed === 'object') {
    if (Array.isArray(parsed.items)) return parsed.items
    if (Array.isArray(parsed.rincian)) return parsed.rincian
    if (Array.isArray(parsed.detail)) return parsed.detail
    if (Array.isArray(parsed.detail_items)) return parsed.detail_items
  }
  return []
}

function computeDirectAmount(obj) {
  if (!obj || typeof obj !== 'object') return 0

  const detailObj = parseJsonSafe(obj.data_inspeksi, {})
  const detail = detailObj && typeof detailObj === 'object' ? detailObj : {}

  const items = normalizeItemsList(
    obj.items ??
      obj.rincian ??
      obj.detail_items ??
      detail.items ??
      detail.rincian ??
      detail.detail_items
  )

  if (items.length > 0) {
    const sumFromItems = items.reduce((acc, it) => {
      if (!it || typeof it !== 'object') return acc + parseAmountSafe(it)

      const explicitSubtotal =
        it.subtotal ??
        it.sub_total ??
        it.harga_total ??
        it.hargaTotal ??
        it.total ??
        it.jumlah_harga ??
        it.nominal ??
        it.biaya ??
        it.estimasi_biaya ??
        it.grand_total

      if (explicitSubtotal !== undefined && explicitSubtotal !== null && explicitSubtotal !== '') {
        return acc + parseAmountSafe(explicitSubtotal)
      }

      const qty = parseAmountSafe(it.qty ?? it.jumlah ?? 1) || 1
      const harga = parseAmountSafe(
        it.harga ??
          it.harga_satuan ??
          it.hargaSatuan ??
          it.tarif ??
          it.price ??
          it.nominal ??
          0
      )
      return acc + qty * harga
    }, 0)

    if (sumFromItems > 0) return sumFromItems
  }

  return parseAmountSafe(
    obj.total ??
      obj.total_biaya ??
      obj.totalBiaya ??
      obj.grand_total ??
      obj.grandTotal ??
      obj.sub_total ??
      obj.subtotal ??
      obj.nominal ??
      obj.estimasi ??
      obj.estimasi_biaya ??
      obj.biaya ??
      detail.total ??
      detail.total_biaya ??
      detail.totalBiaya ??
      detail.grand_total ??
      detail.grandTotal ??
      detail.sub_total ??
      detail.subtotal ??
      detail.nominal ??
      detail.estimasi ??
      detail.estimasi_biaya ??
      detail.biaya ??
      0
  )
}

function buildPreviousNominalMap() {
  const map = new Map()

  const registerRecord = (rec) => {
    if (!rec || typeof rec !== 'object') return
    const plate = normalizePlate(rec.polisi ?? rec.no_polisi ?? rec.nopol)
    if (!plate) return
    const amount = computeDirectAmount(rec)
    if (amount > 0 && !map.has(plate)) {
      map.set(plate, amount)
    }
  }

  if (Array.isArray(sampleData)) {
    sampleData.forEach(registerRecord)
  }

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i) || ''
      if (
        key.startsWith('ovi_remappings_') ||
        key.startsWith('ovi_arrivals_') ||
        key.startsWith('inspections_')
      ) {
        const list = parseJsonSafe(localStorage.getItem(key), [])
        if (Array.isArray(list)) {
          list.forEach(registerRecord)
        }
      }
    }
  } catch (err) {
    console.warn('Gagal membaca referensi nominal sebelumnya:', err)
  }

  return map
}

function computeInspectionTotal(row, fallbackMap = null) {
  const direct = computeDirectAmount(row)
  if (direct > 0) return direct

  const plate = normalizePlate(row?.polisi ?? row?.no_polisi)
  if (plate && fallbackMap && fallbackMap.has(plate)) {
    return fallbackMap.get(plate)
  }

  return 0
}

const getTargetProfileIds = () => {
  try {
    const profile = JSON.parse(localStorage.getItem('active_profile')) || {}
    const email = (profile.email || '').toLowerCase()

    if (email === 'kabeng@serang.com') {
      const teamIds = JSON.parse(localStorage.getItem('serang_team_ids') || '[]')
      if (Array.isArray(teamIds) && teamIds.length) {
        return Array.from(new Set([...teamIds, profile.id].filter(Boolean)))
      }
    }
  } catch (e) {
    console.error('Gagal membaca profile aktif:', e)
  }

  const allowed = getAllowedProfileIds()
  if (allowed && allowed.length) return allowed
  try {
    const profile = JSON.parse(localStorage.getItem('active_profile'))
    return profile?.id ? [profile.id] : []
  } catch {
    return []
  }
}

function normalizeInspectionRow(row, fallbackMap = null) {
  const detailObj = parseJsonSafe(row.data_inspeksi, {})
  const detail = detailObj && typeof detailObj === 'object' ? detailObj : {}
  const normalizedItems = normalizeItemsList(
    row.items ?? detail.items ?? row.rincian ?? detail.rincian ?? []
  )

  const merged = {
    ...detail,
    ...row,
    nama: row.nama || detail.nama || '-',
    namaMekanik:
      row.namaMekanik ||
      row.nama_mekanik ||
      detail.namaMekanik ||
      detail.nama_mekanik ||
      '-',
    advisor: row.advisor || detail.advisor || '-',
    telp: row.telp || detail.telp || '-',
    polisi: row.polisi || row.no_polisi || detail.polisi || detail.no_polisi || '-',
    rencana: row.rencana || detail.rencana || '',
    items: normalizedItems
  }

  merged.computedTotal = computeInspectionTotal(merged, fallbackMap)
  return merged
}

async function loadData() {
  const targetIds = getTargetProfileIds()
  if (!targetIds.length) return

  loading.value = true
  try {
    let query = supabase
      .from('inspeksi')
      .select('*', { count: 'exact' })
      .in('id_profile', targetIds)
      .order('tanggal', { ascending: false })

    if (startDate.value) {
      query = query.gte('tanggal', startDate.value)
    }
    if (endDate.value) {
      query = query.lte('tanggal', endDate.value)
    }

    const start = (currentPage.value - 1) * pageSize
    const end = start + pageSize - 1
    query = query.range(start, end)

    const { data, count, error } = await query

    if (error) throw error
    const fallbackMap = buildPreviousNominalMap()
    rows.value = (data || []).map((r) => normalizeInspectionRow(r, fallbackMap))
    totalRowsCount.value = count || 0
  } catch (err) {
    console.error('Gagal mengambil data inspeksi:', err.message)
  } finally {
    loading.value = false
  }
}

async function handleExportExcel() {
  const targetIds = getTargetProfileIds()
  if (!targetIds.length) return

  exporting.value = true
  try {
    let query = supabase
      .from('inspeksi')
      .select('*')
      .in('id_profile', targetIds)
      .order('tanggal', { ascending: false })

    if (startDate.value) {
      query = query.gte('tanggal', startDate.value)
    }
    if (endDate.value) {
      query = query.lte('tanggal', endDate.value)
    }

    const { data, error } = await query
    if (error) throw error

    if (!data || data.length === 0) {
      alert('Tidak ada data untuk diexport pada rentang tanggal tersebut.')
      return
    }

    const fallbackMap = buildPreviousNominalMap()
    const formattedData = data
      .map((r) => normalizeInspectionRow(r, fallbackMap))
      .map((item, index) => ({
        No: index + 1,
        Tanggal: fd(item.tanggal),
        Customer: item.nama,
        Telepon: item.telp || '-',
        'No. Polisi': item.polisi,
        Advisor: item.advisor || '-',
        Mekanik: item.namaMekanik || '-',
        'Total Biaya': computeInspectionTotal(item, fallbackMap)
      }))

    const worksheet = XLSX.utils.json_to_sheet(formattedData)
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, worksheet, 'Data Inspeksi')

    const fileName = `Laporan_Inspeksi_Gabungan_${startDate.value || 'Semua'}_sd_${endDate.value || 'Semua'}.xlsx`
    XLSX.writeFile(workbook, fileName)
  } catch (err) {
    console.error('Gagal export excel:', err.message)
    alert('Terjadi kesalahan saat mengexport data.')
  } finally {
    exporting.value = false
  }
}

onMounted(() => {
  loadData()
})

const filtered = computed(() => {
  const s = q.value.toLowerCase().trim()
  return rows.value.filter((r) => !s || [r.nama, r.polisi, r.advisor, r.namaMekanik, r.telp, r.id].join(' ').toLowerCase().includes(s))
})

const maxPage = computed(() => Math.ceil(totalRowsCount.value / pageSize) || 1)

function nextPage() {
  if (currentPage.value < maxPage.value) {
    currentPage.value++
    loadData()
  }
}

function prevPage() {
  if (currentPage.value > 1) {
    currentPage.value--
    loadData()
  }
}

function handleFilterChange() {
  currentPage.value = 1
  loadData()
}
</script>

<template>
  <div class="p-4 md:p-8 space-y-6 flex flex-col min-h-screen bg-slate-50/50">
    <!-- Header Title & Export Button -->
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-6 rounded-3xl border border-slate-200/80 shadow-xs">
      <div>
        <h1 class="text-xl font-extrabold text-slate-900 tracking-tight">Data Inspeksi</h1>
        <p class="text-xs text-slate-500 mt-0.5">Kelola data inspeksi langsung dari database cabang dengan performa tinggi.</p>
      </div>
      
      <button 
        type="button"
        @click="handleExportExcel" 
        :disabled="exporting"
        class="px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 active:scale-[0.98] text-white rounded-2xl font-bold text-xs transition-all shadow-sm shadow-emerald-600/20 flex items-center justify-center gap-2.5 disabled:opacity-50 cursor-pointer self-start md:self-auto"
      >
        <i :class="exporting ? 'fa-solid fa-spinner animate-spin' : 'fa-solid fa-file-excel'" class="text-xs"></i>
        <span>{{ exporting ? 'Mengexport...' : 'Export Excel' }}</span>
      </button>
    </div>

    <!-- FILTER & PENCARIAN MODERN -->
    <div class="bg-white p-4 rounded-3xl border border-slate-200/80 shadow-xs flex flex-col md:flex-row items-center gap-3">
      <div class="relative flex-1 w-full">
        <i class="fa-solid fa-magnifying-glass absolute left-4 top-1/2 -translate-y-1/2 text-blue-500 text-xs"></i>
        <input 
          type="text" 
          v-model="q" 
          placeholder="Cari nama customer, nopol, advisor, mekanik..." 
          class="w-full bg-slate-50 border border-slate-200 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-500 focus:bg-white transition"
        />
      </div>

      <div class="flex items-center gap-2 w-full md:w-auto bg-slate-50 border border-slate-200 p-2 rounded-2xl">
        <div class="relative flex items-center">
          <input 
            type="date" 
            v-model="startDate" 
            @change="handleFilterChange"
            class="bg-transparent text-xs text-slate-700 font-medium focus:outline-none cursor-pointer px-2 py-1 relative z-10"
          />
        </div>

        <span class="text-xs font-semibold text-slate-400 px-1">s/d</span>

        <div class="relative flex items-center">
          <input 
            type="date" 
            v-model="endDate" 
            @change="handleFilterChange"
            class="bg-transparent text-xs text-slate-700 font-medium focus:outline-none cursor-pointer px-2 py-1 relative z-10"
          />
        </div>
      </div>

      <span class="bg-blue-50/80 text-blue-700 text-xs font-extrabold px-4 py-2.5 rounded-2xl shrink-0 border border-blue-100 flex items-center gap-2">
        <span class="w-2 h-2 rounded-full bg-blue-600 animate-pulse"></span>
        Total: {{ totalRowsCount }} data
      </span>
    </div>

    <!-- LOADING STATE -->
    <div v-if="loading" class="text-center py-16 text-slate-400 text-xs flex flex-col items-center justify-center gap-3 bg-white rounded-3xl border border-slate-200/80">
      <i class="fa-solid fa-spinner animate-spin text-blue-600 text-xl"></i>
      <span class="font-medium">Memuat data dari database...</span>
    </div>

    <!-- DESKTOP TABLE WRAPPER -->
    <div v-else class="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden hidden sm:block">
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-50/80 border-b border-slate-200 text-[11px] font-bold text-slate-600 uppercase tracking-wider">
              <th class="py-4 px-6">Tanggal</th>
              <th class="py-4 px-6">Customer</th>
              <th class="py-4 px-6">No. Polisi</th>
              <th class="py-4 px-6">Advisor</th>
              <th class="py-4 px-6 text-right">Total</th>
              <th class="py-4 px-6 text-center">Aksi</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-xs">
            <tr 
              v-for="r in filtered" 
              :key="r.id" 
              @click="$emit('detail', r)"
              class="hover:bg-blue-50/40 transition-colors cursor-pointer group"
            >
              <td class="py-4 px-6 font-semibold text-slate-700 whitespace-nowrap">{{ fd(r.tanggal) }}</td>
              <td class="py-4 px-6">
                <p class="font-bold text-slate-900 group-hover:text-blue-600 transition-colors">{{ r.nama }}</p>
                <p class="text-[10px] text-slate-400 mt-0.5">{{ r.telp || '-' }}</p>
              </td>
              <td class="py-4 px-6">
                <span class="bg-slate-100 text-slate-800 font-extrabold px-3 py-1.5 rounded-xl text-[11px] border border-slate-200 shadow-2xs inline-block">
                  {{ r.polisi }}
                </span>
              </td>
              <td class="py-4 px-6 text-slate-700 font-semibold">{{ r.advisor || '-' }}</td>
              <td class="py-4 px-6 text-right font-extrabold text-blue-600">{{ rp(r.computedTotal ?? computeInspectionTotal(r)) }}</td>
              <td class="py-4 px-6 text-center whitespace-nowrap" @click.stop>
                <div class="flex items-center justify-center gap-2">
                  <button 
                    type="button"
                    @click="$emit('edit', r)" 
                    class="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200/80 flex items-center justify-center transition shadow-2xs cursor-pointer" 
                    title="Edit Data"
                  >
                    <i class="fa-solid fa-pen-to-square text-xs"></i>
                  </button>
                  <button 
                    type="button"
                    @click="$emit('remove', r)" 
                    class="w-9 h-9 rounded-xl bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200/80 flex items-center justify-center transition shadow-2xs cursor-pointer" 
                    title="Hapus Data"
                  >
                    <i class="fa-solid fa-trash-can text-xs"></i>
                  </button>
                </div>
              </td>
            </tr>
            <tr v-if="!filtered.length">
              <td colspan="6" class="text-center py-12 text-slate-400 text-xs">
                Data tidak ditemukan.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MOBILE CARDS VIEW -->
    <div v-if="!loading" class="sm:hidden space-y-4">
      <div 
        v-for="r in filtered" 
        :key="r.id" 
        @click="$emit('detail', r)"
        class="bg-white p-4 rounded-2xl border border-slate-200/90 shadow-xs space-y-3 active:scale-[0.99] transition cursor-pointer"
      >
        <div class="flex items-center justify-between">
          <div>
            <span class="font-bold text-slate-900 text-sm block">{{ r.nama }}</span>
            <span class="text-[11px] text-slate-500 font-medium">{{ r.telp || '-' }}</span>
          </div>
          <span class="bg-slate-100 text-slate-900 font-extrabold px-3 py-1 rounded-xl text-[11px] border border-slate-200 shadow-2xs">
            {{ r.polisi }}
          </span>
        </div>

        <div class="grid grid-cols-2 gap-2 pt-2.5 border-t border-slate-100 text-[11px] text-slate-600">
          <div>
            <span class="text-slate-400 block text-[9px] font-bold uppercase tracking-wider">Tanggal</span>
            <span class="font-semibold text-slate-800">{{ fd(r.tanggal) }}</span>
          </div>
          <div>
            <span class="text-slate-400 block text-[9px] font-bold uppercase tracking-wider">Advisor</span>
            <span class="font-semibold text-slate-800">{{ r.advisor || '-' }}</span>
          </div>
        </div>

        <div class="flex items-center justify-between pt-2.5 border-t border-slate-100" @click.stop>
          <div>
            <span class="text-[9px] text-slate-400 block font-bold uppercase tracking-wider">Total Biaya</span>
            <span class="font-extrabold text-blue-600 text-sm">{{ rp(r.computedTotal ?? computeInspectionTotal(r)) }}</span>
          </div>
          <div class="flex gap-2">
            <button type="button" @click="$emit('edit', r)" class="w-9 h-9 rounded-xl bg-sky-50 text-sky-700 border border-sky-200 flex items-center justify-center shadow-xs cursor-pointer">
              <i class="fa-solid fa-pen-to-square text-xs"></i>
            </button>
            <button type="button" @click="$emit('remove', r)" class="w-9 h-9 rounded-xl bg-rose-50 text-rose-700 border border-rose-200 flex items-center justify-center shadow-xs cursor-pointer">
              <i class="fa-solid fa-trash-can text-xs"></i>
            </button>
          </div>
        </div>
      </div>
    </div>

    <!-- PAGINATION CONTROLS -->
    <div class="flex items-center justify-between bg-white p-4 rounded-2xl border border-slate-200/80 shadow-xs">
      <button 
        type="button"
        @click="prevPage" 
        :disabled="currentPage === 1" 
        class="px-4 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 disabled:opacity-40 transition shadow-2xs cursor-pointer"
      >
        <i class="fa-solid fa-chevron-left mr-1"></i> Sebelumnya
      </button>
      <span class="text-xs font-semibold text-slate-600">
         Halaman {{ currentPage }} dari {{ maxPage }}
      </span>
      <button 
        type="button"
        @click="nextPage" 
        :disabled="currentPage >= maxPage" 
        class="px-4 py-2 bg-slate-50 hover:bg-slate-100 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 disabled:opacity-40 transition shadow-2xs cursor-pointer"
      >
        Berikutnya <i class="fa-solid fa-chevron-right ml-1"></i>
      </button>
    </div>

    <!-- FOOTER COPYRIGHT -->
    <footer class="mt-auto pt-4 text-center text-xs text-slate-400 border-t border-slate-200/60">
      <p>&copy; 2026 Fathin Fikry dev. All rights reserved.</p>
    </footer>

  </div>
</template>