<script setup>
import { reactive, ref, computed, watch } from 'vue'
import { rp } from '../utils'
import { saveInspectionRecord, uploadInspectionPhoto } from '../services/inspectionsServicesSupabase'

const props = defineProps({ initialData: Object })
const emit = defineEmits(['save'])

const MAX_ITEMS = 30
const MAX_RENCANA = 5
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

const sunterMechanics = [
  'YUDA SAPUTRA',
  'RAIHAN FEBRIANSYAH',
  'MUHAMAD NASHRULLAH',
  'DZAKA AL ASYRAF',
  'RIYAN SETIADI',
  'ADITYA SETIAWAN',
  'ABDI SURYA SAPUTRA YUNANTO',
  'ANDRE RAMADHAN',
  'ASEP SAPUTRA',
  'IMAD ANSORULLAH',
  'AHMAD IBRAHIM',
  'CHAERUL RUSTAMAMY',
  'FAHREZI REFKI ARYA',
  'DIDI AGUNG LAKSONO',
  'MOHAMAD ARIEL SEPTIANSYAH',
  'MUHAMMAD REZA ARDIANSAH',
  'RIZAL IBNU FATHIN',
  'MAULA IBRAHIMOVIC',
  'JAYNUDIN SIFA DILLAH',
  'EKKI JULIANSYAH',
  'FRANSISCO ASISI WAYAN ANGGIT S',
  'AJI NUGROHO SENO (DMS)'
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

function toUpperText(val) {
  return typeof val === 'string' ? val.toUpperCase() : ''
}

function getProfileText(profile) {
  if (!profile) return ''
  return [
    profile.role,
    profile.jabatan,
    profile.level,
    profile.tipe,
    profile.type,
    profile.nama,
    profile.email,
    profile.username,
    profile.kota,
    profile.cabang,
    profile.branch,
    profile.pt,
    profile.company
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
}

function checkRoleSa(profile) {
  if (!profile) return false
  const roleOnly = [profile.role, profile.jabatan, profile.level, profile.tipe, profile.type]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .trim()

  if (
    /\bsa\b/.test(roleOnly) ||
    roleOnly.includes('service advisor') ||
    roleOnly.includes('advisor')
  ) {
    return true
  }

  const fullText = getProfileText(profile)
  return (
    /\bsa\b/.test(fullText) ||
    fullText.includes('service advisor') ||
    fullText.includes('firman') ||
    fullText.includes('saira') ||
    fullText.includes('ira mutiara')
  )
}

function checkRoleMekanik(profile) {
  if (!profile) return false
  const roleOnly = [profile.role, profile.jabatan, profile.level, profile.tipe, profile.type]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .trim()

  if (roleOnly.includes('mekanik')) {
    return true
  }

  const fullText = getProfileText(profile)
  return fullText.includes('mekanik') && !checkRoleSa(profile)
}

function checkSunter(profile) {
  if (!profile) return false
  const text = getProfileText(profile)
  return text.includes('sunter') || text.includes('irsunter')
}

function checkSerang(profile) {
  if (!profile) return false
  const text = getProfileText(profile)
  return text.includes('irserang') || text.includes('serang')
}

function checkCitraRaya(profile) {
  if (!profile) return false
  if (checkSunter(profile)) return false
  const text = getProfileText(profile)
  return text.includes('citra raya') || text.includes('citraraya')
}

function getAutoAdvisorSerang(profile) {
  if (!profile) return ''
  const text = getProfileText(profile)

  if (text.includes('firman')) {
    return toUpperText('Firman Faturahman')
  }
  if (text.includes('saira') || text.includes('ira mutiara') || /\bira\b/.test(text)) {
    return toUpperText('Ira Mutiara S.')
  }
  return ''
}

const isCabangSunter = computed(() => checkSunter(activeProfile.value))
const isCabangSerang = computed(() => !isCabangSunter.value && checkSerang(activeProfile.value))
const isCabangCitraRaya = computed(() => !isCabangSunter.value && checkCitraRaya(activeProfile.value))
const isRoleSa = computed(() => checkRoleSa(activeProfile.value))
const isRoleMekanik = computed(() => checkRoleMekanik(activeProfile.value))

const showPhoneField = computed(() => {
  if (isRoleSa.value) return true
  if (isRoleMekanik.value) return false
  return !(isCabangSunter.value || isCabangSerang.value)
})

const isSaSerang = computed(() => {
  if (!isCabangSerang.value) return false
  return getAutoAdvisorSerang(activeProfile.value) !== ''
})

const getDefaultAdvisor = () => {
  if (!activeProfile.value) return ''
  if (checkSunter(activeProfile.value)) return ''
  if (checkSerang(activeProfile.value)) {
    const autoSerang = getAutoAdvisorSerang(activeProfile.value)
    if (autoSerang) return toUpperText(autoSerang)
  }
  if (checkRoleSa(activeProfile.value)) {
    return toUpperText(activeProfile.value.nama || '')
  }
  if (checkCitraRaya(activeProfile.value)) return ''
  return toUpperText(activeProfile.value.nama || '')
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
const rencanaList = ref([''])
const message = ref({ text: '', type: '' })
const loading = ref(false)
const photoList = ref([])

const citraRayaAdvisors = [
  { nama: 'FATHA ARIGHI' },
  { nama: 'ACHMAD FIRDAUS' },
  { nama: 'MEKANIK DMS' }
]

const serangAdvisors = [
  { nama: 'FIRMAN FATURAHMAN' },
  { nama: 'IRA MUTIARA S.' }
]

const selectedAdvisorObj = computed(() => {
  const current = toUpperText(String(f.advisor || '').trim())
  if (!current) return null
  return sunterAdvisors.find((a) => toUpperText(a.nama) === current) || null
})

const selectedAdvisorHp = computed(() => {
  return selectedAdvisorObj.value ? selectedAdvisorObj.value.hp : ''
})

function splitRencanaToArray(rawRencana) {
  if (!rawRencana) return ['']
  const parts = String(rawRencana)
    .split(/\s*\|\s*|\s*;\s*/)
    .map((s) => toUpperText(s.trim()))
    .filter(Boolean)
    .slice(0, MAX_RENCANA)
  return parts.length ? parts : ['']
}

function syncRencanaField() {
  rencanaList.value = rencanaList.value.slice(0, MAX_RENCANA).map((r) => toUpperText(r))
  const cleaned = rencanaList.value
    .map((r) => toUpperText(String(r || '').trim()))
    .filter(Boolean)
  f.rencana = cleaned.join(' | ')
}

function applyUppercaseToForm() {
  f.nama = toUpperText(f.nama)
  f.advisor = toUpperText(f.advisor)
  f.namaMekanik = toUpperText(f.namaMekanik)
  f.telp = toUpperText(f.telp)
  f.polisi = toUpperText(f.polisi)
  f.items.forEach((it) => {
    it.jasa = toUpperText(it.jasa)
  })
  syncRencanaField()
}

function addRencanaRow() {
  if (rencanaList.value.length >= MAX_RENCANA) {
    message.value = { text: `Maksimal rencana kegiatan adalah ${MAX_RENCANA}.`, type: 'error' }
    return
  }
  rencanaList.value.push('')
}

function removeRencanaRow(index) {
  if (rencanaList.value.length <= 1) return
  rencanaList.value.splice(index, 1)
  syncRencanaField()
}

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
  loadActiveProfile()
  if (val) {
    f.id = val.id
    f.tanggal = val.tanggal || getTodayDateStr()
    f.nama = toUpperText(val.nama || '')
    f.advisor = toUpperText(val.advisor || getDefaultAdvisor())
    f.namaMekanik = toUpperText(val.namaMekanik || val.nama_mekanik || '')
    f.telp = toUpperText(val.telp || '')
    f.polisi = toUpperText(val.polisi || '')
    f.rencana = toUpperText(val.rencana || '')
    rencanaList.value = splitRencanaToArray(val.rencana)
    f.items = val.items && val.items.length
      ? val.items.slice(0, MAX_ITEMS).map(i => row(toUpperText(i.jasa), i.qty, i.harga))
      : [row()]

    const existingUrls = parseSavedPhotos(val.foto_url)
    photoList.value = existingUrls.map((url, idx) => ({
      id: `existing-${idx}`,
      url,
      file: null
    }))
  } else {
    Object.assign(f, blank())
    rencanaList.value = ['']
    photoList.value = []
  }
}, { immediate: true })

const reset = () => {
  loadActiveProfile()
  Object.assign(f, blank())
  rencanaList.value = ['']
  photoList.value = []
  message.value = { text: '', type: '' }
}

async function save() {
  message.value = { text: '', type: '' }
  loadActiveProfile()
  applyUppercaseToForm()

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

  const telpValid = showPhoneField.value ? Boolean(f.telp.trim()) : true
  const hasEmptyRencana = rencanaList.value.some((r) => !String(r || '').trim())

  if (
    !f.tanggal ||
    !f.nama.trim() ||
    !f.advisor.trim() ||
    !f.namaMekanik.trim() ||
    !telpValid ||
    !f.polisi.trim() ||
    !f.rencana.trim() ||
    hasEmptyRencana
  ) {
    message.value = {
      text: showPhoneField.value
        ? 'Semua kolom bertanda bintang (*) termasuk No. HP wajib diisi.'
        : 'Semua kolom bertanda bintang (*) wajib diisi.',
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
    jasa: toUpperText(i.jasa.trim()),
    qty: parseDecimal(i.qty),
    harga: parseDecimal(i.harga)
  }))

  const cleanedRencanaList = rencanaList.value
    .slice(0, MAX_RENCANA)
    .map((r) => toUpperText(String(r || '').trim()))
    .filter(Boolean)

  const recordPayload = {
    ...f,
    nama: toUpperText(f.nama.trim()),
    advisor: toUpperText(f.advisor.trim()),
    namaMekanik: toUpperText(f.namaMekanik.trim()),
    nama_mekanik: toUpperText(f.namaMekanik.trim()),
    telp: toUpperText(f.telp.trim()),
    polisi: toUpperText(f.polisi.trim()),
    rencana: cleanedRencanaList.join(' | '),
    rencana_list: cleanedRencanaList,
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
            <input
              v-model="f.nama"
              @input="f.nama = toUpperText(f.nama)"
              required
              placeholder="NAMA CUSTOMER"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition"
            />
          </div>

          <template v-if="!isSaSerang">
            <div v-if="isCabangSunter" class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <select v-model="f.advisor" required class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase focus:bg-white focus:outline-none focus:border-blue-600 transition">
                <option value="" disabled>-- PILIH SA SUNTER --</option>
                <option
                  v-if="f.advisor && !sunterAdvisors.some(a => toUpperText(a.nama) === toUpperText(f.advisor))"
                  :value="toUpperText(f.advisor)"
                >
                  {{ toUpperText(f.advisor) }}
                </option>
                <option v-for="(adv, idx) in sunterAdvisors" :key="idx" :value="toUpperText(adv.nama)">
                  {{ idx + 1 }}. {{ toUpperText(adv.nama) }} ({{ adv.hp }})
                </option>
              </select>
              <p v-if="selectedAdvisorHp" class="text-[10px] font-semibold text-blue-700">
                No. HP SA: {{ selectedAdvisorHp }}
              </p>
            </div>

            <div v-else-if="isCabangSerang" class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <select v-model="f.advisor" required class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase focus:bg-white focus:outline-none focus:border-blue-600 transition">
                <option value="" disabled>-- PILIH SA --</option>
                <option v-for="(adv, idx) in serangAdvisors" :key="idx" :value="adv.nama">{{ adv.nama }}</option>
              </select>
            </div>

            <div v-else-if="isCabangCitraRaya" class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <select v-model="f.advisor" required class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase focus:bg-white focus:outline-none focus:border-blue-600 transition">
                <option value="" disabled>-- PILIH SA --</option>
                <option v-for="(adv, idx) in citraRayaAdvisors" :key="idx" :value="adv.nama">{{ adv.nama }}</option>
              </select>
            </div>

            <div v-else class="space-y-1">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Service Advisor <span class="text-rose-600">*</span></label>
              <input
                v-model="f.advisor"
                @input="f.advisor = toUpperText(f.advisor)"
                required
                placeholder="NAMA SA"
                class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition"
              />
            </div>
          </template>

          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">Mekanik <span class="text-rose-600">*</span></label>
            <select
              v-if="isCabangSunter"
              v-model="f.namaMekanik"
              required
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase focus:bg-white focus:outline-none focus:border-blue-600 transition"
            >
              <option value="" disabled>-- PILIH MEKANIK SUNTER --</option>
              <option
                v-if="f.namaMekanik && !sunterMechanics.includes(f.namaMekanik)"
                :value="toUpperText(f.namaMekanik)"
              >
                {{ toUpperText(f.namaMekanik) }}
              </option>
              <option v-for="(mk, idx) in sunterMechanics" :key="idx" :value="toUpperText(mk)">
                {{ idx + 1 }}. {{ toUpperText(mk) }}
              </option>
            </select>
            <input
              v-else
              v-model="f.namaMekanik"
              @input="f.namaMekanik = toUpperText(f.namaMekanik)"
              required
              placeholder="NAMA MEKANIK"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition"
            />
          </div>

          <div v-if="showPhoneField" class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">No. HP <span class="text-rose-600">*</span></label>
            <input
              type="tel"
              v-model="f.telp"
              @input="f.telp = toUpperText(f.telp)"
              required
              placeholder="08XXX"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition"
            />
          </div>

          <div class="space-y-1">
            <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">No. Polisi <span class="text-rose-600">*</span></label>
            <input
              v-model="f.polisi"
              @input="f.polisi = toUpperText(f.polisi)"
              required
              placeholder="B 1234 XYZ"
              class="w-full bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition"
            />
          </div>

          <div class="space-y-1.5 sm:col-span-2 lg:col-span-3">
            <div class="flex items-center justify-between">
              <label class="text-[10px] font-bold text-slate-700 uppercase tracking-wide">
                Rencana Kegiatan (OVI) <span class="text-rose-600">*</span>
              </label>
              <span class="text-[10px] font-bold text-slate-500">{{ rencanaList.length }} / {{ MAX_RENCANA }} rencana</span>
            </div>

            <div class="space-y-2">
              <div v-for="(rk, rIdx) in rencanaList" :key="rIdx" class="flex items-center gap-2">
                <span class="w-5 h-5 rounded-full bg-slate-200 text-slate-700 text-[10px] font-bold flex items-center justify-center shrink-0">
                  {{ rIdx + 1 }}
                </span>
                <input
                  v-model="rencanaList[rIdx]"
                  @input="syncRencanaField"
                  autocomplete="off"
                  required
                  :placeholder="`RENCANA KEGIATAN KE-${rIdx + 1} (MIS. SERVIS BERKALA / 20 NOV 2026 / 5.000 KM)`"
                  class="flex-1 bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-800 uppercase placeholder-slate-400 focus:bg-white focus:outline-none focus:border-blue-600 transition"
                />
                <button
                  v-if="rencanaList.length > 1"
                  type="button"
                  @click="removeRencanaRow(rIdx)"
                  class="w-7 h-7 rounded-lg bg-rose-50 text-rose-700 hover:bg-rose-100 border border-rose-200 flex items-center justify-center transition shrink-0 cursor-pointer"
                >
                  <i class="fa-solid fa-xmark text-[10px]"></i>
                </button>
              </div>
            </div>

            <button
              type="button"
              @click="addRencanaRow"
              :disabled="rencanaList.length >= MAX_RENCANA"
              class="w-full py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-200 rounded-xl font-bold text-[11px] transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-40"
            >
              <i class="fa-solid fa-plus text-[10px]"></i>
              <span>Tambah Rencana Kegiatan (Maks. {{ MAX_RENCANA }})</span>
            </button>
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

            <input
              v-model="it.jasa"
              @input="it.jasa = toUpperText(it.jasa)"
              required
              placeholder="NAMA JASA / SPAREPART *"
              class="flex-1 bg-white border border-slate-300 rounded-lg px-2.5 py-1 text-xs text-slate-800 uppercase placeholder-slate-400 focus:outline-none focus:border-blue-600"
            />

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