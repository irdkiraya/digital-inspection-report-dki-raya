<script setup>
import { ref, onMounted } from 'vue'
import ListView from './views/ListView.vue'
import FormView from './views/FormView.vue'
import LoginView from './views/LoginView.vue'
import AttendanceViews from './views/AttendanceViews.vue'
import DetailModal from './components/DetailModal.vue'
import { deleteInspectionRecord } from './services/inspectionsServicesSupabase.js'
import { sampleData } from './data'

const currentProfile = ref(null)
const isLoading = ref(true)
const page = ref('list')
const rows = ref(structuredClone(sampleData))
const sel = ref(null)
const editItem = ref(null)
const toast = ref('')
const refreshKey = ref(0)

onMounted(() => {
  // Cek apakah ada sesi login tersimpan di localStorage
  const savedProfile = localStorage.getItem('active_profile')
  if (savedProfile) {
    currentProfile.value = JSON.parse(savedProfile)
    // Jika role mekanik login, arahkan default page ke 'form' karena 'list' dibatasi
    if (currentProfile.value.role === 'mekanik') {
      page.value = 'form'
    }
  }

  // Simulasi durasi splash screen awal (1.5 detik)
  setTimeout(() => {
    isLoading.value = false
  }, 1500)
})

function handleLoginSuccess(profile) {
  currentProfile.value = profile
  // Jika role mekanik login, arahkan langsung ke halaman form
  if (profile.role === 'mekanik') {
    page.value = 'form'
  } else {
    page.value = 'list'
  }
  flash('Login berhasil, selamat datang ' + profile.nama)
}

function handleLogout() {
  if (confirm('Keluar dari akun cabang ini?')) {
    localStorage.removeItem('active_profile')
    currentProfile.value = null
    page.value = 'list'
    flash('Berhasil keluar')
  }
}

function flash(m) {
  toast.value = m;
  setTimeout(() => (toast.value = ''), 2200)
}

function onSave(rec) {
  if (editItem.value) {
    const idx = rows.value.findIndex(r => r.id === editItem.value.id)
    if (idx !== -1) {
      rows.value[idx] = { ...editItem.value, ...rec }
    }
    editItem.value = null
    flash('Data berhasil diperbarui')
  } else {
    rows.value.unshift({ id: 'INS-' + String(rows.value.length + 1).padStart(4, '0'), ...rec })
    flash('Data berhasil disimpan')
  }
  // Jika mekanik yang input, arahkan ke kedatangan atau tetap di form
  if (currentProfile.value?.role !== 'mekanik') {
    page.value = 'list'
  }
}

function onEdit(r) {
  editItem.value = r
  page.value = 'form'
}

async function onDelete(r) {
  if (confirm('Hapus data inspeksi atas nama ' + r.nama + ' (' + r.polisi + ')?')) {
    const profileId = JSON.parse(localStorage.getItem('active_profile'))?.id
    if (!profileId) return

    const res = await deleteInspectionRecord(r.id, profileId)
    if (res.success) {
      flash(res.message)
      refreshKey.value++
      rows.value = rows.value.filter((x) => x.id !== r.id)
    } else {
      alert('Gagal menghapus: ' + res.error)
    }
  }
}
</script>

