<script setup>
import { reactive, ref, computed, watch } from 'vue'
import { rp } from '../utils'
import { saveInspectionRecord, uploadInspectionPhoto } from '../services/inspectionsServicesSupabase'

const props = defineProps({ initialData: Object })
const emit = defineEmits(['save'])

const MAX_ITEMS = 30
let k = 0
const row = (jasa = '', qty = 1, harga = 0) => ({ k: ++k, jasa, qty, harga })

const SUNTER_BRANCH_INFO = {
  namaCabang: 'Astra Daihatsu Sunter',
  alamat: 'Jl. Yos Sudarso No 24 Sunter, Jakarta Utara, DKI Jakarta 14330',
  noRekening: 'BCA Bengkel 093-302-8990'
}

const sunterAdvisors = [
  { nama: 'Desnal', hp: '0856-5937-3427' },
  { nama: 'Doni Romdoni', hp: '0899-8266-553' },
  { nama: 'Handy Tri Suwardani', hp: '0813-8357-4234' },
  { nama: 'Marten Basuki Rahmat', hp: '0822-1025-5858' },
  { nama: 'Noval Setyawan', hp: '0821-1222-5480' },
  { nama: 'Novrizal', hp: '0815-8771-482' },
  { nama: 'Supriyadi', hp: '0813-8464-1366' },
  { nama: 'Warim', hp: '0812-9620-0054' }
]

const oviPlans = [
  'OVI - Servis Berkala Berikutnya',
  'OVI - Penggantian Sparepart / Oli / Ban',
  'OVI - Konfirmasi Estimasi & Booking Servis',
  'OVI - Pengecekan Ulang Kondisi Kendaraan'
]

const activeProfile = ref(null)

const loadActiveProfile = () => {
  try {
    const profile = JSON.parse(localStorage.getItem('active_profile'))
    activeProfile.value = profile || null
    return profile
  } catch {
    activeProfile.value = null
    return null
  }
}

loadActiveProfile()

const getActiveProfileId = () => {
  const profile = loadActiveProfile()
  return profile ? profile.id : null
}

