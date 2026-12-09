import { supabase } from '../supabase'
import { getAllowedProfileIds } from '../utils'

function parseJsonObjectSafe(raw) {
  if (!raw) return {}
  if (typeof raw === 'object') return raw
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw)
      return parsed && typeof parsed === 'object' ? parsed : {}
    } catch {
      return {}
    }
  }
  return {}
}

function resolveTargetProfileIds(profileId, includeSerangTeam = false) {
  let rawIds = []
  try {
    const allowedIds = getAllowedProfileIds()
    if (Array.isArray(allowedIds) && allowedIds.length) {
      rawIds = allowedIds
    } else if (profileId) {
      rawIds = [profileId]
    }
  } catch {
    if (profileId) rawIds = [profileId]
  }

  if (includeSerangTeam) {
    try {
      const serangTeamIds = JSON.parse(localStorage.getItem('serang_team_ids') || '[]')
      if (Array.isArray(serangTeamIds) && serangTeamIds.length) {
        rawIds = [...rawIds, ...serangTeamIds]
      }
    } catch {
      // Abaikan jika serang_team_ids tidak valid
    }
  }

  return Array.from(
    new Set(
      rawIds
        .map((id) => (id === null || id === undefined ? '' : String(id).replace(/^"+|"+$/g, '').trim()))
        .filter(Boolean)
    )
  )
}

/**
 * Mengambil daftar Service Advisor berdasarkan id_profile (atau gabungan tim Serang untuk Mekanik/Kabeng)
 */
export async function fetchAdvisorsByProfile(profileId) {
  try {
    const targetIds = resolveTargetProfileIds(profileId, true)
    if (!targetIds.length) {
      return { data: [], error: null }
    }

    const { data, error } = await supabase
      .from('advisor')
      .select('nama,phone')
      .in('id_profile', targetIds)
      .order('nama', { ascending: true })

    if (error) throw error

    const uniqueAdvisors = []
    const seen = new Set()
    for (const item of (data || [])) {
      const key = item.nama?.trim().toLowerCase()
      if (key && !seen.has(key)) {
        seen.add(key)
        uniqueAdvisors.push(item)
      }
    }

    return { data: uniqueAdvisors, error: null }
  } catch (err) {
    console.error('Gagal memuat advisor:', err.message)
    return { data: [], error: err.message }
  }
}

/**
 * Mengambil daftar inspeksi sesuai hak akses user (Firman & Saira terpisah, Kabeng tergabung)
 */
export async function fetchInspectionsByProfile(profileId) {
  try {
    const targetIds = resolveTargetProfileIds(profileId, false)
    if (!targetIds.length) {
      return { data: [], error: null }
    }

    const { data, error } = await supabase
      .from('inspeksi')
      .select('*')
      .in('id_profile', targetIds)
      .order('tanggal', { ascending: false })

    if (error) throw error

    const formatted = (data || []).map((row) => {
      const detail = parseJsonObjectSafe(row.data_inspeksi)
      const normalizedItems = Array.isArray(detail.items) ? detail.items : []
      const sumFromItems = normalizedItems.reduce(
        (sum, it) => sum + ((Number(it?.qty) || 1) * (Number(it?.harga) || 0)),
        0
      )
      const computedTotal =
        sumFromItems > 0
          ? sumFromItems
          : (typeof detail.total === 'number' ? detail.total : Number(detail.total) || 0)

      return {
        ...detail,
        items: normalizedItems,
        total: computedTotal,
        id: row.id,
        id_profile: row.id_profile,
        tanggal: row.tanggal || detail.tanggal,
        nama: row.nama || detail.nama || '',
        advisor: row.advisor || detail.advisor || '',
        telp: row.telp || detail.telp || '',
        polisi: row.polisi || detail.polisi || '',
        rencana: row.rencana || detail.rencana || '',
        foto_url: row.foto_url || detail.foto_url || null,
        created_at: row.created_at
      }
    })

    return { data: formatted, error: null }
  } catch (err) {
    console.error('Gagal memuat data inspeksi:', err.message)
    return { data: [], error: err.message }
  }
}

/**
 * Upload satu file foto inspeksi ke Supabase Storage dan kembalikan Public URL-nya
 */
export async function uploadInspectionPhoto(file, profileId) {
  try {
    const cleanProfileId = String(profileId || 'general').replace(/[^a-zA-Z0-9_-]/g, '')
    const fileExt = file.name.split('.').pop() || 'jpg'
    const fileName = `${cleanProfileId}/${Date.now()}-${Math.random().toString(36).substring(2, 8)}.${fileExt}`

    const { error: uploadError } = await supabase.storage
      .from('inspection-photos')
      .upload(fileName, file, { cacheControl: '3600', upsert: false })

    if (uploadError) throw uploadError

    const { data } = supabase.storage
      .from('inspection-photos')
      .getPublicUrl(fileName)

    return { url: data.publicUrl, error: null }
  } catch (err) {
    console.error('Gagal upload foto:', err.message)
    return { url: null, error: err.message }
  }
}

/**
 * Menyimpan data inspeksi baru atau memperbarui data yang sudah ada (Format JSONB data_inspeksi + kolom utama)
 */
