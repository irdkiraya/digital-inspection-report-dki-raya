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
  const savedProfile = localStorage.getItem('active_profile')
  if (savedProfile) {
    currentProfile.value = JSON.parse(savedProfile)
    if (currentProfile.value.role === 'mekanik') {
      page.value = 'form'
    }
  }

  setTimeout(() => {
    isLoading.value = false
  }, 1200)
})

function handleLoginSuccess(profile) {
  currentProfile.value = profile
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
  <!-- Menggunakan fixed inset-0 dan overflow-hidden agar layar terkunci mutlak di HP tanpa bisa digeser -->
  <div class="font-sans antialiased text-slate-800 fixed inset-0 w-screen h-screen overflow-hidden bg-[#F4F7FC] select-none flex flex-col">
    
    <!-- SPLASH SCREEN -->
    <transition name="fade">
      <div v-if="isLoading" class="fixed inset-0 z-50 bg-gradient-to-br from-sky-700 via-blue-600 to-indigo-700 flex flex-col items-center justify-center text-white px-4">
        <div class="text-center space-y-3 animate-pulse">
          <div class="w-14 h-14 bg-white/20 backdrop-blur-md rounded-2xl border border-white/30 flex items-center justify-center mx-auto shadow-xl">
            <i class="fa-solid fa-car-side text-xl text-white"></i>
          </div>
          <div>
            <h1 class="text-xl font-extrabold tracking-wider">ASTRA DAIHATSU</h1>
            <p class="text-[11px] text-sky-100 font-medium mt-0.5">Inspection Report System</p>
          </div>
          <div class="pt-4 flex flex-col items-center gap-2">
            <div class="w-6 h-6 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
            <span class="text-[10px] text-sky-100 font-medium">Memuat Sistem...</span>
          </div>
        </div>
      </div>
    </transition>

    <!-- KONTROL UTAMA -->
    <div class="flex-1 w-full h-full overflow-hidden relative flex flex-col">
      <transition name="page-transition" mode="out-in">
        <LoginView v-if="!currentProfile" @loginSuccess="handleLoginSuccess" key="login" />

        <div v-else key="app" class="app-layout h-full w-full flex flex-col md:flex-row p-2 md:p-4 gap-3 md:gap-5 overflow-hidden relative">

          <!-- DESKTOP SIDEBAR -->
          <aside class="hidden md:flex w-68 bg-white rounded-3xl p-4.5 flex-col justify-between shadow-sm border border-slate-200/80 shrink-0 h-full">
            <div>
              <div class="mb-6 px-2">
                <h1 class="font-bold text-slate-900 text-sm tracking-wide">ASTRA DAIHATSU</h1>
                <div class="flex items-center gap-2 mt-0.5">
                  <span class="text-[11px] text-slate-500 font-medium">{{ currentProfile.nama }} · {{ currentProfile.kota }}</span>
                  <span class="px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wider bg-sky-100 text-sky-700 rounded-md">
                    {{ currentProfile.role }}
                  </span>
                </div>
              </div>

              <!-- MENU SIDEBAR LAPTOP -->
              <nav class="space-y-2">
                <button
                  v-if="['sa', 'kabeng'].includes(currentProfile.role)"
                  class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'list' ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white border-transparent shadow-md shadow-blue-500/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60'"
                  @click="page = 'list'; editItem = null">
                  <div class="p-1 rounded-lg" :class="page === 'list' ? 'bg-white/20' : 'bg-slate-100'">
                    <i class="fa-solid fa-layer-group text-xs"></i>
                  </div>
                  <span>Data Inspeksi</span>
                </button>

                <button
                  class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'form' ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white border-transparent shadow-md shadow-blue-500/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60'"
                  @click="page = 'form'; editItem = null">
                  <div class="p-1 rounded-lg" :class="page === 'form' ? 'bg-white/20' : 'bg-slate-100'">
                    <i class="fa-solid fa-circle-plus text-xs"></i>
                  </div>
                  <span>Input Form</span>
                </button>

                <button
                  class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'attendance' ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white border-transparent shadow-md shadow-blue-500/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60'"
                  @click="page = 'attendance'">
                  <div class="p-1 rounded-lg" :class="page === 'attendance' ? 'bg-white/20' : 'bg-slate-100'">
                    <i class="fa-solid fa-clipboard-user text-xs"></i>
                  </div>
                  <span>Kedatangan</span>
                </button>

                <!-- MENU OVI (DESKTOP) -->
                <div class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl bg-slate-50/90 border border-dashed border-slate-300 text-slate-400 cursor-not-allowed select-none opacity-85">
                  <div class="flex items-center gap-3">
                    <div class="p-1 rounded-lg bg-slate-200/60 text-slate-400">
                      <i class="fa-solid fa-lock text-xs"></i>
                    </div>
                    <div class="flex flex-col text-left">
                      <span class="text-xs font-bold text-slate-600 leading-tight">OVI</span>
                      <span class="text-[9px] font-medium text-slate-400 leading-tight mt-0.5">Onboard Via Invite</span>
                    </div>
                  </div>
                  <span class="px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wider bg-amber-100 text-amber-700 border border-amber-200 rounded-md">
                    Soon
                  </span>
                </div>
              </nav>
            </div>

            <!-- PROFIL & LOGOUT SIDEBAR -->
            <div class="pt-3 border-t border-slate-200 mt-auto">
              <div class="px-1 flex items-center justify-between">
                <div class="flex items-center gap-2.5">
                  <div class="w-7 h-7 rounded-xl bg-blue-50 text-blue-700 border border-blue-200 flex items-center justify-center font-bold text-xs">
                    {{ currentProfile.nama.charAt(0) }}
                  </div>
                  <div class="overflow-hidden">
                    <p class="text-[11px] font-bold text-slate-800 truncate">{{ currentProfile.nama }}</p>
                    <p class="text-[9px] text-slate-500 truncate">{{ currentProfile.email }}</p>
                  </div>
                </div>
                <button @click="handleLogout" class="text-slate-400 hover:text-rose-600 transition p-1.5 cursor-pointer" title="Keluar Akun">
                  <i class="fa-solid fa-right-from-bracket text-xs"></i>
                </button>
              </div>
              <div class="mt-3 pt-2 border-t border-dashed border-slate-200 text-center">
                <p class="text-[8px] text-slate-400 font-medium whitespace-nowrap overflow-hidden text-ellipsis">
                  &copy; 2026 Fathin Fikry dev. All rights reserved.
                </p>
              </div>
            </div>
          </aside>

          <!-- MAIN CONTENT -->
          <main class="flex-1 bg-white rounded-3xl overflow-hidden shadow-sm border border-slate-200/95 flex flex-col min-w-0 h-full pb-14 md:pb-0">
            
            <!-- MOBILE GRADIENT HEADER -->
            <header class="bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 px-4 py-3 text-white shrink-0 shadow-sm relative overflow-hidden md:hidden">
              <div class="relative z-10 flex items-center justify-between">
                <div class="overflow-hidden pr-2">
                  <h1 class="text-xs font-bold tracking-wide truncate">ASTRA DAIHATSU</h1>
                  <p class="text-[9px] text-sky-100 font-medium truncate mt-0.5">{{ currentProfile.nama }} · {{ currentProfile.kota }}</p>
                </div>
                <button @click="handleLogout" class="bg-white/20 hover:bg-white/30 text-white px-2 py-1 rounded-xl text-[10px] font-semibold transition flex items-center gap-1 backdrop-blur-sm cursor-pointer shadow-xs shrink-0">
                  <i class="fa-solid fa-right-from-bracket text-[9px]"></i> Keluar
                </button>
              </div>
            </header>

            <!-- DESKTOP HEADER -->
            <header class="hidden md:flex bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 px-6 py-4 text-white shrink-0 shadow-sm relative overflow-hidden items-center justify-between">
              <div>
                <h1 class="text-base font-bold tracking-wide">ASTRA DAIHATSU</h1>
                <p class="text-xs text-sky-100 font-medium mt-0.5">{{ currentProfile.nama }} · {{ currentProfile.kota }} · <span class="uppercase font-bold">{{ currentProfile.role }}</span></p>
              </div>
              <button @click="handleLogout" class="bg-white/20 hover:bg-white/30 text-white px-3 py-1.5 rounded-xl text-xs font-semibold transition flex items-center gap-1.5 backdrop-blur-sm cursor-pointer shadow-xs">
                <i class="fa-solid fa-right-from-bracket"></i> Keluar
              </button>
            </header>

            <div class="flex-1 overflow-y-auto">
              <ListView v-if="page === 'list' && ['sa', 'kabeng'].includes(currentProfile.role)" :key="refreshKey" :rows="rows" @detail="sel = $event" @edit="onEdit" @remove="onDelete" />
              <FormView v-else-if="page === 'form'" :initialData="editItem" @save="onSave" />
              <AttendanceViews v-else-if="page === 'attendance'" @detail="sel = $event" />
            </div>
          </main>

          <!-- MOBILE BOTTOM NAVIGATION -->
          <nav class="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-slate-200 px-2 py-1.5 flex items-center justify-around z-40 shadow-lg">
            <button 
              v-if="['sa', 'kabeng'].includes(currentProfile.role)"
              @click="page = 'list'; editItem = null" class="flex flex-col items-center gap-0.5 transition-all cursor-pointer py-1 px-2"
              :class="page === 'list' ? 'text-blue-600 font-extrabold' : 'text-slate-400 font-semibold'">
              <i class="fa-solid fa-layer-group text-sm"></i>
              <span class="text-[9px]">Inspeksi</span>
            </button>

            <button @click="page = 'form'; editItem = null" class="flex flex-col items-center gap-0.5 transition-all cursor-pointer py-1 px-2"
              :class="page === 'form' ? 'text-blue-600 font-extrabold' : 'text-slate-400 font-semibold'">
              <i class="fa-solid fa-circle-plus text-sm"></i>
              <span class="text-[9px]">Input</span>
            </button>

            <button @click="page = 'attendance'; editItem = null" class="flex flex-col items-center gap-0.5 transition-all cursor-pointer py-1 px-2"
              :class="page === 'attendance' ? 'text-blue-600 font-extrabold' : 'text-slate-400 font-semibold'">
              <i class="fa-solid fa-clipboard-user text-sm"></i>
              <span class="text-[9px]">Kedatangan</span>
            </button>

            <!-- MENU OVI (MOBILE) -->
            <div class="flex flex-col items-center gap-0.5 text-slate-300 py-1 px-2 cursor-not-allowed select-none relative">
              <span class="absolute -top-1 right-0 text-[7px] font-bold bg-amber-100 text-amber-700 px-1 rounded">SOON</span>
              <i class="fa-solid fa-lock text-sm"></i>
              <span class="text-[9px]">OVI</span>
            </div>
          </nav>

          <DetailModal v-if="sel" :item="sel" @close="sel = null" />

          <div v-if="toast" class="fixed bottom-16 md:bottom-6 right-4 bg-slate-900 text-white text-[11px] font-bold px-3.5 py-2.5 rounded-2xl shadow-xl flex items-center gap-2 z-50 animate-bounce">
            <i class="fa-solid fa-circle-check text-emerald-400 text-xs"></i>
            <span>{{ toast }}</span>
          </div>
        </div>
      </transition>
    </div>

  </div>
</template>

<style scoped>
.fade-leave-active {
  transition: opacity 0.4s ease;
}
.fade-leave-to {
  opacity: 0;
}

.page-transition-enter-active,
.page-transition-leave-active {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

.page-transition-enter-from {
  opacity: 0;
  transform: translateY(8px);
}

.page-transition-leave-to {
  opacity: 0;
  transform: translateY(-8px);
}
</style>