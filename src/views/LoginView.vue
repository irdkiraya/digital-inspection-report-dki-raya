<script setup>
import { ref, computed } from 'vue'
import { supabase } from '../supabase'

const emit = defineEmits(['loginSuccess'])

const email = ref('')
const password = ref('')
const otpCode = ref('')
const otpStep = ref(false)
const otpMode = ref('email') // 'email' | 'authenticator'
const otpTargetEmail = ref('')
const otpExpiresAt = ref(0)
const loading = ref(false)
const errMsg = ref('')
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

const isAuthenticatorMode = computed(() => otpMode.value === 'authenticator')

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
      return { sent: true }
    }
    return { sent: false }
  } catch {
    return { sent: false }
  }
}

async function sendOtpForPendingLogin() {
  if (isAuthenticatorMode.value) return
  errMsg.value = ''
  const target = otpTargetEmail.value || getOtpRecipientForLoginEmail(pendingProfile.value?.email)
  if (!target) return

  const code = createSixDigitOtp()
  const ttlMs = 3 * 60 * 1000 // berlaku 3 menit
  otpExpiresAt.value = Date.now() + ttlMs
  otpCode.value = ''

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
  if (!result.sent) {
    errMsg.value = 'Kode OTP gagal dikirim. Silakan coba kirim ulang.'
  }
}

async function verifyAuthenticatorCode(loginEmail, token) {
  const { data, error } = await supabase.functions.invoke('verify-totp', {
    body: {
      email: loginEmail,
      token
    }
  })
  if (error) {
    throw new Error(error.message || 'Gagal menghubungi server verifikasi.')
  }
  return Boolean(data?.valid)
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
      const loginEmail = String(profile.email || email.value).trim().toLowerCase()
      const mfaType = String(profile.mfa_type || 'email').trim().toLowerCase()
      const otpTarget = getOtpRecipientForLoginEmail(loginEmail)

      if (mfaType === 'authenticator') {
        pendingProfile.value = profile
        otpMode.value = 'authenticator'
        otpCode.value = ''
        otpStep.value = true
      } else if (otpTarget) {
        pendingProfile.value = profile
        otpMode.value = 'email'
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
    if (isAuthenticatorMode.value) {
      const loginEmail = String(pendingProfile.value?.email || '').trim().toLowerCase()
      const isValid = await verifyAuthenticatorCode(loginEmail, cleanedCode)
      if (!isValid) {
        errMsg.value = 'Kode autentikator salah atau sudah berganti.'
        return
      }
    } else {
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
    }

    const profileToComplete = pendingProfile.value
    otpStep.value = false
    await completeLoginWithProfile(profileToComplete)
  } catch (err) {
    errMsg.value = err?.message || 'Gagal memverifikasi kode OTP.'
    console.error(err)
  } finally {
    loading.value = false
  }
}

function cancelOtpStep() {
  otpStep.value = false
  otpMode.value = 'email'
  otpCode.value = ''
  errMsg.value = ''
  pendingProfile.value = null
  sessionStorage.removeItem('pending_citra_raya_otp')
}
</script>

