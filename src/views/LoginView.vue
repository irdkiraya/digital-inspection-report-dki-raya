<script setup>
import { ref } from 'vue'
import { supabase } from '../supabase'

const emit = defineEmits(['loginSuccess'])

const email = ref('')
const password = ref('')
const otpCode = ref('')
const otpStep = ref(false)
const otpTargetEmail = ref('')
const otpExpiresAt = ref(0)
const generatedOtpDebug = ref('') // hanya dipakai bila Edge Function belum aktif
const loading = ref(false)
const errMsg = ref('')
const infoMsg = ref('')
const pendingProfile = ref(null)

const OTP_SENDER_NAME = 'IR Digitalisasi'
const OTP_SENDER_EMAIL = 'ircitraraya@gmail.com'

const CITRA_RAYA_LEGACY_EMAIL = 'citraraya@daihatsu.co.id'
const CITRA_RAYA_TEAM_EMAILS = [
  CITRA_RAYA_LEGACY_EMAIL,
  'sa@citraraya.com',
  'sa@citrarya.com',
  'mekanik@citraraya.com'
]

const OTP_RECIPIENT_MAP = {
  'mekanik@citraraya.com': 'zukojatmikov@gmail.com',
  'sa@citraraya.com': 'zukojatmikov@gmail.com',
  'sa@citrarya.com': 'zukojatmikov@gmail.com'
}

function getOtpRecipientForLoginEmail(loginEmail) {
  const normalized = String(loginEmail || '').trim().toLowerCase()
  return OTP_RECIPIENT_MAP[normalized] || ''
}

function createSixDigitOtp() {
  const arr = new Uint32Array(1)
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(arr)
    return String(100000 + (arr[0] % 900000))
  }
  return String(Math.floor(100000 + Math.random() * 900000))
}

async function dispatchOtpEmail(recipientEmail, code, loginUserEmail) {
  try {
    const { data, error } = await supabase.functions.invoke('send-login-otp', {
      body: {
        to: recipientEmail,
        code,
        login_email: loginUserEmail,
        from_name: OTP_SENDER_NAME,
        from_email: OTP_SENDER_EMAIL,
        from: `${OTP_SENDER_NAME} <${OTP_SENDER_EMAIL}>`
      }
    })
    if (!error && data?.sent !== false) {
      return { sentViaFunction: true, errorMessage: '' }
    }
    return {
      sentViaFunction: false,
      errorMessage: error?.message || data?.error || ''
    }
  } catch (e) {
    return {
      sentViaFunction: false,
      errorMessage: e?.message || ''
    }
  }
}

async function sendOtpForPendingLogin() {
  errMsg.value = ''
  const target = otpTargetEmail.value || getOtpRecipientForLoginEmail(pendingProfile.value?.email)
  if (!target) return

  const code = createSixDigitOtp()
  const ttlMs = 3 * 60 * 1000 // berlaku 3 menit
  otpExpiresAt.value = Date.now() + ttlMs
  otpCode.value = ''
  generatedOtpDebug.value = ''

  const otpRecord = {
    login_email: String(pendingProfile.value?.email || '').toLowerCase(),
    recipient_email: target,
    from_name: OTP_SENDER_NAME,
    from_email: OTP_SENDER_EMAIL,
    code,
    expires_at: otpExpiresAt.value,
    used: false
  }
  sessionStorage.setItem('pending_citra_raya_otp', JSON.stringify(otpRecord))

  const result = await dispatchOtpEmail(target, code, otpRecord.login_email)
  if (result.sentViaFunction) {
    infoMsg.value = `Kode OTP 6 digit telah dikirim dari ${OTP_SENDER_NAME} (${OTP_SENDER_EMAIL}) ke ${target} (berlaku 3 menit).`
  } else {
    generatedOtpDebug.value = code
    infoMsg.value = `Kode OTP disiapkan untuk ${target} dari ${OTP_SENDER_NAME} <${OTP_SENDER_EMAIL}> (berlaku 3 menit).${result.errorMessage ? ` Catatan server: ${result.errorMessage}` : ''}`
  }
}

async function completeLoginWithProfile(profile) {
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
  infoMsg.value = ''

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
      const otpTarget = getOtpRecipientForLoginEmail(profile.email || email.value)

      if (otpTarget) {
        pendingProfile.value = profile
        otpTargetEmail.value = otpTarget
        otpStep.value = true
        await sendOtpForPendingLogin()
      } else {
        await completeLoginWithProfile(profile)
      }
    }
  } catch (err) {
    errMsg.value = 'Terjadi kesalahan sistem saat login.'
    console.error(err)
  } finally {
    loading.value = false
  }
}

async function handleVerifyOtp() {
  errMsg.value = ''
  const cleanedCode = String(otpCode.value || '').trim()
  if (cleanedCode.length !== 6) {
    errMsg.value = 'Masukkan 6 digit kode OTP.'
    return
  }

  loading.value = true
  try {
    const raw = JSON.parse(sessionStorage.getItem('pending_citra_raya_otp') || 'null')
    if (!raw || !raw.code) {
      errMsg.value = 'Kode OTP tidak ditemukan. Klik Kirim Ulang OTP.'
      return
    }
    if (raw.used) {
      errMsg.value = 'Kode OTP sudah digunakan. Klik Kirim Ulang OTP.'
      return
    }
    if (Date.now() > Number(raw.expires_at || 0)) {
      errMsg.value = 'Kode OTP sudah kedaluwarsa. Klik Kirim Ulang OTP.'
      return
    }
    if (cleanedCode !== String(raw.code)) {
      errMsg.value = 'Kode OTP salah.'
      return
    }

    raw.used = true
    sessionStorage.setItem('pending_citra_raya_otp', JSON.stringify(raw))
    sessionStorage.removeItem('pending_citra_raya_otp')

    const profileToComplete = pendingProfile.value
    otpStep.value = false
    generatedOtpDebug.value = ''
    await completeLoginWithProfile(profileToComplete)
  } catch (err) {
    errMsg.value = 'Gagal memverifikasi kode OTP.'
    console.error(err)
  } finally {
    loading.value = false
  }
}