function getTodayDateStr() {
  const now = new Date()
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function checkCitraRaya(profile) {
  if (!profile) return false
  const nama = (profile.nama || '').toLowerCase()
  const kota = (profile.kota || '').toLowerCase()
  const email = (profile.email || '').toLowerCase()
  return nama.includes('citra raya') || kota.includes('citra raya') || email.includes('citraraya')
}

function checkSerang(profile) {
  if (!profile) return false
  const email = (profile.email || '').toLowerCase()
  const nama = (profile.nama || '').toLowerCase()
  const kota = (profile.kota || '').toLowerCase()
  const username = (profile.username || '').toLowerCase()
  return (
    email.includes('irserang') ||
    email.includes('serang') ||
    nama.includes('serang') ||
    kota.includes('serang') ||
    username.includes('serang')
  )
}

function checkSunter(profile) {
  if (!profile) return false
  const email = (profile.email || '').toLowerCase()
  const nama = (profile.nama || '').toLowerCase()
  const kota = (profile.kota || '').toLowerCase()
  const username = (profile.username || '').toLowerCase()
  return (
    email.includes('sunter') ||
    nama.includes('sunter') ||
    kota.includes('sunter') ||
    username.includes('sunter')
  )
}

function getAutoAdvisorSerang(profile) {
  if (!profile) return ''
  const email = (profile.email || '').toLowerCase()
  const nama = (profile.nama || '').toLowerCase()
  const username = (profile.username || '').toLowerCase()

  if (email.includes('firman') || nama.includes('firman') || username.includes('firman')) {
    return 'Firman Faturahman'
  }
  if (email.includes('saira') || email.includes('ira') || nama.includes('saira') || nama.includes('ira') || username.includes('saira')) {
    return 'Ira Mutiara S.'
  }
  return ''
}

const isCabangCitraRaya = computed(() => checkCitraRaya(activeProfile.value))
const isCabangSerang = computed(() => checkSerang(activeProfile.value))
const isCabangSunter = computed(() => checkSunter(activeProfile.value))

const hidePhoneField = computed(() => isCabangSerang.value || isCabangSunter.value)

const isSaSerang = computed(() => {
  if (!isCabangSerang.value) return false
  return getAutoAdvisorSerang(activeProfile.value) !== ''
})

const getDefaultAdvisor = () => {
  if (!activeProfile.value) return ''
  if (checkCitraRaya(activeProfile.value)) return ''
  if (checkSunter(activeProfile.value)) return ''
  if (checkSerang(activeProfile.value)) {
    return getAutoAdvisorSerang(activeProfile.value)
  }
  return activeProfile.value.nama || ''
}

const blank = () => ({
  tanggal: getTodayDateStr(),
  nama: '',
  advisor: getDefaultAdvisor(),
  namaMekanik: '',
  telp: '',
  polisi: '',
  rencana: '',
  items: [row()]
})

const f = reactive(blank())
const message = ref({ text: '', type: '' })
const loading = ref(false)
const photoList = ref([])

const citraRayaAdvisors = [
  { nama: 'Fatha Arighi' },
  { nama: 'Achmad Firdaus' },
  { nama: 'Mekanik DMS' }
]

const serangAdvisors = [
  { nama: 'Firman Faturahman' },
  { nama: 'Ira Mutiara S.' }
]

const selectedAdvisorHp = computed(() => {
  const matchSunter = sunterAdvisors.find(
    (a) => a.nama.toLowerCase() === String(f.advisor || '').trim().toLowerCase()
  )
  return matchSunter ? matchSunter.hp : ''
})

const parseSavedPhotos = (fotoUrlField) => {
  if (!fotoUrlField) return []
  try {
    const parsed = JSON.parse(fotoUrlField)
    if (Array.isArray(parsed)) return parsed.filter(Boolean)
  } catch {}
  return typeof fotoUrlField === 'string' && fotoUrlField.trim() !== '' ? [fotoUrlField.trim()] : []
}

const parseDecimal = (val) => {
  if (val === '' || val === null || val === undefined) return 0
  const normalized = String(val).replace(',', '.')
  const num = parseFloat(normalized)
  return isNaN(num) ? 0 : num
}

const handleQtyInput = (item, event) => {
  let val = event.target.value.replace(',', '.')
  val = val.replace(/[^0-9.]/g, '')
  const parts = val.split('.')
  if (parts.length > 2) {
    val = parts[0] + '.' + parts.slice(1).join('')
  }
  item.qty = val
}

const grandTotal = computed(() => {
  return f.items.reduce((sum, it) => {
    return sum + (parseDecimal(it.qty) * parseDecimal(it.harga))
  }, 0)
})

const compressImageFile = (file) => {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = (e) => {
      const img = new Image()
      img.onload = () => {
        const canvas = document.createElement('canvas')
        const MAX_SIZE = 900
        let width = img.width
        let height = img.height

        if (width > height && width > MAX_SIZE) {
          height = Math.round((height * MAX_SIZE) / width)
          width = MAX_SIZE
        } else if (height >= width && height > MAX_SIZE) {
          width = Math.round((width * MAX_SIZE) / height)
          height = MAX_SIZE
        }

        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0, width, height)

        canvas.toBlob((blob) => {
          const compressedFile = new File([blob], file.name.replace(/\.[^/.]+$/, '.jpg'), {
            type: 'image/jpeg'
          })
          resolve({
            id: Date.now() + '-' + Math.random().toString(36).slice(2, 7),
            url: URL.createObjectURL(blob),
            file: compressedFile
          })
        }, 'image/jpeg', 0.78)
      }
      img.onerror = reject
      img.src = e.target.result
    }
    reader.onerror = reject
    reader.readAsDataURL(file)
  })
}

async function handleMultiplePhotos(event) {
  const files = Array.from(event.target.files || [])
  if (!files.length) return

  for (const file of files) {
    if (!file.type.startsWith('image/')) continue
    try {
      const photoObj = await compressImageFile(file)
      photoList.value.push(photoObj)
    } catch (err) {
      console.error('Gagal memproses foto:', err)
    }
  }
  event.target.value = ''
}

function removePhotoAt(index) {
  photoList.value.splice(index, 1)
}

function addItemRow() {
  if (f.items.length >= MAX_ITEMS) {
    message.value = { text: `Maksimal daftar jasa & sparepart adalah ${MAX_ITEMS} baris.`, type: 'error' }
    return
  }
  f.items.push(row())
}