<template>
  <div>
    <!-- SPLASH SCREEN UTAMA -->
    <transition name="fade">
      <div v-if="isLoading" class="fixed inset-0 z-50 bg-gradient-to-br from-sky-700 via-sky-600 to-sky-500 flex flex-col items-center justify-center text-white px-4">
        <div class="text-center space-y-4 animate-pulse">
          <div class="w-16 h-16 bg-white/20 backdrop-blur-md rounded-2xl border border-white/30 flex items-center justify-center mx-auto shadow-xl">
            <i class="fa-solid fa-car-side text-2xl text-white"></i>
          </div>
          <div>
            <h1 class="text-2xl font-extrabold tracking-wider drop-shadow-sm">ASTRA DAIHATSU</h1>
            <p class="text-xs text-sky-100 font-medium mt-1">Inspection Report System</p>
          </div>
          <div class="pt-6 flex flex-col items-center gap-2">
            <div class="w-7 h-7 border-3 border-white/30 border-t-white rounded-full animate-spin"></div>
            <span class="text-[11px] text-sky-100 font-medium tracking-wide">Memuat Sistem...</span>
          </div>
        </div>
      </div>
    </transition>

    <!-- KONTROL UTAMA -->
    <transition name="page-transition" mode="out-in">
      <!-- HALAMAN LOGIN -->
      <LoginView v-if="!currentProfile" @loginSuccess="handleLoginSuccess" key="login" />

      <!-- APLIKASI UTAMA -->
      <div v-else key="app" class="app-layout bg-[#F3F6FC] min-h-screen md:h-screen flex flex-col md:flex-row p-3 md:p-4 gap-4 md:gap-6 overflow-x-hidden md:overflow-hidden font-['Poppins',sans-serif] pb-24 md:pb-4 relative">

        <!-- DESKTOP SIDEBAR -->
        <aside class="hidden md:flex w-72 bg-white rounded-3xl p-5 flex-col justify-between shadow-sm border border-slate-200/80 shrink-0 h-[calc(100vh-2rem)]">
          <div>
            <div class="mb-8 px-2">
              <h1 class="font-bold text-slate-900 text-base tracking-wide">ASTRA DAIHATSU</h1>
              <div class="flex items-center gap-2 mt-0.5">
                <span class="text-xs text-slate-500 font-medium">{{ currentProfile.nama }} · {{ currentProfile.kota }}</span>
                <span class="px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider bg-sky-100 text-sky-700 rounded-md">
                  {{ currentProfile.role }}
                </span>
              </div>
            </div>

            <!-- MENU NAVIGASI BERDASARKAN ROLE -->
            <nav class="space-y-2.5">
              <!-- 1. Data Inspeksi (Hanya untuk SA & Kabeng) -->
              <button
                v-if="['sa', 'kabeng'].includes(currentProfile.role)"
                class="w-full flex items-center gap-3.5 px-4 py-3 rounded-2xl text-xs font-bold transition-all duration-200 text-left border cursor-pointer"
                :class="page === 'list' ? 'bg-sky-600 text-white border-sky-600 shadow-md shadow-sky-600/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60 hover:border-sky-200 hover:text-sky-700'"
                @click="page = 'list'; editItem = null">
                <div class="p-1.5 rounded-xl" :class="page === 'list' ? 'bg-white/20' : 'bg-slate-100'">
                  <i class="fa-solid fa-layer-group text-sm"></i>
                </div>
                <span>Data Inspeksi</span>
              </button>

              <!-- 2. Input Form (Bisa diakses SA, Mekanik, & Kabeng) -->
              <button
                class="w-full flex items-center gap-3.5 px-4 py-3 rounded-2xl text-xs font-bold transition-all duration-200 text-left border cursor-pointer"
                :class="page === 'form' ? 'bg-sky-600 text-white border-sky-600 shadow-md shadow-sky-600/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60 hover:border-sky-200 hover:text-sky-700'"
                @click="page = 'form'; editItem = null">
                <div class="p-1.5 rounded-xl" :class="page === 'form' ? 'bg-white/20' : 'bg-slate-100'">
                  <i class="fa-solid fa-circle-plus text-sm"></i>
                </div>
                <span>Input Form</span>
              </button>

              <!-- 3. Kedatangan (Bisa diakses SA, Mekanik, & Kabeng) -->
              <button
                class="w-full flex items-center gap-3.5 px-4 py-3 rounded-2xl text-xs font-bold transition-all duration-200 text-left border cursor-pointer"
                :class="page === 'attendance' ? 'bg-sky-600 text-white border-sky-600 shadow-md shadow-sky-600/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60 hover:border-sky-200 hover:text-sky-700'"
                @click="page = 'attendance'">
                <div class="p-1.5 rounded-xl" :class="page === 'attendance' ? 'bg-white/20' : 'bg-slate-100'">
                  <i class="fa-solid fa-clipboard-user text-sm"></i>
                </div>
                <span>Kedatangan</span>
              </button>

              <!-- 4. OVI (Onboard Via Invite) - Under Development (Disabled) -->
              <div
                title="Fitur sedang dalam tahap pengembangan"
                class="w-full flex items-center justify-between px-4 py-3 rounded-2xl bg-slate-50/90 border border-dashed border-slate-300 text-slate-400 cursor-not-allowed select-none opacity-85"
              >
                <div class="flex items-center gap-3.5">
                  <div class="p-1.5 rounded-xl bg-slate-200/60 text-slate-400">
                    <i class="fa-solid fa-lock text-sm"></i>
                  </div>
                  <div class="flex flex-col text-left">
                    <span class="text-xs font-bold text-slate-600 leading-tight">OVI</span>
                    <span class="text-[10px] font-medium text-slate-400 leading-tight mt-0.5">Onboard Via Invite</span>
                  </div>
                </div>
                <span class="px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-amber-100 text-amber-700 border border-amber-200 rounded-md">
                  Soon
                </span>
              </div>
            </nav>
          </div>

          <!-- INFO PROFIL, TOMBOL LOGOUT & COPYRIGHT -->
          <div class="pt-4 border-t border-slate-200 mt-auto">
            <div class="px-2 flex items-center justify-between">
              <div class="flex items-center gap-3">
                <div class="w-8 h-8 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center font-bold text-xs shadow-2xs">
                  {{ currentProfile.nama.charAt(0) }}
                </div>
                <div class="overflow-hidden">
                  <p class="text-[11px] font-bold text-slate-800 truncate">{{ currentProfile.nama }}</p>
                  <p class="text-[10px] text-slate-500 truncate">{{ currentProfile.email }}</p>
                </div>
              </div>
              <button @click="handleLogout" class="text-slate-400 hover:text-rose-600 transition p-2 cursor-pointer" title="Keluar Akun">
                <i class="fa-solid fa-right-from-bracket text-xs"></i>
              </button>
            </div>

            <div class="mt-4 pt-3 border-t border-dashed border-slate-200 text-center">
              <p class="text-[9px] text-slate-400 font-medium whitespace-nowrap">
                &copy; 2026 Fathin Fikry dev. All rights reserved.
              </p>
            </div>
          </div>
        </aside>

        <!-- MAIN CONTENT -->
        <main class="flex-1 bg-white rounded-3xl overflow-hidden shadow-sm border border-slate-200/95 flex flex-col min-w-0">
          <header class="bg-gradient-to-r from-sky-700 via-sky-650 to-sky-600 px-6 md:px-8 py-6 text-white shrink-0 shadow-sm relative overflow-hidden">
            <div class="relative z-10 flex items-center justify-between">
              <div>
                <h1 class="text-lg md:text-xl font-bold tracking-wide drop-shadow-sm">ASTRA DAIHATSU</h1>
                <div class="flex items-center gap-2 mt-0.5">
                  <p class="text-[11px] md:text-xs text-sky-100 font-medium">{{ currentProfile.nama }} · {{ currentProfile.kota }}</p>
                  <span class="px-2 py-0.5 text-[9px] font-extrabold uppercase tracking-wider bg-white/20 text-white rounded-md backdrop-blur-sm">
                    {{ currentProfile.role }}
                  </span>
                </div>
              </div>
              <button @click="handleLogout" class="md:hidden bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 backdrop-blur-sm cursor-pointer">
                <i class="fa-solid fa-right-from-bracket"></i> Keluar
              </button>
            </div>
            <div class="absolute -right-10 -bottom-10 w-40 h-40 bg-white/10 rounded-full blur-2xl pointer-events-none"></div>
          </header>

          <div class="flex-1 overflow-y-auto">
            <ListView v-if="page === 'list' && ['sa', 'kabeng'].includes(currentProfile.role)" :key="refreshKey" :rows="rows" @detail="sel = $event" @edit="onEdit" @remove="onDelete" />
            <FormView v-else-if="page === 'form'" :initialData="editItem" @save="onSave" />
            <AttendanceViews v-else-if="page === 'attendance'" @detail="sel = $event" />
          </div>
        </main>

        <!-- MOBILE BOTTOM NAVIGATION -->
        <nav class="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200 px-4 py-2.5 flex items-center justify-around z-40 shadow-lg">
          <button 
            v-if="['sa', 'kabeng'].includes(currentProfile.role)"
            @click="page = 'list'; editItem = null" class="flex flex-col items-center gap-1 transition-all cursor-pointer"
            :class="page === 'list' ? 'text-sky-600 font-extrabold' : 'text-slate-400 font-semibold'">
            <i class="fa-solid fa-layer-group text-base"></i>
            <span class="text-[10px]">Data Inspeksi</span>
          </button>

          <button @click="page = 'form'; editItem = null" class="flex flex-col items-center gap-1 transition-all cursor-pointer"
            :class="page === 'form' ? 'text-sky-600 font-extrabold' : 'text-slate-400 font-semibold'">
            <i class="fa-solid fa-circle-plus text-base"></i>
            <span class="text-[10px]">Input Form</span>
          </button>

          <button @click="page = 'attendance'; editItem = null" class="flex flex-col items-center gap-1 transition-all cursor-pointer"
            :class="page === 'attendance' ? 'text-sky-600 font-extrabold' : 'text-slate-400 font-semibold'">
            <i class="fa-solid fa-clipboard-user text-sm"></i>
            <span class="text-[10px]">Kedatangan</span>
          </button>
        </nav>

        <DetailModal v-if="sel" :item="sel" @close="sel = null" />

        <div v-if="toast" class="fixed bottom-20 md:bottom-6 right-6 bg-slate-900 text-white text-xs font-bold px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 z-50 animate-bounce">
          <i class="fa-solid fa-circle-check text-emerald-400"></i>
          <span>{{ toast }}</span>
        </div>
      </div>
    </transition>
  </div>
</template>

<style scoped>
.fade-leave-active {
  transition: opacity 0.5s ease;
}
.fade-leave-to {
  opacity: 0;
}

.page-transition-enter-active,
.page-transition-leave-active {
  transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
}

.page-transition-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.page-transition-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}
</style>