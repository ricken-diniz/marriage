import { useEffect, useRef, useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabaseClient'
import PresentesPage from './PresentesPage'
import '../App.css'

type Convidado = {
    id: string
    nome: string
    confirmacao_presenca: boolean | null
}

type Companhia = {
    id: string
    nome: string
    confirmacao_presenca: boolean | null
}

type Mensagem = {
    id: string
    mensagem: string
    created_at: string
    convidado_id: string
    convidado: { nome: string } | { nome: string }[] | null
}

type NotificacaoPresenca = {
    tipo: 'confirmada' | 'recusada'
    texto: string
}

function MainApp() {
    const [pagina, setPagina] = useState<'inicio' | 'presentes'>('inicio')
    const [convidado, setConvidado] = useState<Convidado | null>(null)
    const [companhias, setCompanhias] = useState<Companhia[]>([])
    const [mensagens, setMensagens] = useState<Mensagem[]>([])
    const [mensagemNova, setMensagemNova] = useState('')
    const [modalCompanhias, setModalCompanhias] = useState(false)
    const [carregando, setCarregando] = useState(true)
    const [salvando, setSalvando] = useState(false)
    const [erro, setErro] = useState<string | null>(null)
    const [notificacaoPresenca, setNotificacaoPresenca] = useState<NotificacaoPresenca | null>(null)
    const notificacaoTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

    async function carregarDados() {
        const [convidadoResult, companhiasResult, mensagensResult] = await Promise.all([
            supabase.rpc('obter_convidado_atual').maybeSingle(),
            supabase.from('companhias').select('id, nome, confirmacao_presenca').order('nome'),
            supabase.from('mensagens').select('id, mensagem, created_at, convidado_id, convidado:convidados(nome)').order('created_at', { ascending: false }),
        ])

        const resultadoComErro = [convidadoResult, companhiasResult, mensagensResult].find((resultado) => resultado.error)
        if (resultadoComErro?.error) setErro(resultadoComErro.error.message)
        else {
            setConvidado(convidadoResult.data as Convidado | null)
            setCompanhias((companhiasResult.data ?? []) as Companhia[])
            setMensagens((mensagensResult.data ?? []) as Mensagem[])
        }
        setCarregando(false)
    }

    useEffect(() => {
        const carregarInicialmente = async () => {
            await Promise.resolve()
            await carregarDados()
        }

        void carregarInicialmente()
    }, [])

    useEffect(() => () => {
        if (notificacaoTimer.current) clearTimeout(notificacaoTimer.current)
    }, [])

    function mostrarNotificacaoPresenca(confirmacao: boolean | null) {
        if (notificacaoTimer.current) clearTimeout(notificacaoTimer.current)
        setNotificacaoPresenca({
            tipo: confirmacao ? 'confirmada' : 'recusada',
            texto: confirmacao
                ? 'Eba! Nosso dia acaba de ficar ainda mais feliz com a sua presença, estamos contando os dias para nos encontrarmos'
                : 'Sentiremos sua falta no altar, mas você com certeza estará em nosso coração. Sabemos que estará torcendo por nós',
        })
        notificacaoTimer.current = setTimeout(() => {
            setNotificacaoPresenca(null)
            notificacaoTimer.current = null
        }, 8000)
    }

    async function confirmarPresenca(confirmacao: boolean | null) {
        if (!convidado) return
        setSalvando(true)
        setErro(null)
        const { error: saveError } = await supabase
            .from('convidados')
            .update({ confirmacao_presenca: confirmacao })
            .eq('id', convidado.id)
        if (saveError) setErro(saveError.message)
        else {
            setConvidado({ ...convidado, confirmacao_presenca: confirmacao })
            mostrarNotificacaoPresenca(confirmacao)
        }
        setSalvando(false)
    }

    async function confirmarCompanhia(companhia: Companhia, confirmacao: boolean | null) {
        setSalvando(true)
        setErro(null)
        const { error: saveError } = await supabase
            .from('companhias')
            .update({ confirmacao_presenca: confirmacao })
            .eq('id', companhia.id)
        if (saveError) setErro(saveError.message)
        else setCompanhias((atuais) => atuais.map((atual) => atual.id === companhia.id ? { ...atual, confirmacao_presenca: confirmacao } : atual))
        setSalvando(false)
    }

    async function registrarMensagem(event: FormEvent<HTMLFormElement>) {
        event.preventDefault()
        if (!convidado || !mensagemNova.trim()) return
        setSalvando(true)
        setErro(null)
        const { data, error: saveError } = await supabase
            .rpc('criar_mensagem', { p_mensagem: mensagemNova.trim() })
            .single()
        if (saveError) setErro(saveError.message)
        else {
            const mensagemSalva = data as Omit<Mensagem, 'convidado'>
            setMensagens((atuais) => [{ ...mensagemSalva, convidado: { nome: convidado.nome } }, ...atuais])
            setMensagemNova('')
        }
        setSalvando(false)
    }

    async function excluirMensagem(id: string) {
        if (!convidado) return
        setSalvando(true)
        setErro(null)
        const { error: deleteError } = await supabase
            .from('mensagens')
            .delete()
            .eq('id', id)
            .eq('convidado_id', convidado.id)
        if (deleteError) setErro(deleteError.message)
        else setMensagens((atuais) => atuais.filter((item) => item.id !== id))
        setSalvando(false)
    }

    async function sair() {
        await supabase.auth.signOut()
    }

    if (pagina === 'presentes') {
        return <PresentesPage onHome={() => setPagina('inicio')} onLogout={() => void sair()} />
    }

    if (carregando) return <main className="guest-shell"><p className="guest-status">Carregando seu convite...</p></main>

    return (
        <main className="guest-shell">
            <header className="guest-header home-header">
                <div>
                    <h1>Que alegria ter você com a gente, {convidado?.nome}.</h1>
                    <p>Preparamos tudo com muito carinho, e pensamentos em cada detalhe, para celebrar o amor ao lado de quem realmente importa. Venha viver conosco um pedaço desse sonho!</p>
                    <p>A seguir, você pode confirmar a sua presença e a presença das companhias que irão com você. É importante que você confirme a presença das pessoas que vão contigo, pois eles não tem um acesso único ao site.</p>
                </div>
                <button className="button button-quiet" type="button" onClick={() => void sair()}>Sair</button>
            </header>

            {erro && <div className="guest-alert" role="alert">{erro}</div>}
            {notificacaoPresenca && <div className={`presence-notification ${notificacaoPresenca.tipo}`} role="status" aria-live="polite">{notificacaoPresenca.texto}</div>}

            <section className="home-actions" aria-label="Ações do convite">
                <div className="home-action-copy"><span className="admin-kicker">Presença</span><h2>{convidado?.confirmacao_presenca === true ? 'Você confirmou presença.' : 'Vamos celebrar juntos?'}</h2></div>
                <div className="home-action-buttons">
                <div className={`rsvp-select-wrapper status-${String(convidado?.confirmacao_presenca)}`}>
                    <select
                    aria-label="Confirmação de presença"
                    disabled={salvando}
                    value={
                        convidado?.confirmacao_presenca === null || convidado?.confirmacao_presenca === undefined
                        ? ""
                        : String(convidado.confirmacao_presenca)
                    }
                    onChange={(e) => {
                        const valor = e.target.value;
                        if (valor === "true") void confirmarPresenca(true);
                        else if (valor === "false") void confirmarPresenca(false);
                        // else void confirmarPresenca(null); // Caso queira permitir voltar para pendente
                    }}
                    >
                    <option value="" disabled={convidado?.confirmacao_presenca !== null}>
                        ⏳ Responder convite...
                    </option>
                    <option value="true">Com certeza eu vou!</option>
                    <option value="false">Infelizmente não poderei ir</option>
                    </select>
                </div>
                </div>
            </section>

            <section className="home-grid">
                <div className="home-message-section">
                    <div className="guest-section-heading"><div><span className="admin-kicker">Mural</span><h2>Deixe um pedacinho do seu carinho</h2></div><span>{mensagens.length} mensagens</span></div>
                    <form className="message-form" onSubmit={registrarMensagem}>
                        <label htmlFor="nova-mensagem">Deixe uma mensagem</label>
                        <textarea id="nova-mensagem" value={mensagemNova} onChange={(event) => setMensagemNova(event.target.value)} placeholder="Escreva aqui um desejo, uma lembrança ou um conselho para nossa nova vida…" rows={4} maxLength={10000} />
                        <button className="button button-primary" type="submit" disabled={salvando || !mensagemNova.trim()}>{salvando ? 'Enviando...' : 'Publicar mensagem'}</button>
                    </form>
                    <div className="message-list">
                        {mensagens.map((item) => {
                            const convidadoNome = Array.isArray(item.convidado) ? item.convidado[0]?.nome : item.convidado?.nome
                            return <article className="message-item" key={item.id}><p>{item.mensagem}</p><div className="message-item-footer"><span>{convidadoNome ?? 'Convidado'} · {new Date(item.created_at).toLocaleDateString('pt-BR')}</span>{item.convidado_id === convidado?.id && <button className="message-delete-button" type="button" disabled={salvando} onClick={() => void excluirMensagem(item.id)}>Excluir</button>}</div></article>
                        })}
                        {!mensagens.length && <p className="empty-state">Ainda não há mensagens. Seja o primeiro a escrever.</p>}
                    </div>
                </div>

                <aside className="home-side-actions">
                    <button className="home-navigation-button" type="button" onClick={() => setModalCompanhias(true)}><span><small>Confirme a presença dos seus acompanhantes</small><strong>Ver companhias ({companhias.length})</strong></span><b aria-hidden="true">+</b></button>
                    <button className="home-navigation-button" type="button" onClick={() => setPagina('presentes')}><span><small>Lista de presentes</small><strong>Escolha como nos abençoar</strong></span><b aria-hidden="true">→</b></button>
                    <button className="home-navigation-button" type="button" onClick={() => window.location.assign('/mural')}><span><small>Momentos compartilhados</small><strong>Ver mural de fotos</strong></span><b aria-hidden="true">→</b></button>
                </aside>
            </section>

            {modalCompanhias && <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalCompanhias(false) }}>
                <section className="contribution-modal companions-modal" role="dialog" aria-modal="true" aria-labelledby="companions-title">
                    <button className="modal-close" type="button" aria-label="Fechar" onClick={() => setModalCompanhias(false)}>×</button>
                    <span className="admin-kicker">Seu convite</span>
                    <h2 id="companions-title">Quem vem com você?</h2>
                    <div className="companions-list">
                        {
                            companhias.map((companhia) => <div className="companion-item" key={companhia.id}>
                                <div>
                                    <strong>{companhia.nome}</strong><span>{companhia.confirmacao_presenca === true ? 'Presença confirmada!' : companhia.confirmacao_presenca === false ? 'Clique no botão para alterar a presença.' : 'Aguardando confirmação'}</span>
                                </div>
                                <div className={`rsvp-select-wrapper rsvp-companhia status-${String(companhia?.confirmacao_presenca)}`}>
                                    <select
                                    aria-label="Confirmação de presença"
                                    disabled={salvando}
                                    value={
                                        companhia?.confirmacao_presenca === null || companhia?.confirmacao_presenca === undefined
                                        ? ""
                                        : String(companhia.confirmacao_presenca)
                                    }
                                    onChange={(e) => {
                                        const valor = e.target.value;
                                        if (valor === "true") void confirmarCompanhia(companhia, true);
                                        else if (valor === "false") void confirmarCompanhia(companhia, false);
                                        // else void confirmarCompanhia(companhia, null); // Caso queira permitir voltar para pendente
                                    }}
                                    >
                                    <option value="" disabled={companhia?.confirmacao_presenca !== null}>
                                        ⏳ Responder convite...
                                    </option>
                                    <option value="true">Confirmada</option>
                                    <option value="false">Não irá</option>
                                    </select>
                                </div>
                            </div>)
                        }
                        {!companhias.length && <p className="empty-state">Você não possui companhias neste convite.</p>}
                    </div>
                </section>
            </div>}
        </main>
    )
}

export default MainApp