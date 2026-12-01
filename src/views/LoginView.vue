<script setup>
import { ref } from 'vue'
import { supabase } from '../supabase'

const emit = defineEmits(['loginSuccess'])

const email = ref('')
const password = ref('')
const loading = ref(false)
const errMsg = ref('')

async function handleLogin() {
  errMsg.value = ''
  if (!email.value || !password.value) {
    errMsg.value = 'Email dan password wajib diisi.'
    return
  }

  loading.value = true

  try {
    // Menggunakan .limit(1) alih-alih .single() untuk menghindari error 406/PGRST116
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
      // Login Berhasil, ambil data profil pertama
      const profile = data[0]
      
      // Simpan profil lengkap beserta rolenya ke localStorage
      localStorage.setItem('active_profile', JSON.stringify(profile))
      
      emit('loginSuccess', profile)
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
  <div class="min-h-screen bg-[#F3F6FC] flex items-center justify-center p-4 font-['Poppins',sans-serif]">
    <div class="bg-white rounded-3xl border border-slate-200/90 shadow-xl w-full max-w-md p-8 space-y-6">
      
      <!-- Header Login -->
      <div class="text-center space-y-2">
        <div class="w-14 h-14 bg-sky-600 rounded-2xl flex items-center justify-center mx-auto shadow-md shadow-sky-200">
          <i class="fa-solid fa-car-side text-2xl text-white"></i>
        </div>
        <h1 class="text-xl font-extrabold text-slate-900 tracking-tight">ASTRA DAIHATSU</h1>
        <p class="text-xs text-slate-500 font-medium">Login Cabang · Inspection Report</p>
      </div>

      <!-- Form Login -->
      <form @submit.prevent="handleLogin" class="space-y-4">
        <div class="space-y-1.5">
          <label class="text-[11px] font-bold text-slate-700 uppercase tracking-wide">Email Cabang / Role</label>
          <input 
            type="email" 
            v-model="email" 
            placeholder="contoh@serang.com" 
            class="w-full bg-white border border-slate-300 rounded-2xl px-4 py-3 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 transition shadow-2xs"
          />
        </div>

        <div class="space-y-1.5">
          <label class="text-[11px] font-bold text-slate-700 uppercase tracking-wide">Password</label>
          <input 
            type="password" 
            v-model="password" 
            placeholder="••••••••" 
            class="w-full bg-white border border-slate-300 rounded-2xl px-4 py-3 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 transition shadow-2xs"
          />
        </div>

        <div v-if="errMsg" class="p-3 bg-rose-50 border border-rose-200 text-rose-700 text-xs rounded-xl font-bold flex items-center gap-2">
          <i class="fa-solid fa-circle-exclamation"></i>
          <span>{{ errMsg }}</span>
        </div>

        <button 
          type="submit" 
          :disabled="loading"
          class="w-full py-3.5 bg-sky-600 hover:bg-sky-700 text-white rounded-2xl font-bold text-xs transition shadow-md shadow-sky-200 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          <i v-if="loading" class="fa-solid fa-spinner animate-spin"></i>
          <span>{{ loading ? 'Memproses...' : 'Masuk Aplikasi' }}</span>
        </button>
      </form>

      <!-- Info Credential Uji Coba -->
      <div class="bg-slate-50 p-3.5 rounded-2xl border border-slate-200/80 text-[11px] text-slate-600 space-y-1">
        <p class="font-bold text-slate-700">Informasi Akun Cabang Serang:</p>
        <p>• SA: <code class="text-sky-600 font-semibold">sa@serang.com</code> (SA123)</p>
        <p>• Mekanik: <code class="text-sky-600 font-semibold">mekanik@serang.com</code> (M123)</p>
        <p>• Kabeng: <code class="text-sky-600 font-semibold">kabeng@serang.com</code> (Kb123)</p>
      </div>

      <div class="text-center pt-1 border-t border-slate-100">
        <p class="text-[10px] text-slate-400">&copy; 2026 Fathin Fikry dev. All rights reserved.</p>
      </div>

    </div>
  </div>
</template>