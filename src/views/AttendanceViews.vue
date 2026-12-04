<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { supabase } from '../supabase'
import { 
  fetchAttendanceByDate, 
  checkInspectionByPolisi, 
  insertAttendance, 
  updateAttendanceStatus,
  fetchCumulativeAttendanceStats 
} from '../services/attendanceService'

const emit = defineEmits(['detail'])

const currentDate = ref(new Date().toISOString().slice(0, 10))
const attendanceList = ref([])
const loading = ref(false)
const showModal = ref(false)

// State Statistik Kumulatif (Dari awal s/d currentDate)
const totalInspectionReport = ref(0)
const totalKedatanganActual = ref(0)
let realtimeChannel = null

// State Form Pop-up
const formPolisi = ref('')
const formHadir = ref(true)
const formError = ref('')
const previewInspection = ref(null)

// Mengambil Target Profile IDs (Mendukung otorisasi gabungan Kabeng Serang untuk Saira & Firman)
const getTargetProfileIds = () => {
  try {
    const profile = JSON.parse(localStorage.getItem('active_profile')) || {}
    const email = (profile.email || '').toLowerCase()

    if (email === 'kabeng@serang.com') {
      const teamIds = JSON.parse(localStorage.getItem('serang_team_ids') || '[]')
      if (teamIds.length) {
        return Array.from(new Set([...teamIds, profile.id].filter(Boolean)))
      }
    }
  } catch (e) {
    console.error('Gagal membaca profile aktif:', e)
  }

  try {
    const profile = JSON.parse(localStorage.getItem('active_profile'))
    return profile ? [profile.id] : []
  } catch {
    return []
  }
}

// Memuat data tabel harian + data statistik kumulatif untuk target profile IDs
async function loadAttendance() {
  const targetIds = getTargetProfileIds()
  if (!targetIds.length) return

  loading.value = true
  try {
    const [listRes, statsRes] = await Promise.all([
      fetchAttendanceByDate(targetIds, currentDate.value),
      fetchCumulativeAttendanceStats(targetIds, currentDate.value)
    ])

    attendanceList.value = listRes.data || []
    totalInspectionReport.value = statsRes.totalReports
    totalKedatanganActual.value = statsRes.totalKedatangan
  } catch (err) {
    console.error('Gagal memuat data kedatangan:', err)
  } finally {
    loading.value = false
  }
}

// Memuat ulang hanya statistik kumulatif (untuk trigger realtime)
async function refreshCumulativeStats() {
  const targetIds = getTargetProfileIds()
  if (!targetIds.length) return

  const statsRes = await fetchCumulativeAttendanceStats(targetIds, currentDate.value)
  totalInspectionReport.value = statsRes.totalReports
  totalKedatanganActual.value = statsRes.totalKedatangan
}

onMounted(() => {
  loadAttendance()

  const targetIds = getTargetProfileIds()
  if (!targetIds.length) return

  // Subscribe Supabase Realtime untuk update otomatis saat ada perubahan data
  const channelName = `realtime-kedatangan-gabungan-${Date.now()}`
  realtimeChannel = supabase.channel(channelName)

  targetIds.forEach((id) => {
    realtimeChannel
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'inspeksi', filter: `id_profile=eq.${id}` },
        () => {
          refreshCumulativeStats()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance', filter: `id_profile=eq.${id}` },
        () => {
          loadAttendance()
        }
      )
  })

  realtimeChannel.subscribe()
})

onUnmounted(() => {
  if (realtimeChannel) {
    supabase.removeChannel(realtimeChannel)
  }
})

// Persentase Kedatangan / Inspection Report secara Realtime
const percentage = computed(() => {
  if (!totalInspectionReport.value || totalInspectionReport.value === 0) return 0
  return Math.round((totalKedatanganActual.value / totalInspectionReport.value) * 100)
})

// Validasi Nopol saat diketik di Pop-up untuk preview data inspeksi
async function handlePolisiInput() {
  formError.value = ''
  previewInspection.value = null
  if (formPolisi.value.length < 3) return

  const targetIds = getTargetProfileIds()
  const result = await checkInspectionByPolisi(targetIds, formPolisi.value)
  if (result) {
    previewInspection.value = result
  }
}