<template>
  <div class="fixed inset-0 w-full h-[100dvh] bg-gradient-to-br from-slate-100 via-sky-50 to-indigo-100 flex items-center justify-center p-4 font-sans overflow-hidden overscroll-none select-none">
    <div class="absolute -top-28 -left-28 w-80 h-80 bg-sky-400/20 rounded-full blur-3xl pointer-events-none"></div>
    <div class="absolute -bottom-28 -right-28 w-80 h-80 bg-indigo-500/20 rounded-full blur-3xl pointer-events-none"></div>

    <div class="relative z-10 bg-white/90 backdrop-blur-2xl rounded-[32px] border border-white/90 shadow-[0_24px_60px_rgba(15,23,42,0.12)] w-full max-w-[368px] p-6 sm:p-7 flex flex-col justify-between space-y-6 transition-all duration-300">

      <div class="text-center space-y-2.5">
        <div class="w-14 h-14 bg-gradient-to-tr from-sky-600 via-blue-600 to-indigo-600 rounded-2xl flex items-center justify-center mx-auto shadow-lg shadow-blue-600/30 ring-4 ring-sky-500/10">
          <i class="fa-solid fa-car-side text-xl text-white"></i>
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
              class="w-full bg-slate-50/90 border border-slate-200/90 rounded-2xl pl-9 pr-3.5 py-2.5 text-xs font-medium text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-sky-600 focus:ring-4 focus:ring-sky-500/10 transition"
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
              class="w-full bg-slate-50/90 border border-slate-200/90 rounded-2xl pl-9 pr-3.5 py-2.5 text-xs font-medium text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-sky-600 focus:ring-4 focus:ring-sky-500/10 transition"
            />
          </div>
        </div>

        <div v-if="errMsg" class="p-2.5 bg-rose-50/95 border border-rose-200/80 text-rose-700 text-[11px] rounded-2xl font-semibold flex items-center gap-2">
          <i class="fa-solid fa-circle-exclamation shrink-0"></i>
          <span>{{ errMsg }}</span>
        </div>

        <button
          type="submit"
          :disabled="loading"
          class="w-full py-3 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 active:scale-[0.98] text-white rounded-2xl font-bold text-xs tracking-wide transition-all shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer mt-1"
        >
          <i v-if="loading" class="fa-solid fa-spinner animate-spin"></i>
          <span>{{ loading ? 'Memverifikasi...' : 'Masuk Aplikasi' }}</span>
        </button>
      </form>

      <form v-else @submit.prevent="handleVerifyOtp" class="space-y-4">
        <div class="space-y-2 text-center">
          <label class="block text-[11px] font-extrabold text-slate-700 uppercase tracking-[0.14em]">
            KODE OTP (6 DIGIT)
          </label>
          <div class="relative rounded-2xl bg-gradient-to-b from-slate-50 to-sky-50/60 p-1 border border-slate-200/90 focus-within:border-sky-600 focus-within:ring-4 focus-within:ring-sky-500/15 transition-all">
            <input
              type="text"
              inputmode="numeric"
              maxlength="6"
              v-model="otpCode"
              @input="otpCode = otpCode.replace(/\D/g, '').slice(0, 6)"
              placeholder="••••••"
              autofocus
              class="w-full bg-white rounded-xl px-3.5 py-3 text-base font-extrabold tracking-[0.45em] text-center text-slate-900 placeholder-slate-300 focus:outline-none transition"
            />
          </div>
        </div>

        <div v-if="errMsg" class="p-2.5 bg-rose-50/95 border border-rose-200/80 text-rose-700 text-[11px] rounded-2xl font-semibold flex items-center gap-2">
          <i class="fa-solid fa-circle-exclamation shrink-0"></i>
          <span>{{ errMsg }}</span>
        </div>

        <button
          type="submit"
          :disabled="loading"
          class="w-full py-3 bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 hover:from-sky-700 hover:to-indigo-700 active:scale-[0.98] text-white rounded-2xl font-bold text-xs tracking-wide transition-all shadow-lg shadow-blue-600/25 flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          <i v-if="loading" class="fa-solid fa-spinner animate-spin"></i>
          <span>{{ loading ? 'Memeriksa OTP...' : 'Verifikasi & Masuk' }}</span>
        </button>

        <div class="flex items-center justify-between text-[11px] font-bold pt-1 px-1">
          <button
            v-if="!isAuthenticatorMode"
            type="button"
            @click="sendOtpForPendingLogin"
            class="text-sky-700 hover:text-indigo-700 transition cursor-pointer"
          >
            Kirim Ulang OTP
          </button>
          <span v-else class="text-slate-400"></span>

          <button
            type="button"
            @click="cancelOtpStep"
            class="text-slate-500 hover:text-slate-800 transition cursor-pointer"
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