function cancelOtpStep() {
  otpStep.value = false
  otpCode.value = ''
  errMsg.value = ''
  infoMsg.value = ''
  generatedOtpDebug.value = ''
  pendingProfile.value = null
  sessionStorage.removeItem('pending_citra_raya_otp')
}
</script>

<template>
  <div class="fixed inset-0 w-full h-[100dvh] bg-gradient-to-br from-slate-100 via-sky-50 to-blue-100 flex items-center justify-center p-4 font-sans overflow-hidden overscroll-none select-none">
    <div class="absolute -top-24 -left-24 w-72 h-72 bg-sky-300/25 rounded-full blur-3xl pointer-events-none"></div>
    <div class="absolute -bottom-24 -right-24 w-72 h-72 bg-indigo-300/25 rounded-full blur-3xl pointer-events-none"></div>

    <div class="relative z-10 bg-white/95 backdrop-blur-xl rounded-[28px] border border-white shadow-[0_20px_50px_rgba(8,112,184,0.12)] w-full max-w-[360px] p-6 sm:p-7 flex flex-col justify-between space-y-5">

      <div class="text-center space-y-2">
        <div class="w-12 h-12 bg-gradient-to-tr from-sky-600 to-indigo-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-sky-500/30">
          <i class="fa-solid fa-car-side text-lg text-white"></i>
        </div>
        <div>
          <h1 class="text-base font-extrabold text-slate-900 tracking-tight">ASTRA DAIHATSU</h1>
          <p class="text-[11px] text-slate-500 font-medium mt-0.5">Digital Inspection Report System</p>
        </div>
      </div>

      <form v-if="!otpStep" @submit.prevent="handleLogin" class="space-y-3.5">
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

      <form v-else @submit.prevent="handleVerifyOtp" class="space-y-3.5">
        <div class="p-2.5 bg-sky-50 border border-sky-200/80 text-sky-900 text-[11px] rounded-xl font-medium space-y-1">
          <p class="font-bold">Verifikasi OTP Citra Raya</p>
          <p class="text-[10px] text-sky-800 break-all">
            Akun: <strong>{{ pendingProfile?.email }}</strong><br />
            Pengirim: <strong>{{ OTP_SENDER_NAME }} &lt;{{ OTP_SENDER_EMAIL }}&gt;</strong><br />
            Tujuan OTP: <strong>{{ otpTargetEmail }}</strong>
          </p>
          <p v-if="infoMsg" class="text-[10px] font-semibold text-emerald-700">{{ infoMsg }}</p>
          <p v-if="generatedOtpDebug" class="text-[10px] font-bold text-amber-800 bg-amber-100/80 px-2 py-1 rounded-lg">
            Kode OTP (mode lokal): {{ generatedOtpDebug }}
          </p>
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-600 uppercase tracking-wider ml-1">Kode OTP (6 Digit)</label>
          <input
            type="text"
            inputmode="numeric"
            maxlength="6"
            v-model="otpCode"
            placeholder="000000"
            class="w-full bg-slate-50/80 border border-slate-200 rounded-2xl px-3.5 py-2.5 text-sm font-extrabold tracking-[0.35em] text-center text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-sky-600 focus:ring-4 focus:ring-sky-500/10 transition"
          />
        </div>

        <div v-if="errMsg" class="p-2.5 bg-rose-50 border border-rose-200/80 text-rose-700 text-[11px] rounded-xl font-semibold flex items-center gap-2">
          <i class="fa-solid fa-circle-exclamation shrink-0"></i>
          <span>{{ errMsg }}</span>
        </div>

        <button
          type="submit"
          :disabled="loading"
          class="w-full py-3 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 active:scale-[0.99] text-white rounded-2xl font-bold text-xs tracking-wide transition-all shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          <i v-if="loading" class="fa-solid fa-spinner animate-spin"></i>
          <span>{{ loading ? 'Memeriksa OTP...' : 'Verifikasi & Masuk' }}</span>
        </button>

        <div class="flex items-center justify-between text-[10px] font-bold pt-0.5">
          <button
            type="button"
            @click="sendOtpForPendingLogin"
            class="text-sky-700 hover:underline cursor-pointer"
          >
            Kirim Ulang OTP
          </button>
          <button
            type="button"
            @click="cancelOtpStep"
            class="text-slate-500 hover:text-slate-700 cursor-pointer"
          >
            Batal / Ganti Akun
          </button>
        </div>
      </form>

      <div class="text-center pt-2 border-t border-slate-100">
        <p class="text-[9px] text-slate-400 font-medium tracking-wide">&copy; 2026 Fathin Fikry dev. All rights reserved.</p>
      </div>
    </div>
  </div>
</template>