watch(() => props.initialData, (val) => {
  if (val) {
    f.id = val.id
    f.tanggal = val.tanggal || getTodayDateStr()
    f.nama = val.nama || ''
    f.advisor = val.advisor || getDefaultAdvisor()
    f.namaMekanik = val.namaMekanik || val.nama_mekanik || ''
    f.telp = val.telp || ''
    f.polisi = val.polisi || ''
    f.rencana = val.rencana || ''
    f.items = val.items && val.items.length
      ? val.items.slice(0, MAX_ITEMS).map(i => row(i.jasa, i.qty, i.harga))
      : [row()]

    const existingUrls = parseSavedPhotos(val.foto_url)
    photoList.value = existingUrls.map((url, idx) => ({
      id: `existing-${idx}`,
      url,
      file: null
    }))
  } else {
    Object.assign(f, blank())
    photoList.value = []
  }
}, { immediate: true })

const reset = () => {
  Object.assign(f, blank())
  photoList.value = []
  message.value = { text: '', type: '' }
}

async function save() {
  message.value = { text: '', type: '' }

  if (isSaSerang.value && !f.advisor.trim()) {
    f.advisor = getAutoAdvisorSerang(activeProfile.value)
  }

  const todayStr = getTodayDateStr()
  if (!f.tanggal || f.tanggal > todayStr) {
    message.value = {
      text: 'Tanggal tidak boleh lebih dari hari ini (input tanggal maju tidak diizinkan).',
      type: 'error'
    }
    return
  }

  const telpValid = hidePhoneField.value ? true : Boolean(f.telp.trim())

  if (
    !f.tanggal ||
    !f.nama.trim() ||
    !f.advisor.trim() ||
    !f.namaMekanik.trim() ||
    !telpValid ||
    !f.polisi.trim() ||
    !f.rencana.trim()
  ) {
    message.value = {
      text: 'Semua kolom bertanda bintang (*) wajib diisi.',
      type: 'error'
    }
    return
  }

  if (!photoList.value.length) {
    message.value = {
      text: 'Foto kerusakan part wajib dilampirkan minimal 1 foto sebelum menyimpan.',
      type: 'error'
    }
    return
  }

  if (f.items.length > MAX_ITEMS) {
    message.value = { text: `Maksimal baris adalah ${MAX_ITEMS}.`, type: 'error' }
    return
  }

  const hasEmptyItem = f.items.some(
    (i) => !i.jasa.trim() || parseDecimal(i.qty) <= 0 || parseDecimal(i.harga) <= 0
  )

  if (!f.items.length || hasEmptyItem) {
    message.value = {
      text: 'Baris Jasa/Sparepart belum lengkap (Nama, Qty, Harga > 0).',
      type: 'error'
    }
    return
  }

  const profileId = getActiveProfileId()
  if (!profileId) {
    message.value = { text: 'Sesi cabang tidak ditemukan. Silakan login ulang.', type: 'error' }
    return
  }

  loading.value = true

  const finalPhotoUrls = []
  for (const itemPhoto of photoList.value) {
    if (itemPhoto.file) {
      const uploadRes = await uploadInspectionPhoto(itemPhoto.file, profileId)
      if (uploadRes.error) {
        loading.value = false
        message.value = { text: 'Gagal upload foto: ' + uploadRes.error, type: 'error' }
        return
      }
      finalPhotoUrls.push(uploadRes.url)
    } else if (itemPhoto.url) {
      finalPhotoUrls.push(itemPhoto.url)
    }
  }

  const normalizedItems = f.items.slice(0, MAX_ITEMS).map(i => ({
    ...i,
    qty: parseDecimal(i.qty),
    harga: parseDecimal(i.harga)
  }))

  const recordPayload = {
    ...f,
    nama_mekanik: f.namaMekanik.trim(),
    advisor_hp: selectedAdvisorHp.value || null,
    branch_info: isCabangSunter.value ? SUNTER_BRANCH_INFO : null,
    total: grandTotal.value,
    photos: finalPhotoUrls,
    foto_url: finalPhotoUrls.length ? JSON.stringify(finalPhotoUrls) : null,
    items: normalizedItems
  }

  const result = await saveInspectionRecord(recordPayload, profileId, !!props.initialData)

  loading.value = false

  if (!result.success) {
    message.value = { text: result.error, type: 'error' }
  } else {
    message.value = { text: result.message, type: 'success' }
    setTimeout(() => {
      emit('save', recordPayload)
    }, 800)
  }
}
</script>

