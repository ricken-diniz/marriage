import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { supabase } from '../lib/supabaseClient'
import '../App.css'

type FotoMural = {
  id: string
  created_at: string
  url: string
}

function lerTokenDoQr() {
  const fragment = new URLSearchParams(window.location.hash.slice(1))
  const tokenDaUrl = fragment.get('acesso')

  if (tokenDaUrl) {
    try {
      window.sessionStorage.setItem('mural-access-token', tokenDaUrl)
    } catch {
      // The token remains available in component state when storage is disabled.
    }
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`)
    return tokenDaUrl
  }

  try {
    return window.sessionStorage.getItem('mural-access-token') ?? ''
  } catch {
    return ''
  }
}

function MuralPage() {
  const [tokenQr] = useState(lerTokenDoQr)
  const [fotos, setFotos] = useState<FotoMural[]>([])
  const [carregando, setCarregando] = useState(true)
  const [enviando, setEnviando] = useState(false)
  const [acessoNegado, setAcessoNegado] = useState(false)
  const [erro, setErro] = useState('')
  const inputFoto = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let ativo = true

    async function carregarMural() {
      const { data: sessaoData, error: sessaoError } = await supabase.auth.getSession()
      if (!ativo) return
      if (sessaoError) {
        setErro('Não foi possível verificar sua sessão. Tente novamente.')
        setCarregando(false)
        return
      }

      const autenticado = Boolean(sessaoData.session)
      if (!autenticado && !tokenQr) {
        setAcessoNegado(true)
        setCarregando(false)
        return
      }

      const { data, error: muralError } = await supabase.functions.invoke('mural-fotos', {
        body: { action: 'list', qr_token: tokenQr || undefined },
      })

      if (!ativo) return
      if (muralError) {
        setAcessoNegado(!autenticado)
        setErro(autenticado ? 'Não foi possível carregar as fotos agora.' : 'Este acesso não foi autorizado.')
      } else {
        setFotos((data?.photos ?? []) as FotoMural[])
      }
      setCarregando(false)
    }

    void carregarMural()
    return () => { ativo = false }
  }, [tokenQr])

  async function enviarFoto(event: ChangeEvent<HTMLInputElement>) {
    const arquivo = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!arquivo) return

    setErro('')
    setEnviando(true)
    const formulario = new FormData()
    formulario.append('action', 'upload')
    formulario.append('qr_token', tokenQr)
    formulario.append('photo', arquivo)

    const { error: uploadError } = await supabase.functions.invoke('mural-fotos', { body: formulario })
    if (uploadError) {
      const status = uploadError.context instanceof Response ? uploadError.context.status : null
      if (status === 401) setAcessoNegado(true)
      setErro(status === 401
        ? 'Este acesso não foi autorizado.'
        : 'Não foi possível enviar a foto. Use JPEG, PNG ou WebP de até 10 MB.')
      setEnviando(false)
      return
    }

    const { data, error: listError } = await supabase.functions.invoke('mural-fotos', {
      body: { action: 'list', qr_token: tokenQr || undefined },
    })
    if (listError) setErro('A foto foi enviada, mas não foi possível atualizar o mural.')
    else setFotos((data?.photos ?? []) as FotoMural[])
    setEnviando(false)
  }

  return (
    <main className="photo-wall-shell">
      <header className="photo-wall-header">
        <a className="photo-wall-back" href="/">Voltar ao convite</a>
        <span className="admin-kicker">Nossos momentos</span>
        <div className="photo-wall-title-row">
          <div>
            <h1>Um dia, muitos olhares.</h1>
            <p>As lembranças do nosso dia, vistas por quem esteve com a gente.</p>
          </div>
          {!acessoNegado && <>
            <input
              ref={inputFoto}
              className="photo-wall-input"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              capture="environment"
              onChange={(event) => void enviarFoto(event)}
              aria-label="Escolher uma foto para o mural"
            />
            <button
              className="photo-wall-camera"
              type="button"
              onClick={() => inputFoto.current?.click()}
              disabled={carregando || enviando}
              aria-label={enviando ? 'Enviando foto' : 'Adicionar foto ao mural'}
              title="Adicionar foto"
            >
              <svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 4h-4L8 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-4l-2-3Z" />
                <circle cx="12" cy="13" r="3.5" />
              </svg>
            </button>
          </>}
        </div>
        {enviando && <p className="photo-wall-status" role="status">Enviando sua foto...</p>}
        {erro && <p className="photo-wall-error" role="alert">{erro}</p>}
      </header>

      {acessoNegado ? (
        <section className="photo-wall-locked" role="status">
          <h2>Este mural é só para quem recebeu o convite.</h2>
          <p>Entre pelo QR code do evento ou acesse com sua conta de convidado.</p>
          <a className="button button-primary" href="/">Acessar convite</a>
        </section>
      ) : carregando ? (
        <p className="photo-wall-status" role="status">Abrindo o mural...</p>
      ) : (
        <section className="photo-wall-grid" aria-label="Fotos compartilhadas no mural">
          {fotos.map((foto) => (
            <figure className="photo-wall-item" key={foto.id}>
              <img src={foto.url} alt="Momento compartilhado do casamento" loading="lazy" />
              <figcaption>{new Date(foto.created_at).toLocaleDateString('pt-BR')}</figcaption>
            </figure>
          ))}
          {!fotos.length && <p className="photo-wall-empty">O mural está esperando a primeira lembrança.</p>}
        </section>
      )}
    </main>
  )
}

export default MuralPage