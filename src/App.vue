<script setup>
import { ref, onMounted } from 'vue'
import ListView from './views/ListView.vue'
import FormView from './views/FormView.vue'
import LoginView from './views/LoginView.vue'
import KedatanganView from './views/KedatanganView.vue'
import OviView from './views/OviView.vue'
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
  setTimeout(() => { isLoading.value = false }, 800)
})

function handleLoginSuccess(profile) {
  currentProfile.value = profile
  page.value = profile.role === 'mekanik' ? 'form' : 'list'
  flash('Selamat datang, ' + profile.nama)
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
  toast.value = m
  setTimeout(() => (toast.value = ''), 2200)
}

function openWalletService() {
  editItem.value = null
  page.value = 'ws'
  flash('(WS) Wallet Service — Coming Soon')
}

function onSave(rec) {
  if (editItem.value) {
    const idx = rows.value.findIndex(r => r.id === editItem.value.id)
    if (idx !== -1) rows.value[idx] = { ...editItem.value, ...rec }
    editItem.value = null
    flash('Data berhasil diperbarui')
  } else {
    rows.value.unshift({ id: 'INS-' + String(rows.value.length + 1).padStart(4, '0'), ...rec })
    flash('Data berhasil disimpan')
  }
  if (currentProfile.value?.role !== 'mekanik') page.value = 'list'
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
  <div class="font-sans antialiased text-slate-800 fixed inset-0 w-full h-[100dvh] overflow-hidden overscroll-none touch-none bg-[#F1F5F9] select-none flex flex-col">
    
    <transition name="fade">
      <div v-if="isLoading" class="fixed inset-0 z-50 bg-gradient-to-br from-sky-600 via-blue-600 to-indigo-700 flex flex-col items-center justify-center text-white px-4">
        <div class="text-center space-y-3">
          <div class="w-14 h-14 bg-white/15 backdrop-blur-md rounded-2xl border border-white/25 flex items-center justify-center mx-auto shadow-xl">
            <i class="fa-solid fa-car-side text-xl text-white"></i>
          </div>
          <div>
            <h1 class="text-lg font-extrabold tracking-wider">ASTRA DAIHATSU</h1>
            <p class="text-[11px] text-sky-100 font-medium mt-0.5">Digital Inspection Report</p>
          </div>
          <div class="pt-3 flex flex-col items-center gap-2">
            <div class="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin"></div>
          </div>
        </div>
      </div>
    </transition>

    <div class="flex-1 min-h-0 w-full overflow-hidden relative flex flex-col">
      <transition name="page-transition" mode="out-in">
        <LoginView v-if="!currentProfile" @loginSuccess="handleLoginSuccess" key="login" />

        <div v-else key="app" class="h-full w-full flex flex-col md:flex-row md:p-4 md:gap-5 overflow-hidden relative">

          <aside class="hidden md:flex w-68 bg-white rounded-3xl p-4.5 flex-col justify-between shadow-sm border border-slate-200/80 shrink-0 h-full">
            <div>
              <div class="mb-6 px-2">
                <h1 class="font-extrabold text-slate-900 text-sm tracking-wide">ASTRA DAIHATSU</h1>
                <div class="flex items-center gap-2 mt-1">
                  <span class="text-[11px] text-slate-500 font-medium truncate">{{ currentProfile.nama }} · {{ currentProfile.kota }}</span>
                  <span class="px-1.5 py-0.5 text-[8px] font-extrabold uppercase tracking-wider bg-sky-100 text-sky-700 rounded-md shrink-0">
                    {{ currentProfile.role }}
                  </span>
                </div>
              </div>

              <nav class="space-y-2">
                <button
                  type="button"
                  v-if="['sa', 'kabeng'].includes(currentProfile.role)"
                  class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'list' ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white border-transparent shadow-md shadow-blue-500/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60'"
                  @click="page = 'list'; editItem = null">
                  <div class="p-1.5 rounded-lg" :class="page === 'list' ? 'bg-white/20' : 'bg-slate-100'">
                    <i class="fa-solid fa-layer-group text-xs"></i>
                  </div>
                  <span>Data Inspeksi</span>
                </button>

                <button
                  type="button"
                  class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'form' ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white border-transparent shadow-md shadow-blue-500/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60'"
                  @click="page = 'form'; editItem = null">
                  <div class="p-1.5 rounded-lg" :class="page === 'form' ? 'bg-white/20' : 'bg-slate-100'">
                    <i class="fa-solid fa-circle-plus text-xs"></i>
                  </div>
                  <span>Input Form</span>
                </button>

                <button
                  type="button"
                  class="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'attendance' ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white border-transparent shadow-md shadow-blue-500/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60'"
                  @click="page = 'attendance'; editItem = null">
                  <div class="p-1.5 rounded-lg" :class="page === 'attendance' ? 'bg-white/20' : 'bg-slate-100'">
                    <i class="fa-solid fa-clipboard-user text-xs"></i>
                  </div>
                  <span>Kedatangan</span>
                </button>

                <button
                  type="button"
                  class="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'ovi' ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white border-transparent shadow-md shadow-blue-500/20' : 'bg-white text-slate-600 border-slate-200/80 hover:bg-sky-50/60'"
                  @click="page = 'ovi'; editItem = null">
                  <div class="flex items-center gap-3">
                    <div class="p-1.5 rounded-lg" :class="page === 'ovi' ? 'bg-white/20' : 'bg-slate-100'">
                      <i class="fa-solid fa-calendar-check text-xs"></i>
                    </div>
                    <div class="flex flex-col text-left">
                      <span class="leading-tight">OVI</span>
                      <span class="text-[9px] font-normal opacity-80 leading-tight mt-0.5">Priority & H-7</span>
                    </div>
                  </div>
                </button>

                <button
                  type="button"
                  class="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl text-xs font-bold transition-all text-left border cursor-pointer"
                  :class="page === 'ws' ? 'bg-gradient-to-r from-indigo-600 via-blue-600 to-violet-600 text-white border-transparent shadow-md shadow-indigo-500/20' : 'bg-gradient-to-r from-slate-50 via-indigo-50/40 to-violet-50/40 text-slate-700 border-indigo-200/80 hover:border-indigo-300'"
                  @click="openWalletService">
                  <div class="flex items-center gap-3 min-w-0">
                    <div class="p-1.5 rounded-lg shrink-0" :class="page === 'ws' ? 'bg-white/20' : 'bg-indigo-100/80 text-indigo-600'">
                      <i class="fa-solid fa-wallet text-xs"></i>
                    </div>
                    <div class="flex flex-col text-left min-w-0">
                      <span class="leading-tight truncate">(WS) Wallet Service</span>
                      <span class="text-[9px] font-bold leading-tight mt-0.5" :class="page === 'ws' ? 'text-indigo-100' : 'text-indigo-600'">Coming Soon</span>
                    </div>
                  </div>
                  <span
                    class="px-1.5 py-0.5 rounded-full text-[8px] font-extrabold uppercase tracking-wider shrink-0"
                    :class="page === 'ws' ? 'bg-white/20 text-white' : 'bg-indigo-600 text-white'">
                    Soon
                  </span>
                </button>
              </nav>
            </div>

            <div class="pt-3 border-t border-slate-200 mt-auto">
              <div class="px-1 flex items-center justify-between">
                <div class="flex items-center gap-2.5 overflow-hidden">
                  <div class="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-500 to-blue-600 text-white flex items-center justify-center font-bold text-xs shrink-0 shadow-xs">
                    {{ currentProfile.nama.charAt(0) }}
                  </div>
                  <div class="overflow-hidden">
                    <p class="text-[11px] font-bold text-slate-800 truncate">{{ currentProfile.nama }}</p>
                    <p class="text-[9px] text-slate-500 truncate">{{ currentProfile.email }}</p>
                  </div>
                </div>
                <button type="button" @click="handleLogout" class="text-slate-400 hover:text-rose-600 transition p-1.5 cursor-pointer shrink-0" title="Keluar Akun">
                  <i class="fa-solid fa-right-from-bracket text-xs"></i>
                </button>
              </div>
              <div class="mt-3 pt-2 border-t border-dashed border-slate-200 text-center">
                <p class="text-[8px] text-slate-400 font-medium whitespace-nowrap overflow-hidden text-ellipsis">
                  @2026 Fathin Fikry dev. All rights reserved
                </p>
              </div>
            </div>
          </aside>

          <main class="flex-1 min-h-0 bg-white md:rounded-3xl overflow-hidden shadow-sm md:border border-slate-200/95 flex flex-col min-w-0 h-full">
            
            <header class="bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 px-4 py-3 text-white shrink-0 shadow-sm relative overflow-hidden md:hidden">
              <div class="relative z-10 flex items-center justify-between gap-2">
                <div class="flex items-center gap-2.5 overflow-hidden">
                  <div class="w-8 h-8 rounded-xl bg-white/15 backdrop-blur-md border border-white/20 flex items-center justify-center shrink-0">
                    <i class="fa-solid fa-car-side text-xs text-white"></i>
                  </div>
                  <div class="overflow-hidden">
                    <h1 class="text-[13px] font-extrabold tracking-wide leading-tight truncate">ASTRA DAIHATSU</h1>
                    <p class="text-[10px] text-sky-100 font-medium truncate mt-0.5">{{ currentProfile.nama }} · {{ currentProfile.kota }}</p>
                  </div>
                </div>
                <button type="button" @click="handleLogout" class="bg-white/15 hover:bg-white/25 active:scale-95 text-white px-2.5 py-1.5 rounded-xl text-[10px] font-bold transition flex items-center gap-1.5 backdrop-blur-md border border-white/20 cursor-pointer shrink-0">
                  <i class="fa-solid fa-right-from-bracket text-[10px]"></i>
                  <span>Keluar</span>
                </button>
              </div>
            </header>

            <header class="hidden md:flex bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 px-6 py-4 text-white shrink-0 shadow-sm relative overflow-hidden items-center justify-between">
              <div>
                <h1 class="text-base font-extrabold tracking-wide">ASTRA DAIHATSU</h1>
                <p class="text-xs text-sky-100 font-medium mt-0.5">{{ currentProfile.nama }} · {{ currentProfile.kota }} · <span class="uppercase font-bold">{{ currentProfile.role }}</span></p>
              </div>
              <button type="button" @click="handleLogout" class="bg-white/20 hover:bg-white/30 text-white px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 backdrop-blur-sm cursor-pointer shadow-xs">
                <i class="fa-solid fa-right-from-bracket"></i> Keluar
              </button>
            </header>

            <div class="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y pb-20 md:pb-4 bg-[#F8FAFC]/60">
              <ListView v-if="page === 'list' && ['sa', 'kabeng'].includes(currentProfile.role)" :key="refreshKey" :rows="rows" @detail="sel = $event" @edit="onEdit" @remove="onDelete" />
              <FormView v-else-if="page === 'form'" :initialData="editItem" @save="onSave" />
              <KedatanganView v-else-if="page === 'attendance'" :totalReportsOverride="rows.length" @detail="sel = $event" />
              <OviView v-else-if="page === 'ovi'" :rows="rows" />
              <div v-else-if="page === 'ws'" class="h-full flex flex-col items-center justify-center p-5 text-center">
                <div class="max-w-md w-full bg-white rounded-3xl border border-indigo-200/80 p-6 shadow-sm space-y-3">
                  <div class="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 via-blue-600 to-violet-600 text-white flex items-center justify-center mx-auto shadow-md">
                    <i class="fa-solid fa-wallet text-lg"></i>
                  </div>
                  <span class="inline-block px-3 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider bg-indigo-50 text-indigo-700 border border-indigo-200">
                    Coming Soon
                  </span>
                  <h2 class="text-base font-extrabold text-slate-900">(WS) Wallet Service</h2>
                  <p class="text-xs text-slate-500 leading-relaxed">
                    Modul layanan Wallet Service sedang dalam tahap pengembangan untuk cabang {{ currentProfile.kota || 'Astra Daihatsu' }}.
                  </p>
                  <div class="pt-1">
                    <button
                      type="button"
                      @click="page = ['sa', 'kabeng'].includes(currentProfile.role) ? 'list' : 'form'"
                      class="px-4 py-2 rounded-xl bg-gradient-to-r from-sky-600 to-blue-600 text-white text-xs font-bold cursor-pointer">
                      Kembali ke Menu Utama
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </main>

          <nav class="md:hidden fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-lg border-t border-slate-200/90 px-2 py-1.5 flex items-center justify-around z-40 shadow-[0_-4px_20px_rgba(15,23,42,0.06)]">
            <button 
              type="button"
              @click="page = 'form'; editItem = null" 
              class="flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-all cursor-pointer"
              :class="page === 'form' ? 'text-blue-600 bg-blue-50/80 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-semibold'">
              <i class="fa-solid fa-circle-plus text-sm"></i>
              <span class="text-[9px] tracking-tight truncate">Input Form</span>
            </button>

            <button 
              type="button"
              @click="page = 'attendance'; editItem = null" 
              class="flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-all cursor-pointer"
              :class="page === 'attendance' ? 'text-blue-600 bg-blue-50/80 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-semibold'">
              <i class="fa-solid fa-clipboard-user text-sm"></i>
              <span class="text-[9px] tracking-tight truncate">Kedatangan</span>
            </button>

            <button 
              type="button"
              @click="page = 'ovi'; editItem = null" 
              class="flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-all cursor-pointer"
              :class="page === 'ovi' ? 'text-blue-600 bg-blue-50/80 font-extrabold' : 'text-slate-400 hover:text-slate-600 font-semibold'">
              <i class="fa-solid fa-calendar-check text-sm"></i>
              <span class="text-[9px] tracking-tight truncate">OVI</span>
            </button>

            <button 
              type="button"
              @click="openWalletService" 
              class="flex-1 flex flex-col items-center justify-center gap-0.5 py-1.5 rounded-2xl transition-all cursor-pointer"
              :class="page === 'ws' ? 'text-indigo-600 bg-indigo-50/80 font-extrabold' : 'text-indigo-500 hover:text-indigo-700 font-semibold'">
              <i class="fa-solid fa-wallet text-sm"></i>
              <span class="text-[9px] tracking-tight truncate">(WS) Wallet</span>
              <span class="text-[7px] font-extrabold uppercase leading-none px-1 py-0.5 rounded bg-indigo-100 text-indigo-700">Coming Soon</span>
            </button>
          </nav>

          <DetailModal v-if="sel" :item="sel" @close="sel = null" />

          <div v-if="toast" class="fixed bottom-18 md:bottom-6 right-4 left-4 md:left-auto bg-slate-900/95 backdrop-blur-md text-white text-[11px] font-bold px-4 py-3 rounded-2xl shadow-xl flex items-center justify-center md:justify-start gap-2 z-50">
            <i class="fa-solid fa-circle-check text-emerald-400 text-xs"></i>
            <span>{{ toast }}</span>
          </div>
        </div>
      </transition>
    </div>

  </div>
</template>

<style scoped>
.fade-leave-active { transition: opacity 0.35s ease; }
.fade-leave-to { opacity: 0; }
.page-transition-enter-active, .page-transition-leave-active { transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1); }
.page-transition-enter-from { opacity: 0; transform: translateY(6px); }
.page-transition-leave-to { opacity: 0; transform: translateY(-6px); }
</style>