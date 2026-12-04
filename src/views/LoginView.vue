<script setup>
import { ref } from 'vue'
import { supabase } from '../supabase'

const emit = defineEmits(['loginSuccess'])

const email = ref('')
const password = ref('')
const loading = ref(false)
const errMsg = ref('')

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
        kota: profile.kota || '',
        alamat: profile.alamat || ''
      }
      
      localStorage.setItem('active_profile', JSON.stringify(safeProfile))
      await syncSerangTeamIds(safeProfile)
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
  <!-- Menggunakan h-[100dvh] w-screen overflow-hidden agar terkunci sempurna di layar HP tanpa bisa digeser -->
  <div class="h-[100dvh] w-screen bg-[#F3F6FC] flex items-center justify-center p-3 font-sans overflow-hidden select-none">
    <div class="bg-white rounded-3xl border border-slate-200/90 shadow-xl w-full max-w-sm p-6 space-y-4">
      
      <!-- Header Login -->
      <div class="text-center space-y-1.5">
        <div class="w-12 h-12 bg-sky-600 rounded-2xl flex items-center justify-center mx-auto shadow-md shadow-sky-200">
          <i class="fa-solid fa-car-side text-xl text-white"></i>
        </div>
        <h1 class="text-base font-extrabold text-slate-900 tracking-tight">ASTRA DAIHATSU</h1>
        <p class="text-[11px] text-slate-500 font-medium">Login Cabang · Inspection Report</p>
      </div>

      <!-- Form Login -->
      <form @submit.prevent="handleLogin" class="space-y-3">
        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Email Cabang / Role</label>
          <input 
            type="email" 
            v-model="email" 
            placeholder="Masukkan email akun" 
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 transition shadow-2xs"
          />
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Password</label>
          <input 
            type="password" 
            v-model="password" 
            placeholder="••••••••" 
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 transition shadow-2xs"
          />
        </div>

        <div v-if="errMsg" class="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-[11px] rounded-xl font-bold flex items-center gap-2">
          <i class="fa-solid fa-circle-exclamation"></i>
          <span>{{ errMsg }}</span>
        </div>

        <button 
          type="submit" 
          :disabled="loading"
          class="w-full py-3 bg-sky-600 hover:bg-sky-700 text-white rounded-xl font-bold text-xs transition shadow-md shadow-sky-200 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer mt-1"
        >
          <i v-if="loading" class="fa-solid fa-spinner animate-spin"></i>
          <span>{{ loading ? 'Memproses...' : 'Masuk Aplikasi' }}</span>
        </button>
      </form>

      <div class="text-center pt-1 border-t border-slate-100">
        <p class="text-[9px] text-slate-400">&copy; 2026 Fathin Fikry dev. All rights reserved.</p>
      </div>

    </div>
  </div>
</template>