<template>
  <div class="h-full w-full flex flex-col bg-slate-50/50 font-sans overflow-hidden">
    
    <div class="px-3.5 py-2.5 bg-white border-b border-slate-200/80 flex items-center justify-between shrink-0">
      <div>
        <h1 class="text-xs font-extrabold text-slate-900 tracking-tight">
          {{ initialData ? 'Edit Inspection Report' : 'Form Input Inspection' }}
        </h1>
        <p class="text-[10px] text-slate-500">
          {{ isCabangSunter ? `${SUNTER_BRANCH_INFO.namaCabang} • ${SUNTER_BRANCH_INFO.noRekening}` : 'Lengkapi data kendaraan & rincian jasa' }}
        </p>
      </div>
      <div class="flex items-center gap-1.5">
        <button type="button" @click="reset" :disabled="loading" class="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-[11px] transition cursor-pointer">
          Reset
        </button>
        <button type="button" @click="save" :disabled="loading" class="px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-[11px] transition shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50">
          <i v-if="loading" class="fa-solid fa-spinner animate-spin text-[10px]"></i>
          <i v-else class="fa-solid fa-floppy-disk text-[10px]"></i>
          <span>{{ loading ? 'Simpan...' : 'Simpan Data' }}</span>
        </button>
      </div>
    </div>

    <div class="flex-1 overflow-y-auto overscroll-contain p-3 md:p-5 space-y-3">
      
      <div v-if="message.text" :class="message.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-700' : 'bg-emerald-50 border-emerald-200 text-emerald-800'" class="p-2.5 border rounded-xl text-[11px] font-bold flex items-center gap-2 shadow-2xs">
        <i :class="message.type === 'error' ? 'fa-solid fa-circle-exclamation text-rose-600' : 'fa-solid fa-circle-check text-emerald-600'"></i>
        <span>{{ message.text }}</span>
      </div>

      <div class="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs space-y-2.5">
        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          
          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Tanggal <span class="text-rose-600">*</span></label>
            <input
              type="date"
              v-model="f.tanggal"
              :max="getTodayDateStr()"
              required
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600 transition"
            />
          </div>

          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Nama Customer <span class="text-rose-600">*</span></label>
            <input v-model="f.nama" required placeholder="Nama customer" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition" />
          </div>

          <template v-if="!isSaSerang">
            <div v-if="isCabangCitraRaya" class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <select v-model="f.advisor" required class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600 transition">
                <option value="" disabled>-- Pilih SA --</option>
                <option v-for="(adv, idx) in citraRayaAdvisors" :key="idx" :value="adv.nama">{{ adv.nama }}</option>
              </select>
            </div>

            <div v-else-if="isCabangSerang" class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <select v-model="f.advisor" required class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600 transition">
                <option value="" disabled>-- Pilih SA --</option>
                <option v-for="(adv, idx) in serangAdvisors" :key="idx" :value="adv.nama">{{ adv.nama }}</option>
              </select>
            </div>

            <div v-else-if="isCabangSunter" class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <select v-model="f.advisor" required class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 focus:bg-white focus:outline-none focus:border-blue-600 transition">
                <option value="" disabled>-- Pilih SA Sunter --</option>
                <option v-for="(adv, idx) in sunterAdvisors" :key="idx" :value="adv.nama">{{ adv.nama }} ({{ adv.hp }})</option>
              </select>
            </div>

            <div v-else class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <input v-model="f.advisor" required placeholder="Nama SA" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition" />
            </div>
          </template>

          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Mekanik <span class="text-rose-600">*</span></label>
            <input v-model="f.namaMekanik" required placeholder="Nama mekanik" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition" />
          </div>

          <div v-if="!hidePhoneField" class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">No. Telepon <span class="text-rose-600">*</span></label>
            <input type="tel" v-model="f.telp" required placeholder="08xxx" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition" />
          </div>

          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">No. Polisi <span class="text-rose-600">*</span></label>
            <input v-model="f.polisi" required placeholder="B 1234 XYZ" class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition" />
          </div>

          <div class="space-y-1 sm:col-span-2 lg:col-span-3">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
              Rencana Kegiatan (OVI) <span class="text-rose-600">*</span>
            </label>
            <input
              v-model="f.rencana"
              list="ovi-kegiatan-list"
              required
              placeholder="Ketik rencana kegiatan / penggantian (Mis. Servis Berkala / 20 Nov 2026 / 5.000 km)"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition"
            />
            <datalist id="ovi-kegiatan-list">
              <option v-for="(plan, idx) in oviPlans" :key="idx" :value="plan"></option>
            </datalist>
          </div>

        </div>

        <div class="pt-2 border-t border-slate-100 space-y-2">
          <div class="flex items-center justify-between">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
              Lampiran Foto Kerusakan Part <span class="text-rose-600">*</span>
            </label>
            <span v-if="photoList.length" class="text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-lg border border-blue-200">
              {{ photoList.length }} Foto
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <label class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-[11px] cursor-pointer transition shadow-2xs">
              <i class="fa-solid fa-camera"></i>
              <span>Kamera</span>
              <input type="file" accept="image/*" capture="environment" @change="handleMultiplePhotos" class="hidden" />
            </label>

            <label class="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl font-bold text-[11px] cursor-pointer transition">
              <i class="fa-solid fa-images text-blue-600"></i>
              <span>Galeri</span>
              <input type="file" accept="image/*" multiple @change="handleMultiplePhotos" class="hidden" />
            </label>
          </div>

          <div v-if="photoList.length" class="grid grid-cols-3 sm:grid-cols-6 gap-2 pt-1">
            <div v-for="(photo, idx) in photoList" :key="photo.id" class="relative bg-slate-50 p-1 rounded-xl border border-slate-200">
              <img :src="photo.url" :alt="`Foto ${idx + 1}`" class="w-full h-16 object-cover rounded-lg" />
              <button type="button" @click="removePhotoAt(idx)" class="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-rose-600 text-white text-[10px] flex items-center justify-center shadow cursor-pointer">
                <i class="fa-solid fa-xmark"></i>
              </button>
            </div>
          </div>
        </div>

      </div>

      <div class="bg-white rounded-2xl border border-slate-200/90 p-3.5 shadow-2xs space-y-2.5">
        <div class="flex items-center justify-between">
          <h3 class="font-bold text-xs text-slate-900 uppercase tracking-wide">
            Daftar Jasa & Sparepart <span class="text-rose-600">*</span>
          </h3>
          <span class="text-[10px] font-bold text-slate-500">{{ f.items.length }} / {{ MAX_ITEMS }} baris</span>
        </div>

        <div class="space-y-2">
          <div v-for="(it, i) in f.items" :key="it.k" class="flex items-center gap-2 bg-slate-50/70 p-2 rounded-xl border border-slate-200/80">
            <span class="w-5 h-5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center justify-center shrink-0">{{ i + 1 }}</span>
            
            <input v-model="it.jasa" required placeholder="Nama Jasa / Sparepart *" class="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-600" />
            
            <input 
              type="text" 
              inputmode="decimal" 
              :value="it.qty" 
              @input="handleQtyInput(it, $event)" 
              required 
              placeholder="Qty" 
              class="w-14 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-800 text-center focus:outline-none focus:border-blue-600" 
            />

            <input 
              type="number" 
              min="1" 
              step="any" 
              v-model.number="it.harga" 
              required 
              placeholder="Harga" 
              class="w-24 bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs text-slate-800 text-right focus:outline-none focus:border-blue-600" 
            />

            <span class="font-bold text-xs text-slate-900 w-20 text-right hidden sm:inline-block">{{ rp(parseDecimal(it.qty) * parseDecimal(it.harga)) }}</span>

            <button type="button" :disabled="f.items.length === 1" @click="f.items.splice(i, 1)" class="w-7 h-7 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 disabled:opacity-30 flex items-center justify-center transition shrink-0 cursor-pointer">
              <i class="fa-solid fa-xmark text-[10px]"></i>
            </button>
          </div>
        </div>

        <button 
          type="button" 
          @click="addItemRow" 
          :disabled="f.items.length >= MAX_ITEMS"
          class="w-full py-2 bg-sky-50 hover:bg-sky-100 text-sky-800 border border-sky-200 rounded-xl font-bold text-xs transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
        >
          <i class="fa-solid fa-plus text-[10px]"></i>
          <span>Tambah Baris</span>
        </button>
      </div>

      <div class="bg-blue-600 text-white rounded-2xl p-3.5 flex items-center justify-between shadow-sm">
        <div>
          <p class="text-[10px] font-bold text-sky-200 uppercase tracking-wider">Total Keseluruhan</p>
          <p class="text-sm font-medium text-sky-100">Bawa form ini & booking H-2 diskon jasa.</p>
        </div>
        <p class="text-base sm:text-lg font-extrabold text-white">{{ rp(grandTotal) }}</p>
      </div>

      <div class="pt-1 text-center">
        <p class="text-[9px] font-medium text-slate-600">
          @2026 Fathin Fikry dev. All rights reserved
        </p>
      </div>

    </div>
  </div>