// Simpan Kedatangan Baru
async function handleSaveAttendance() {
  formError.value = ''
  if (!formPolisi.value.trim()) {
    formError.value = 'Nomor polisi wajib diisi.'
    return
  }

  const profileId = JSON.parse(localStorage.getItem('active_profile'))?.id
  if (!profileId) {
    formError.value = 'Sesi profil tidak ditemukan.'
    return
  }

  const res = await insertAttendance(profileId, currentDate.value, formPolisi.value, formHadir.value)

  if (!res.success) {
    formError.value = res.error
  } else {
    showModal.value = false
    formPolisi.value = ''
    previewInspection.value = null
    await loadAttendance()
  }
}

// Toggle Checklist Kedatangan Langsung dari Tabel
async function toggleHadir(item) {
  const newStatus = !item.status_hadir
  const res = await updateAttendanceStatus(item.id, newStatus)
  if (res.success) {
    item.status_hadir = newStatus
    await refreshCumulativeStats() // Langsung update angka kartu & persentase
  }
}

// Klik Nopol untuk memicu Detail Modal dari Inspeksi
async function showDetailByPolisi(polisi) {
  const targetIds = getTargetProfileIds()
  const result = await checkInspectionByPolisi(targetIds, polisi)
  if (result) {
    emit('detail', result)
  } else {
    alert('Data detail inspeksi tidak ditemukan untuk nomor polisi ini.')
  }
}
</script>

