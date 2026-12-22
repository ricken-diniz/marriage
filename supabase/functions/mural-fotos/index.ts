import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const bucketName = 'mural-fotos'
const maxFileSize = 10 * 1024 * 1024
const signedUrlLifetime = 60 * 60
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

function tokenEquals(candidate: string, expected: string) {
  const candidateBytes = new TextEncoder().encode(candidate)
  const expectedBytes = new TextEncoder().encode(expected)
  if (candidateBytes.length !== expectedBytes.length) return false

  let difference = 0
  for (let index = 0; index < candidateBytes.length; index += 1) {
    difference |= candidateBytes[index] ^ expectedBytes[index]
  }
  return difference === 0
}

async function getAuthenticatedUser(request: Request, supabaseUrl: string, publishableKey: string) {
  const authorization = request.headers.get('Authorization') ?? ''
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!accessToken) return null

  const authClient = createClient(supabaseUrl, publishableKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  })
  const { data, error } = await authClient.auth.getUser(accessToken)
  return error ? null : data.user
}

function detectImageType(bytes: Uint8Array) {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { mime: 'image/jpeg', extension: 'jpg' }
  }
  if (bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value)) {
    return { mime: 'image/png', extension: 'png' }
  }
  if (bytes.length >= 12
    && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
    && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') {
    return { mime: 'image/webp', extension: 'webp' }
  }
  return null
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return response({ error: 'Método não permitido.' }, 405)

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    const publishableKey = Deno.env.get('SUPABASE_ANON_KEY') ?? Deno.env.get('SUPABASE_PUBLISHABLE_KEY')
    if (!supabaseUrl || !serviceRoleKey || !publishableKey) {
      throw new Error('Configuração do Supabase incompleta.')
    }

    const isMultipart = request.headers.get('content-type')?.toLowerCase().includes('multipart/form-data') ?? false
    const contentLength = Number(request.headers.get('content-length') ?? 0)
    if (isMultipart && contentLength > maxFileSize + 1024 * 1024) {
      return response({ error: 'Arquivo muito grande.' }, 413)
    }

    const formData = isMultipart ? await request.formData() : null
    const body = formData ? null : await request.json()
    const action = formData ? formData.get('action') : body?.action
    const qrToken = formData ? String(formData.get('qr_token') ?? '') : String(body?.qr_token ?? '')
    const expectedToken = Deno.env.get('MURAL_ACCESS_TOKEN') ?? ''
    const user = await getAuthenticatedUser(request, supabaseUrl, publishableKey)
    const authenticated = Boolean(user)
    const hasQrAccess = Boolean(expectedToken) && tokenEquals(qrToken, expectedToken)
    const adminAction = action === 'admin_list' || action === 'admin_delete'

    if (adminAction && user?.app_metadata?.role !== 'admin') {
      return response({ error: 'Acesso administrativo necessário.' }, 403)
    }
    if (!authenticated && !hasQrAccess) {
      return response({ error: 'Acesso não autorizado.' }, 401)
    }

    const admin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    })

    if (action === 'list' || action === 'admin_list') {
      const { data: photos, error: listError } = await admin
        .from('mural_fotos')
        .select('id, storage_path, created_at')
        .order('created_at', { ascending: false })
        .limit(300)
      if (listError) throw listError

      const paths = (photos ?? []).map((photo) => photo.storage_path)
      const { data: signedPhotos, error: signedUrlError } = paths.length
        ? await admin.storage.from(bucketName).createSignedUrls(paths, signedUrlLifetime)
        : { data: [], error: null }
      if (signedUrlError) throw signedUrlError

      const signedUrls = new Map((signedPhotos ?? []).map((photo) => [photo.path, photo.signedUrl]))
      return response({
        photos: (photos ?? []).map((photo) => ({
          id: photo.id,
          created_at: photo.created_at,
          ...(action === 'admin_list' ? { filename: photo.storage_path.split('/').pop() } : {}),
          url: signedUrls.get(photo.storage_path),
        })),
      })
    }

    if (action === 'admin_delete') {
      const photoIds = body?.photo_ids
      if (!Array.isArray(photoIds) || photoIds.length === 0 || photoIds.length > 300
        || !photoIds.every((id) => typeof id === 'string')) {
        return response({ error: 'Selecione pelo menos uma foto válida.' }, 400)
      }

      const { data: photos, error: lookupError } = await admin
        .from('mural_fotos')
        .select('id, storage_path')
        .in('id', photoIds)
      if (lookupError) throw lookupError
      if (!photos?.length) return response({ deleted: 0 })

      const { error: storageError } = await admin.storage
        .from(bucketName)
        .remove(photos.map((photo) => photo.storage_path))
      if (storageError) throw storageError

      const { error: deleteError } = await admin.from('mural_fotos').delete().in('id', photos.map((photo) => photo.id))
      if (deleteError) throw deleteError
      return response({ deleted: photos.length })
    }

    if (action === 'upload' && formData) {
      const photo = formData.get('photo')
      if (!(photo instanceof File) || photo.size === 0) {
        return response({ error: 'Selecione uma imagem.' }, 400)
      }
      if (photo.size > maxFileSize) return response({ error: 'Arquivo muito grande.' }, 413)

      const imageType = detectImageType(new Uint8Array(await photo.arrayBuffer()))
      if (!imageType) return response({ error: 'Formato de imagem não aceito.' }, 415)

      const storagePath = `${new Date().toISOString().slice(0, 10)}/${crypto.randomUUID()}.${imageType.extension}`
      const { error: uploadError } = await admin.storage.from(bucketName).upload(storagePath, photo, {
        contentType: imageType.mime,
        cacheControl: '3600',
        upsert: false,
      })
      if (uploadError) throw uploadError

      const { error: insertError } = await admin.from('mural_fotos').insert({ storage_path: storagePath })
      if (insertError) {
        await admin.storage.from(bucketName).remove([storagePath])
        throw insertError
      }

      return response({ uploaded: true }, 201)
    }

    return response({ error: 'Ação inválida.' }, 400)
  } catch (error) {
    console.error('mural-fotos:', error)
    return response({ error: 'Não foi possível processar a solicitação.' }, 500)
  }
})