export async function saveInspectionRecord(record, profileId, isEdit = false) {
  try {
    const validItems = (record.items || []).filter((i) => i.jasa && i.jasa.trim() !== '').slice(0, 30)
    if (!validItems.length) {
      return { success: false, error: 'Minimal harus ada satu baris jasa atau sparepart yang diisi.' }
    }

    const cleanProfileId = profileId ? String(profileId).replace(/^"+|"+$/g, '').trim() : ''
    if (!cleanProfileId) {
      return { success: false, error: 'ID profil cabang tidak valid.' }
    }

    const serializedPhotos =
      Array.isArray(record.photos) && record.photos.length > 0
        ? JSON.stringify(record.photos)
        : (record.foto_url || null)

    const normalizedItems = validItems.map((item) => ({
      jasa: item.jasa.trim(),
      qty: Number(item.qty) || 1,
      harga: Number(item.harga) || 0
    }))

    const computedTotal = normalizedItems.reduce(
      (sum, item) => sum + item.qty * item.harga,
      0
    )

    const payloadJson = {
      nama: (record.nama || '').trim(),
      advisor: (record.advisor || '').trim(),
      telp: (record.telp || '').trim(),
      namaMekanik: (record.namaMekanik || '').trim(),
      polisi: (record.polisi || '').toUpperCase().trim(),
      rencana: (record.rencana || '').trim(),
      items: normalizedItems,
      total: computedTotal
    }

    if (isEdit) {
      if (!record.id) {
        return { success: false, error: 'ID laporan inspeksi tidak ditemukan untuk diperbarui.' }
      }

      const targetIds = resolveTargetProfileIds(cleanProfileId, false)
      let updateQuery = supabase
        .from('inspeksi')
        .update({
          tanggal: record.tanggal,
          nama: payloadJson.nama,
          advisor: payloadJson.advisor,
          telp: payloadJson.telp,
          polisi: payloadJson.polisi,
          rencana: payloadJson.rencana,
          data_inspeksi: payloadJson,
          foto_url: serializedPhotos
        })
        .eq('id', record.id)

      if (targetIds.length) {
        updateQuery = updateQuery.in('id_profile', targetIds)
      }

      const { error: headerErr } = await updateQuery
      if (headerErr) throw headerErr

      return { success: true, message: `Laporan inspeksi nomor ${record.id} berhasil diperbarui.` }
    } else {
      const generatedId =
        record.id && String(record.id).trim() !== ''
          ? String(record.id).trim()
          : `IR-${Date.now()}-${Math.random().toString(36).substring(2, 7).toUpperCase()}`

      const { data: inserted, error: headerErr } = await supabase
        .from('inspeksi')
        .insert([{
          id: generatedId,
          id_profile: cleanProfileId,
          tanggal: record.tanggal,
          nama: payloadJson.nama,
          advisor: payloadJson.advisor,
          telp: payloadJson.telp,
          polisi: payloadJson.polisi,
          rencana: payloadJson.rencana,
          data_inspeksi: payloadJson,
          foto_url: serializedPhotos
        }])
        .select('id')
        .single()

      if (headerErr) throw headerErr

      return {
        success: true,
        message: `Laporan inspeksi baru (${inserted?.id || generatedId}) berhasil disimpan ke database.`
      }
    }
  } catch (err) {
    console.error('Database Error:', err)
    return {
      success: false,
      error: err.message || 'Terjadi kesalahan saat berkomunikasi dengan server database.'
    }
  }
}

/**
 * Menghapus data laporan inspeksi berdasarkan ID
 */
export async function deleteInspectionRecord(id, profileId) {
  try {
    if (!id) {
      return { success: false, error: 'ID data inspeksi tidak ditemukan.' }
    }

    const targetIds = resolveTargetProfileIds(profileId, false)
    let deleteQuery = supabase
      .from('inspeksi')
      .delete()
      .eq('id', id)

    if (targetIds.length) {
      deleteQuery = deleteQuery.in('id_profile', targetIds)
    }

    const { error: headerErr } = await deleteQuery
    if (headerErr) throw headerErr

    return { success: true, message: 'Data inspeksi berhasil dihapus.' }
  } catch (err) {
    console.error('Gagal menghapus data:', err.message)
    return { success: false, error: err.message }
  }
}

/**
 * Mengambil statistik kumulatif sesuai hak akses user
 */
export async function fetchCumulativeStats(profileId, upToDate = null) {
  try {
    const targetIds = resolveTargetProfileIds(profileId, false)
    if (!targetIds.length) {
      return {
        totalReports: 0,
        totalKedatangan: 0,
        persentase: 0,
        error: null
      }
    }

    let queryReports = supabase
      .from('inspeksi')
      .select('id, data_inspeksi')
      .in('id_profile', targetIds)

    if (upToDate) {
      queryReports = queryReports.lte('tanggal', upToDate)
    }

    const { data, error } = await queryReports
    if (error) throw error

    const totalReports = (data || []).length
    const totalKedatangan = (data || []).filter((row) => {
      const detail = parseJsonObjectSafe(row.data_inspeksi)
      return Boolean(detail.sudahDatang || detail.statusKedatangan === 'Datang')
    }).length

    const persentase = totalReports > 0
      ? Math.round((totalKedatangan / totalReports) * 100)
      : 0

    return {
      totalReports,
      totalKedatangan,
      persentase,
      error: null
    }
  } catch (err) {
    console.error('Gagal memuat statistik kumulatif:', err.message)
    return {
      totalReports: 0,
      totalKedatangan: 0,
      persentase: 0,
      error: err.message
    }
  }
}