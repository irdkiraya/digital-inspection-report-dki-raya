<script setup>
import { ref } from 'vue'
import { supabase } from '../supabase'

const emit = defineEmits(['loginSuccess'])

const email = ref('')
const password = ref('')
const loading = ref(false)
const errMsg = ref('')

const CITRA_RAYA_LEGACY_EMAIL = 'citraraya@daihatsu.co.id'
const CITRA_RAYA_TEAM_EMAILS = [
  CITRA_RAYA_LEGACY_EMAIL,
  'sa@citraraya.com',
  'mekanik@citraraya.com'
]

async function syncSerangTeamIds(profile) {
  try {
    const userEmail = (profile?.email || '').toLowerCase()
    if (userEmail === 'kabeng@serang.com' || userEmail === 'mekanik@serang.com') {
      const { data } = await supabase
        .from('profile')
        .select('id')
        .in('email', ['firman@serang.com', 'saira@serang.com', 'kabeng@serang.com', 'mekanik@serang.com'])
      if (data && data.length) {
        localStorage.setItem('serang_team_ids', JSON.stringify(data.map(p => p.id)))
      }
    } else {
      localStorage.removeItem('serang_team_ids')
    }
  } catch (e) {
    console.error('Gagal sync serang team ids:', e)
  }
}

async function syncCitraRayaMigrationIds(profile) {
  try {
    const userEmail = (profile?.email || '').toLowerCase()
    if (CITRA_RAYA_TEAM_EMAILS.includes(userEmail)) {
      const { data } = await supabase
        .from('profile')
        .select('id, email')
        .in('email', CITRA_RAYA_TEAM_EMAILS)

      if (data && data.length) {
        const allIds = Array.from(new Set(data.map(p => p.id).filter(Boolean)))
        localStorage.setItem('citra_raya_team_ids', JSON.stringify(allIds))

        const legacyRow = data.find(
          p => (p.email || '').toLowerCase() === CITRA_RAYA_LEGACY_EMAIL
        )
        if (legacyRow?.id) {
          localStorage.setItem('citra_raya_legacy_id', String(legacyRow.id))
        }
      }
    } else {
      localStorage.removeItem('citra_raya_team_ids')
      localStorage.removeItem('citra_raya_legacy_id')
    }
  } catch (e) {
    console.error('Gagal sync citra raya migration ids:', e)
  }
}

async function handleLogin() {
  errMsg.value = ''
  if (!email.value || !password.value) {
    errMsg.value = 'Email dan password wajib diisi.'
    return
  }

  loading.value = true

  try {
    const { data, error } = await supabase
      .from('profile')
      .select('*')
      .eq('email', email.value.trim())
      .eq('password', password.value.trim())
      .limit(1)

    if (error) {
      errMsg.value = 'Terjadi kesalahan pada database: ' + error.message
    } else if (!data || data.length === 0) {
      errMsg.value = 'Email atau password salah.'
    } else {
      const profile = data[0]

      const safeProfile = {
        id: profile.id || '',
        nama: profile.nama || 'Pengguna',
        email: profile.email || '',
        role: profile.role || 'sa',
        cabang: profile.cabang || 'Citra Raya',
        kota: profile.kota || '',
        alamat: profile.alamat || ''
      }

      localStorage.setItem('active_profile', JSON.stringify(safeProfile))
      await Promise.all([
        syncSerangTeamIds(safeProfile),
        syncCitraRayaMigrationIds(safeProfile)
      ])
      emit('loginSuccess', safeProfile)
    }
  } catch (err) {
    errMsg.value = 'Terjadi kesalahan sistem saat login.'
    console.error(err)
  } finally {
    loading.value = false
  }
}
</script>

<template>
  <div class="fixed inset-0 w-full h-[100dvh] bg-gradient-to-br from-slate-100 via-sky-50 to-blue-100 flex items-center justify-center p-4 font-sans overflow-hidden overscroll-none select-none">
    <!-- Ornamen Latar Modern -->
    <div class="absolute -top-24 -left-24 w-72 h-72 bg-sky-300/25 rounded-full blur-3xl pointer-events-none"></div>
    <div class="absolute -bottom-24 -right-24 w-72 h-72 bg-indigo-300/25 rounded-full blur-3xl pointer-events-none"></div>

    <!-- Card Login Presisi -->
    <div class="relative z-10 bg-white/95 backdrop-blur-xl rounded-[28px] border border-white shadow-[0_20px_50px_rgba(8,112,184,0.12)] w-full max-w-[360px] p-6 sm:p-7 flex flex-col justify-between space-y-5">

      <!-- Brand Header -->
      <div class="text-center space-y-2">
        <div class="w-12 h-12 bg-gradient-to-tr from-sky-600 to-indigo-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-sky-500/30">
          <i class="fa-solid fa-car-side text-lg text-white"></i>
        </div>
        <div>
          <h1 class="text-base font-extrabold text-slate-900 tracking-tight">ASTRA DAIHATSU</h1>
          <p class="text-[11px] text-slate-500 font-medium mt-0.5">Digital Inspection Report System</p>
        </div>
      </div>

      <!-- Form Login -->
      <form @submit.prevent="handleLogin" class="space-y-3.5">
        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-600 uppercase tracking-wider ml-1">Email Cabang / Role</label>
          <div class="relative">
            <i class="fa-regular fa-envelope absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
            <input
              type="email"
              v-model="email"
              placeholder="nama@cabang.com"
              class="w-full bg-slate-50/80 border border-slate-200 rounded-2xl pl-9 pr-3.5 py-2.5 text-xs font-medium text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-sky-600 focus:ring-4 focus:ring-sky-500/10 transition"
            />
          </div>
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-600 uppercase tracking-wider ml-1">Password</label>
          <div class="relative">
            <i class="fa-solid fa-lock absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
            <input
              type="password"
              v-model="password"
              placeholder="••••••••"
              class="w-full bg-slate-50/80 border border-slate-200 rounded-2xl pl-9 pr-3.5 py-2.5 text-xs font-medium text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-sky-600 focus:ring-4 focus:ring-sky-500/10 transition"
            />
          </div>
        </div>

        <div v-if="errMsg" class="p-2.5 bg-rose-50 border border-rose-200/80 text-rose-700 text-[11px] rounded-xl font-semibold flex items-center gap-2">
          <i class="fa-solid fa-circle-exclamation shrink-0"></i>
          <span>{{ errMsg }}</span>
        </div>

        <button
          type="submit"
          :disabled="loading"
          class="w-full py-3 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 active:scale-[0.99] text-white rounded-2xl font-bold text-xs tracking-wide transition-all shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer mt-1"
        >
          <i v-if="loading" class="fa-solid fa-spinner animate-spin"></i>
          <span>{{ loading ? 'Memverifikasi...' : 'Masuk Aplikasi' }}</span>
        </button>
      </form>

      <!-- Footer -->
      <div class="text-center pt-2 border-t border-slate-100">
        <p class="text-[9px] text-slate-400 font-medium tracking-wide">&copy; 2026 Fathin Fikry dev. All rights reserved.</p>
      </div>

    </div>
  </div>
</template>