</template>
```[cite: 2, 3]

---

### 2. `src/components/OviRemappingPanel.vue` (Lengkap — Siap Copy-Paste)

Komponen ini menempatkan **RENCANA KEGIATAN** tepat di atas **JASA (URUTAN IR)**, mengambil rencana dari data IR saat nomor polisi dicocokkan, serta menghitung tanggal target *follow-up* berdasarkan **TGL INPUT** dan **SKALA PRIORITAS** (`P1`, `P2`, `P3`)[cite: 2, 3].

```vue
<script setup>
import { reactive, ref, computed, watch } from 'vue'
import { rp } from '../utils'

const props = defineProps({
  inspections: { type: Array, default: () => [] },
  records: { type: Array, default: () => [] }
})

const emit = defineEmits(['save'])

const activeTab = ref('remapping')

function getTodayStr() {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function normalizePlate(val) {
  return String(val || '').replace(/\s+/g, '').toUpperCase().trim()
}

function parseAmount(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0
  if (!val) return 0
  const cleaned = String(val).replace(/[^\d-]/g, '')
  return Number(cleaned || 0)
}

function computeTargetFollowUpDate(tglInput, skalaPrioritas) {
  const base = tglInput ? new Date(`${tglInput}T00:00:00`) : new Date()
  if (Number.isNaN(base.getTime())) return ''

  let monthsToAdd = 2
  if (skalaPrioritas === 'P3') monthsToAdd = 7
  else if (skalaPrioritas === 'P2') monthsToAdd = 4
  else monthsToAdd = 2

  const target = new Date(base.getFullYear(), base.getMonth() + monthsToAdd, base.getDate())
  const y = target.getFullYear()
  const m = String(target.getMonth() + 1).padStart(2, '0')
  const d = String(target.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

const form = reactive({
  noPolisi: '',
  tglInput: getTodayStr(),
  customer: '',
  rencanaKegiatan: '',
  jasa: '',
  nominal: 0,
  skalaPrioritas: 'P1'
})

const matchedIr = computed(() => {
  const plate = normalizePlate(form.noPolisi)
  if (!plate) return null
  return (
    props.inspections.find((item) => normalizePlate(item?.polisi ?? item?.no_polisi) === plate) ||
    null
  )
})

const irItems = computed(() => {
  const ir = matchedIr.value
  if (!ir) return []
  return Array.isArray(ir.items) ? ir.items : []
})

watch(
  matchedIr,
  (ir) => {
    if (!ir) return
    form.customer = ir.nama || ir.customer || ''
    form.rencanaKegiatan = ir.rencana || ir.rencana_kegiatan || ''
    if (Array.isArray(ir.items) && ir.items.length > 0) {
      const first = ir.items[0]
      form.jasa = first.jasa || first.nama || ''
      form.nominal = parseAmount(first.harga) * (Number(first.qty) || 1)
    }
  },
  { immediate: true }
)

function selectIrService(item) {
  if (!item) return
  form.jasa = item.jasa || item.nama || ''
  form.nominal = parseAmount(item.harga) * (Number(item.qty) || 1)
  if (matchedIr.value?.rencana && !form.rencanaKegiatan) {
    form.rencanaKegiatan = matchedIr.value.rencana
  }
}

const targetFollowUpDate = computed(() =>
  computeTargetFollowUpDate(form.tglInput, form.skalaPrioritas)
)

const summaryCounts = computed(() => {
  const list = Array.isArray(props.records) ? props.records : []
  const p1 = list.filter((r) => r.skalaPrioritas === 'P1' || r.skala_prioritas === 'P1').length
  const p2 = list.filter((r) => r.skalaPrioritas === 'P2' || r.skala_prioritas === 'P2').length
  const p3 = list.filter((r) => r.skalaPrioritas === 'P3' || r.skala_prioritas === 'P3').length
  return { total: list.length, p1, p2, p3 }
})

function handleSubmit() {
  if (!form.noPolisi.trim() || !form.customer.trim() || !form.rencanaKegiatan.trim() || !form.jasa.trim()) {
    return
  }

  const payload = {
    no_polisi: normalizePlate(form.noPolisi),
    tgl_input: form.tglInput,
    customer: form.customer.trim(),
    rencana_kegiatan: form.rencanaKegiatan.trim(),
    jasa: form.jasa.trim(),
    nominal: parseAmount(form.nominal),
    skala_prioritas: form.skalaPrioritas,
    target_follow_up: targetFollowUpDate.value,
    ir_id: matchedIr.value?.id || null
  }

  emit('save', payload)
}
</script>

<template>
  <div class="p-4 md:p-6 space-y-5 bg-slate-50/60 min-h-full">
    <div class="flex items-center justify-between gap-3">
      <h1 class="text-base font-extrabold text-slate-900 tracking-tight">OVI Remapping Prioritas</h1>
      <div class="inline-flex bg-slate-100 p-1 rounded-xl border border-slate-200 text-xs font-bold">
        <button
          type="button"
          @click="activeTab = 'remapping'"
          :class="activeTab === 'remapping' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600'"
          class="px-3 py-1 rounded-lg transition cursor-pointer"
        >
          Remapping
        </button>
        <button
          type="button"
          @click="activeTab = 'rekap'"
          :class="activeTab === 'rekap' ? 'bg-blue-600 text-white shadow-2xs' : 'text-slate-600'"
          class="px-3 py-1 rounded-lg transition cursor-pointer"
        >
          Rekap ({{ summaryCounts.total }})
        </button>
      </div>
    </div>

    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
      <div class="bg-white rounded-2xl border border-slate-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-slate-500 uppercase tracking-wider">TOTAL</p>
        <p class="text-base font-extrabold text-slate-900 mt-0.5">{{ summaryCounts.total }}</p>
      </div>
      <div class="bg-white rounded-2xl border border-rose-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-rose-500 uppercase tracking-wider">P1 (1–2B)</p>
        <p class="text-base font-extrabold text-rose-600 mt-0.5">{{ summaryCounts.p1 }}</p>
      </div>
      <div class="bg-white rounded-2xl border border-amber-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-amber-600 uppercase tracking-wider">P2 (3–5B)</p>
        <p class="text-base font-extrabold text-amber-600 mt-0.5">{{ summaryCounts.p2 }}</p>
      </div>
      <div class="bg-white rounded-2xl border border-sky-200 p-3.5 text-center shadow-2xs">
        <p class="text-[10px] font-bold text-sky-600 uppercase tracking-wider">P3 (6–8B)</p>
        <p class="text-base font-extrabold text-sky-600 mt-0.5">{{ summaryCounts.p3 }}</p>
      </div>
    </div>

    <form v-if="activeTab === 'remapping'" @submit.prevent="handleSubmit" class="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-4">
      <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">NO. POLISI (CARI IR) <span class="text-rose-600">*</span></label>
          <input
            v-model="form.noPolisi"
            required
            placeholder="KETIK A1224XG"
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 uppercase placeholder-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">TGL INPUT <span class="text-rose-600">*</span></label>
          <input
            type="date"
            v-model="form.tglInput"
            :max="getTodayStr()"
            required
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
          />
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">CUSTOMER <span class="text-rose-600">*</span></label>
          <input
            v-model="form.customer"
            required
            placeholder="Otomatis dari IR"
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-600"
          />
        </div>
      </div>

      <!-- RENCANA KEGIATAN TEPAT DI ATAS JASA (URUTAN IR) -->
      <div class="space-y-1">
        <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
          RENCANA KEGIATAN <span class="text-rose-600">*</span>
        </label>
        <input
          v-model="form.rencanaKegiatan"
          required
          placeholder="Otomatis dari Rencana Kegiatan IR / isi rencana kegiatan follow-up"
          class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-blue-600"
        />
      </div>

      <div class="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        <div class="md:col-span-2 space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
            JASA (URUTAN IR) <span class="text-rose-600">*</span>
          </label>
          <input
            v-model="form.jasa"
            required
            placeholder="Otomatis sesuai urutan Jasa pada IR"
            class="w-full bg-white border-2 border-slate-900 rounded-xl px-3.5 py-2 text-xs text-slate-800 placeholder-slate-400 focus:outline-none"
          />
          <div v-if="irItems.length > 1" class="flex flex-wrap gap-1.5 pt-1">
            <button
              v-for="(it, idx) in irItems"
              :key="idx"
              type="button"
              @click="selectIrService(it)"
              class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-blue-50 text-[11px] font-semibold text-slate-700 hover:text-blue-700 border border-slate-200 transition cursor-pointer"
            >
              {{ idx + 1 }}. {{ it.jasa || it.nama }}
            </button>
          </div>
        </div>

        <div class="space-y-1">
          <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">NOMINAL <span class="text-rose-600">*</span></label>
          <input
            type="number"
            min="0"
            v-model.number="form.nominal"
            required
            placeholder="Rp 0"
            class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
          />
          <p class="text-[10px] font-bold text-blue-600">{{ rp(form.nominal) }}</p>
        </div>
      </div>

      <div class="space-y-1">
        <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">SKALA PRIORITAS</label>
        <select
          v-model="form.skalaPrioritas"
          class="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-800 focus:outline-none focus:border-blue-600"
        >
          <option value="P1">Prioritas 1 (1–2 Bulan)</option>
          <option value="P2">Prioritas 2 (3–5 Bulan)</option>
          <option value="P3">Prioritas 3 (6–8 Bulan)</option>
        </select>
      </div>

      <div class="flex items-center justify-between pt-2">
        <p class="text-xs font-semibold text-slate-700">
          Target: <span class="font-bold text-slate-900">{{ targetFollowUpDate || '-' }}</span>
          <span class="text-[11px] text-slate-500 ml-1">({{ form.rencanaKegiatan || 'Menunggu rencana kegiatan' }})</span>
        </p>
        <button
          type="submit"
          class="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs transition shadow-xs cursor-pointer"
        >
          Simpan
        </button>
      </div>
    </form>

    <div v-else class="bg-white rounded-3xl border border-slate-200 p-5 shadow-2xs space-y-3">
      <h2 class="text-xs font-extrabold text-slate-800 uppercase tracking-wide">Daftar Follow-Up OVI</h2>
      <div v-if="!records.length" class="text-xs text-slate-400 py-8 text-center">Belum ada data remapping tersimpan.</div>
      <div v-else class="divide-y divide-slate-100 text-xs">
        <div v-for="(rec, idx) in records" :key="idx" class="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p class="font-bold text-slate-900">{{ rec.no_polisi }} — {{ rec.customer }}</p>
            <p class="text-slate-600">Rencana: <span class="font-semibold">{{ rec.rencana_kegiatan }}</span> • Jasa: {{ rec.jasa }}</p>
          </div>
          <div class="text-left sm:text-right">
            <span class="font-bold text-blue-600 block">{{ rp(rec.nominal) }}</span>
            <span class="text-[11px] text-slate-500">{{ rec.skala_prioritas }} • Target: {{ rec.target_follow_up }}</span>
          </div>
        </div>
      </div>
    </div>

    <footer class="pt-2 text-center text-[11px] text-slate-400">
      @2026 Fathin Fikry dev. All rights reserved.
    </footer>
  </div>
</template>
```[cite: 3]

<Steps>
  <Step title="Salin kode ke src/views/FormView.vue dan komponen OVI Remapping">
    Tempelkan bagian `FormView.vue` ke file `src/views/FormView.vue` dan gunakan skrip OVI Remapping pada komponen/tab **OVI Remapping Prioritas** Anda[cite: 2, 3].
    *Verification:* Tidak ada *error* kompilasi Vue dan input **Rencana Kegiatan (OVI)** di `FormView.vue` tampil sebagai satu input saja tanpa kolom tambahan di sebelahnya[cite: 2].
  </Step>
  <Step title="Pastikan data IR (rencana & items) diteruskan ke komponen OVI Remapping">
    Hubungkan *props* `:inspections` dan `:records` serta *event* `@save` pada komponen **OVI Remapping Prioritas** ke data inspeksi yang sudah dimuat[cite: 3].
    *Verification:* Saat nomor polisi dicari di **OVI Remapping Prioritas**, kolom **RENCANA KEGIATAN** terisi dari `rencana` IR tepat di atas **JASA (URUTAN IR)** dan tanggal target *follow-up* berubah sesuai **SKALA PRIORITAS**[cite: 2, 3].
  </Step>
  <Step title="Build, commit, dan push ke origin/main">
    Jalankan di PowerShell:

```powershell
cd C:\Users\User\OneDrive\Documents\abah\digital-inspection-report-dki-raya
Get-Process node,esbuild -ErrorAction SilentlyContinue | Stop-Process -Force
$env:NODE_OPTIONS="--max-old-space-size=2048"
npx vite build --sourcemap false
git add .
git commit -m "feat: unify OVI rencana kegiatan input and follow-up target scheduling"
git push origin main