<template>
  <div class="p-4 md:p-8 space-y-6">
    <!-- Header & Tombol Tambah -->
    <div class="flex flex-col md:flex-row md:items-center justify-between gap-4">
      <div>
        <h1 class="text-xl font-extrabold text-slate-800 tracking-tight">Kedatangan Pelanggan</h1>
        <p class="text-xs text-slate-500 mt-0.5">Kelola dan pantau persentase kedatangan kumulatif hingga tanggal dipilih.</p>
      </div>

      <div class="flex items-center gap-3">
        <input 
          type="date" 
          v-model="currentDate" 
          @change="loadAttendance"
          class="bg-white border border-slate-300 rounded-2xl px-4 py-2 text-xs font-bold text-slate-700 shadow-2xs focus:outline-none focus:border-blue-500 cursor-pointer"
        />
        <button 
          @click="showModal = true" 
          class="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl font-bold text-xs transition shadow-sm flex items-center gap-2 cursor-pointer"
        >
          <i class="fa-solid fa-plus text-xs"></i>
          <span>Tambah Kedatangan</span>
        </button>
      </div>
    </div>

    <!-- Statistik Card & Persentase (Kumulatif Actual / Realtime) -->
    <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
      <div class="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
        <div>
          <p class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Total Inspection Report</p>
          <p class="text-2xl font-extrabold text-slate-900 mt-1">
            {{ totalInspectionReport }} <span class="text-xs font-normal text-slate-500">orang</span>
          </p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-sky-50 text-sky-600 flex items-center justify-center text-lg font-bold">
          <i class="fa-solid fa-calendar-check"></i>
        </div>
      </div>

      <div class="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
        <div>
          <p class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Kedatangan</p>
          <p class="text-2xl font-extrabold text-emerald-600 mt-1">
            {{ totalKedatanganActual }} <span class="text-xs font-normal text-slate-500">orang</span>
          </p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-lg font-bold">
          <i class="fa-solid fa-user-check"></i>
        </div>
      </div>

      <div class="bg-white p-5 rounded-3xl border border-slate-200/80 shadow-xs flex items-center justify-between">
        <div>
          <p class="text-[11px] font-bold text-slate-400 uppercase tracking-wider">Persentase Kedatangan</p>
          <p class="text-2xl font-extrabold text-blue-600 mt-1">{{ percentage }}%</p>
        </div>
        <div class="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center text-lg font-bold">
          <i class="fa-solid fa-chart-pie"></i>
        </div>
      </div>
    </div>

    <!-- Tabel List Kedatangan Harian -->
    <div class="bg-white rounded-3xl border border-slate-200/80 shadow-sm overflow-hidden">
      <div class="overflow-x-auto">
        <table class="w-full text-left border-collapse">
          <thead>
            <tr class="bg-slate-100/80 border-b border-slate-200 text-[11px] font-bold text-slate-700 uppercase tracking-wider">
              <th class="py-3.5 px-5">No. Polisi</th>
              <th class="py-3.5 px-5">Tanggal</th>
              <th class="py-3.5 px-5 text-center">Kedatangan</th>
              <th class="py-3.5 px-5 text-right">Aksi Detail</th>
            </tr>
          </thead>
          <tbody class="divide-y divide-slate-100 text-xs">
            <tr v-for="item in attendanceList" :key="item.id" class="hover:bg-sky-50/40 transition">
              <td class="py-4 px-5">
                <button @click="showDetailByPolisi(item.polisi)" class="font-extrabold text-blue-600 hover:underline bg-sky-50 px-3 py-1 rounded-xl border border-sky-200 cursor-pointer">
                  {{ item.polisi }}
                </button>
              </td>
              <td class="py-4 px-5 font-semibold text-slate-700">{{ item.tanggal }}</td>
              <td class="py-4 px-5 text-center">
                <button 
                  @click="toggleHadir(item)"
                  class="px-3.5 py-1.5 rounded-xl font-bold text-xs transition shadow-2xs cursor-pointer"
                  :class="item.status_hadir ? 'bg-emerald-100 text-emerald-800 border border-emerald-300' : 'bg-slate-100 text-slate-500 border border-slate-200'"
                >
                  <i :class="item.status_hadir ? 'fa-solid fa-check mr-1 text-emerald-600' : 'fa-solid fa-xmark mr-1 text-slate-400'"></i>
                  {{ item.status_hadir ? 'Datang' : 'Belum Datang' }}
                </button>
              </td>
              <td class="py-4 px-5 text-right">
                <button @click="showDetailByPolisi(item.polisi)" class="px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold transition cursor-pointer">
                  Riwayat Inspeksi <i class="fa-solid fa-arrow-right ml-1"></i>
                </button>
              </td>
            </tr>
            <tr v-if="!attendanceList.length">
              <td colspan="4" class="text-center py-10 text-slate-400 text-xs">
                Belum ada data kedatangan pada tanggal ini.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <!-- MODAL TAMBAH KEDATANGAN -->
    <div v-if="showModal" class="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div class="bg-white rounded-3xl max-w-md w-full p-6 space-y-5 shadow-xl border border-slate-200">
        <div class="flex items-center justify-between border-b border-slate-100 pb-3">
          <h3 class="font-extrabold text-slate-900 text-sm">Tambah Kedatangan Booking</h3>
          <button @click="showModal = false" class="text-slate-400 hover:text-slate-700 cursor-pointer">
            <i class="fa-solid fa-xmark text-base"></i>
          </button>
        </div>

        <div class="space-y-4">
          <div class="space-y-1.5">
            <label class="text-[11px] font-bold text-slate-700 uppercase tracking-wide">Tanggal (Otomatis)</label>
            <input type="date" :value="currentDate" disabled class="w-full bg-slate-100 border border-slate-200 rounded-2xl px-4 py-2.5 text-xs text-slate-500 font-bold" />
          </div>

          <div class="space-y-1.5">
            <label class="text-[11px] font-bold text-slate-700 uppercase tracking-wide">Nomor Polisi / Plat Kendaraan</label>
            <input 
              type="text" 
              v-model="formPolisi" 
              @input="handlePolisiInput"
              placeholder="Contoh: B 1234 XYZ" 
              class="w-full bg-white border border-slate-300 rounded-2xl px-4 py-2.5 text-xs text-slate-800 uppercase focus:outline-none focus:border-blue-600 transition" 
            />
          </div>

          <div v-if="previewInspection" class="p-3 bg-sky-50 rounded-2xl border border-sky-200 text-xs space-y-1">
            <p class="font-bold text-sky-900"><i class="fa-solid fa-circle-check text-emerald-600 mr-1"></i> Data Kendaraan Ditemukan:</p>
            <p class="text-slate-700">Customer: <span class="font-bold">{{ previewInspection.nama }}</span></p>
            <p class="text-slate-700">Advisor: <span class="font-bold">{{ previewInspection.advisor }}</span></p>
          </div>

          <div class="flex items-center gap-2 pt-2">
            <input type="checkbox" id="hadirCheck" v-model="formHadir" class="w-4 h-4 text-blue-600 rounded cursor-pointer" />
            <label for="hadirCheck" class="text-xs font-bold text-slate-700 cursor-pointer">Langsung Checklist Datang</label>
          </div>

          <div v-if="formError" class="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-bold">
            {{ formError }}
          </div>
        </div>

        <div class="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
          <button @click="showModal = false" class="px-4 py-2 bg-slate-100 text-slate-700 rounded-xl text-xs font-bold cursor-pointer">Batal</button>
          <button @click="handleSaveAttendance" class="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md shadow-blue-200 cursor-pointer">Simpan Kedatangan</button>
        </div>
      </div>
    </div>

  </div>
</template>