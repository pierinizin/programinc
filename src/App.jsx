import { useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import { buscarTudo } from './lib/buscarTudo';
import {
  aplicarEvento, eventoAplicavel, ordenarPendencias, TEMPO_REAL_PADRAO,
} from './lib/sincronia';
import { Auth } from './components/Auth';
import { Avatar } from './components/Avatar';
import { QuadroDia } from './components/QuadroDia';
import { PainelEquipe } from './components/PainelEquipe';
import { Documentos } from './components/Documentos';
import { Administrativo } from './components/Administrativo';
import { Contratos } from './components/Contratos';
import { contratosVigentes, contratoAutomatico } from './lib/contratos';
import { Integracoes } from './components/Integracoes';
import { mesclarIntegrados, validadePadrao } from './lib/integracoes';
import { Apontamentos } from './components/Apontamentos';
import { Relatorios } from './components/Relatorios';
import { Conferencia } from './components/Conferencia';
import { SeletorData } from './components/SeletorData';
import { equipesRepetidas } from './lib/conferencia';
import { FichaColaborador } from './components/FichaColaborador';
import { FichaVeiculo } from './components/FichaVeiculo';
import { iconeVeiculo } from './components/IconeVeiculo';
import { derivarDia, disponivelEm, primeirasAtividades } from './lib/dia';
import {
  ehTrecho, setorDe, soTrecho, setorEhCampo,
} from './lib/setor';
import {
  definirParametros, valoresDe, regra, funcoesDoSetor, funcaoLidera, itensDe,
  comportamentoVeiculo, situacaoDoSistema, veiculoFora, listaSetores,
} from './lib/parametros';
import { Parametros } from './components/Parametros';
import {
  duracaoTexto, resumoParcial, ehParcial, ehHoras, resumoDaFalta, resumoHoras, horaCurta,
} from './lib/faltaParcial';
import { motivosFalta, rotuloMotivo } from './lib/motivos';
import { prepararFoto, enviarFoto, assinarFotos, assinarFotosEmCache } from './lib/fotos';
import { salvarAtestado, abrirArquivo as abrirArquivoDoc } from './lib/arquivosDoc';
import { salvarFerias, excluirFerias as apagarFerias, abrirArquivoFerias } from './lib/ferias';
import { confirmar, notificar, DialogosHost } from './lib/dialogos';

import {
  exportProgramacaoModeloAntigo,
  exportProgramacaoModeloAntigoIntervalo,
  exportProgramacaoXlsx,
  exportPessoasXlsx,
  exportVeiculosXlsx,
  exportHistoricoXlsx,
} from './exportProgramacaoXlsx';
import { exportEquipesPeriodo } from './lib/equipesPeriodoXlsx';
import { exportProgramacaoPdfModelo03 } from './exportProgramacaoPdf';

/* Tipos de serviço, motivos de "não realizado", funções, tipos de veículo,
   horário padrão, máximo por equipe e os dias do aviso de "falta dar baixa"
   saíram daqui: agora são Parâmetros (lib/parametros.js), editáveis na tela
   Sistema → Parâmetros. A situação do veículo continua fixa — o banco trava
   estes quatro valores e a tela de veículos depende deles. */

function pad(v) {
  return String(v).padStart(2, '0');
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function formatDateLabel(dateStr) {
  const d = new Date(`${dateStr}T12:00:00`);
  return {
    weekday: d.toLocaleDateString('pt-BR', { weekday: 'long' }),
    full: d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'long', year: 'numeric' }),
  };
}

function shiftDate(dateStr, days) {
  const d = new Date(`${dateStr}T12:00:00`);
  d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

// CÁLCULO DE HORAS (SEPARANDO IN ITINERE E OBRA)

/* Tabelas que podem ser recarregadas sozinhas -> chave em `db`. Colaboradores
   fica de fora de propósito: a carga dele assina as fotos (ver fetchDatabase). */
const TABELA_PARA_CHAVE = {
  veiculos: 'veiculos',
  programacoes: 'programacoes',
  faltas: 'faltas',
  ferias: 'ferias',
  colaboradores_status_historico: 'historicoStatus',
  patio: 'patio',
  perfis: 'perfis',
  concessionarias: 'concessionarias',
  contratos: 'contratos',
  grupos_integracao: 'gruposIntegracao',
  grupos_integracao_contratos: 'gruposIntegracaoContratos',
  integracoes: 'integracoes',
};

function normalizeDb(data) {
 return {
   // [...].sort() para não mutar o array recebido
   colaboradores: Array.isArray(data?.colaboradores)
     ? [...data.colaboradores].sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'))
     : [],
   veiculos: Array.isArray(data?.veiculos)
     ? [...data.veiculos].sort((a, b) => String(a.placa || '').localeCompare(String(b.placa || ''), 'pt-BR'))
     : [],
   faltas: Array.isArray(data?.faltas) ? data.faltas : [],
   ferias: Array.isArray(data?.ferias) ? data.ferias : [],
   historicoStatus: Array.isArray(data?.historicoStatus) ? data.historicoStatus : [],
   patio: Array.isArray(data?.patio) ? data.patio : [],
   perfis: Array.isArray(data?.perfis) ? data.perfis : [],
   concessionarias: Array.isArray(data?.concessionarias)
     ? [...data.concessionarias].sort((a, b) => String(a.sigla || '').localeCompare(String(b.sigla || ''), 'pt-BR'))
     : [],
   contratos: Array.isArray(data?.contratos) ? data.contratos : [],
   gruposIntegracao: Array.isArray(data?.gruposIntegracao)
     ? [...data.gruposIntegracao].sort((a, b) => String(a.nome || '').localeCompare(String(b.nome || ''), 'pt-BR'))
     : [],
   gruposIntegracaoContratos: Array.isArray(data?.gruposIntegracaoContratos) ? data.gruposIntegracaoContratos : [],
   integracoes: Array.isArray(data?.integracoes) ? data.integracoes : [],
   programacoes: Array.isArray(data?.programacoes)
     ? data.programacoes.map((item) => ({
         ...item,
         tipoEquipe: item.tipoEquipe || '',
         statusExecucao: item.statusExecucao || 'EXECUTANDO',
         motivoNaoExecucao: item.motivoNaoExecucao || '',
         observacoes: item.observacoes || '',
         horarioInicio: item.horarioInicio || '06:30',
         horarioInicioObra: item.horarioInicioObra || '07:30',
         horarioSaidaAlmoco: item.horarioSaidaAlmoco || '11:30',
         horarioRetornoAlmoco: item.horarioRetornoAlmoco || '13:00',
         horarioFimObra: item.horarioFimObra || '17:00',
         horarioSaida: item.horarioSaida || '18:00',
         membroIds: Array.isArray(item.membroIds) ? item.membroIds : [],
         veiculoIds: Array.isArray(item.veiculoIds) ? item.veiculoIds : [],
         apontamentoSeriais: Array.isArray(item.apontamentoSeriais) ? item.apontamentoSeriais : [],
       }))
     : [],
 };
}

function emptyProgramacao(date = today()) {
  return {
    id: '',
    data: date,
    tipoEquipe: '',
    cidade: '',
    contratante: '',
    concessionaria_id: null,
    contrato_id: null,
    encarregadoId: null,
    engenheiro: '',
    membroIds: [],
    veiculoIds: [],
    statusExecucao: 'EXECUTANDO',
    motivoNaoExecucao: '',
    observacoes: '',
    ...regra('horario_padrao'),
  };
}

/* Função que um cadastro novo do trecho já traz: "Ajudante de produção" se
   ainda existir; senão a primeira que não lidera equipe; senão a primeira. */
function funcaoPadraoTrecho() {
  const lista = funcoesDoSetor('trecho');
  if (lista.includes('Ajudante de produção')) return 'Ajudante de produção';
  return lista.find((f) => !funcaoLidera(f)) || lista[0] || '';
}

/* A cor do status do veículo vem do comportamento da situação em
   Parâmetros (livre / aviso / fora) — "Em uso" tem a cor da obra. */
function statusVeiculoClasse(status) {
  if (status === situacaoDoSistema('em_uso')) return 'st-obra';
  const c = comportamentoVeiculo(status);
  if (c === 'livre') return 'st-ok';
  if (c === 'aviso') return 'st-aten';
  return '';
}

function tagVeiculo(status) {
  if (status === situacaoDoSistema('em_uso')) return 'obra';
  const c = comportamentoVeiculo(status);
  if (c === 'livre') return 'success';
  if (c === 'aviso') return 'aten';
  return '';
}

function emptyColaborador() {
  return {
    id: '', nome: '', apelido: '', funcao: 'Ajudante de produção',
    telefone: '', status: 'ativo', setor: 'trecho',
    foto_path: null, fotoUrl: null,
    fotoArquivo: null, fotoPreview: null,
  };
}

function emptyVeiculo() {
  return { id: '', placa: '', modelo: '', ano: new Date().getFullYear(), tipo: 'Caminhão', status: situacaoDoSistema('disponivel') };
}

function emptyFalta() {
  // Atestado não é mais um motivo de falta avulsa: tem formulário próprio
  // (período + arquivo), que gera as faltas sozinho. Ver openAtestadoModal.
  return { id: '', colaboradorId: null, data: today(), motivo: 'falta_justificada', observacao: '' };
}

// Atestado é sempre um registro NOVO (repetivel) — não existe "editar", só
// "registrar outro". Arquivo é opcional, por isso vive solto no form, fora
// do payload que vai para o banco (ver saveAtestado).
function emptyAtestado() {
  return {
    colaboradorId: null, emitido_em: today(), valido_ate: today(), observacao: '', arquivo: null,
    // 29: atestado ou licença; dias inteiros ou algumas horas; tipo de licença
    tipo: 'atestado', duracao: 'dias', hora_de: '07:30', hora_ate: '11:30', subtipo: '',
  };
}

function emptyFerias() {
  return { colaboradorId: null, data_inicio: today(), data_fim: today(), observacao: '', arquivo: null };
}

// Traduz o erro cru do Postgres/Supabase numa mensagem que faz sentido para
// quem está usando o sistema. O erro completo continua indo para o console.
function reportarErro(contexto, error) {
  if (!error) return;
  console.error(`[${contexto}]`, error);

  const codigo = error.code || '';
  let mensagem;

  if (codigo === '42501' || /row-level security|permission denied/i.test(error.message || '')) {
    mensagem = 'Você não tem permissão para esta ação.';
  } else if (codigo === '23505') {
    mensagem = 'Já existe um registro com esses dados (valor duplicado).';
  } else if (codigo === '23503') {
    mensagem = 'Este registro está sendo usado em outro lugar e não pode ser removido.';
  } else if (codigo === '23514') {
    mensagem = 'Algum campo está com valor inválido.';
  } else if (/fetch|network/i.test(error.message || '')) {
    mensagem = 'Sem conexão com o servidor. Verifique a internet e tente de novo.';
  } else {
    mensagem = 'Não foi possível concluir. Tente novamente.';
  }

  notificar({ titulo: contexto, mensagem, variante: 'erro' });
}

// Com RLS ligada, uma operação sem permissão volta com 0 linhas afetadas e
// SEM erro. Sem este aviso o botão parecia simplesmente não funcionar.
function semPermissao(acao) {
  notificar({ titulo: 'Sem permissão', mensagem: `Você não tem permissão para ${acao}.`, variante: 'erro' });
}

/* Banco ainda sem a coluna via_contrato_id (supabase/19-integracao-empresa.sql)? */
const semColunaVia = (erro) => /via_contrato_id/i.test(String(erro?.message || ''));
let avisouSqlVia = false;
function avisarSqlVia() {
  if (avisouSqlVia) return;
  avisouSqlVia = true;
  notificar({
    titulo: 'Falta rodar um SQL no Supabase',
    mensagem: 'Para guardar a empresa de cada integração, rode o arquivo supabase/19-integracao-empresa.sql. Até lá, a integração é gravada sem a empresa.',
    variante: 'erro',
    duracao: 12000,
  });
}



// Todo o app fica em AppInner; App só acrescenta o host de diálogos por cima,
// para ele existir em QUALQUER tela — login, aprovação pendente, quadro do
// dia — já que confirmar()/notificar() podem ser chamados de qualquer uma.
function AppInner() {
  const [session, setSession] = useState(null);
  const [userRole, setUserRole] = useState(null);
  const [isRecovering, setIsRecovering] = useState(false);
  const [novaSenha, setNovaSenha] = useState('');
  
  const [db, setDb] = useState({ colaboradores: [], veiculos: [], programacoes: [], faltas: [], ferias: [], historicoStatus: [], patio: [], perfis: [], concessionarias: [], contratos: [], gruposIntegracao: [], gruposIntegracaoContratos: [], integracoes: [] });
  const [page, setPage] = useState('programacao'); 
  const [selectedDate, setSelectedDate] = useState(today());
  const [search, setSearch] = useState('');
  const [activeDrawer, setActiveDrawer] = useState(null);
  const [modal, setModal] = useState(null);
  const [programacaoForm, setProgramacaoForm] = useState(emptyProgramacao(today()));
  // Parâmetros (28-parametros.sql). 'sem-tabela' = o SQL ainda não foi rodado:
  // vale o padrão de lib/parametros.js e a tela avisa.
  const [parametros, setParametros] = useState({ status: 'carregando', itens: [], regras: [] });
  const [colaboradorForm, setColaboradorForm] = useState(emptyColaborador());
  const [veiculoForm, setVeiculoForm] = useState(emptyVeiculo());
  const [faltaForm, setFaltaForm] = useState(emptyFalta());
  const [atestadoForm, setAtestadoForm] = useState(emptyAtestado());
  const [feriasForm, setFeriasForm] = useState(emptyFerias());
  const [salvandoAtestadoFerias, setSalvandoAtestadoFerias] = useState(false);
  const [erroAtestadoFerias, setErroAtestadoFerias] = useState('');
  const [programacaoOriginal, setProgramacaoOriginal] = useState(null);
  const [programacaoSoLeitura, setProgramacaoSoLeitura] = useState(false);
  const [focoEquipeId, setFocoEquipeId] = useState(null);   // Calendário -> equipe no quadro
  const [colabsSel, setColabsSel] = useState({});
  const [veicsSel, setVeicsSel] = useState({});
  const [calendarMonth, setCalendarMonth] = useState(new Date());
  const [salvandoFoto, setSalvandoFoto] = useState(false);
  const [exportModelo02Form, setExportModelo02Form] = useState({ de: today(), ate: today() });
  const [exportandoModelo02, setExportandoModelo02] = useState(false);
  // Modelo 04 — equipes por período (lib/equipesPeriodoXlsx.js)
  const [exportEquipesForm, setExportEquipesForm] = useState({ de: today(), ate: today() });
  const [exportandoEquipes, setExportandoEquipes] = useState(false);

  /* Documentos ficam FORA de `db` de propósito: só admin enxerga, a carga é
     mais cara (uma view que cruza pessoa × tipo) e não tem por que entrar no
     caminho crítico da Programação, que é a tela que todo mundo abre. */
  const [docs, setDocs] = useState({ tipos: [], documentos: [], pendencias: [] });

  /* Duas áreas no mesmo app: '/' é o Incovia do trecho; '/administrativo' é a
     área do escritório (cadastro, documentos, faltas e férias de quem não vai
     a campo), com layout próprio. Sem biblioteca de rotas: o caminho da URL
     decide, e voltar/avançar do navegador funciona pelo popstate. */
  const areaDaUrl = () => (/^\/administrativo\/?$/.test(window.location.pathname) ? 'administrativo' : 'app');
  const [area, setArea] = useState(areaDaUrl);
  useEffect(() => {
    const aoNavegar = () => setArea(areaDaUrl());
    window.addEventListener('popstate', aoNavegar);
    return () => window.removeEventListener('popstate', aoNavegar);
  }, []);
  // quando o usuário entra em Documentos pelo menu da ficha, já cai na pasta
  // daquela pessoa em vez de na fila geral
  const [docPessoa, setDocPessoa] = useState(null);

  /* Ao abrir, o Supabase avisa a sessão duas vezes (getSession e o evento
     inicial) e o cargo era buscado duas vezes. Agora, uma busca por usuário:
     a segunda chamada reaproveita a que já está em voo. Trocar de usuário
     (sair e entrar com outro) busca de novo. */
  const cargoBuscadoRef = useRef({ userId: null, promessa: null });
  const fetchUserRole = (userId) => {
    const atual = cargoBuscadoRef.current;
    if (atual.userId === userId && atual.promessa) return atual.promessa;
    const promessa = buscarCargo(userId);
    cargoBuscadoRef.current = { userId, promessa };
    return promessa;
  };
  const buscarCargo = async (userId) => {
    const { data } = await supabase.from('perfis').select('cargo').eq('id', userId).single();
    if (data && data.cargo) {
      setUserRole(data.cargo.toLowerCase()); 
    } else {
      setUserRole('pendente'); 
    }
  };

  /* Duas buscas podem estar em voo ao mesmo tempo — um agendarFetch() daqui e
     outro do realtime, por exemplo — e a REDE não garante que a mais nova
     volta primeiro. Sem controle, a mais lenta podia chegar por último e
     apagar por cima uma atualização otimista mais recente: era o "arrasta e
     volta" que você viu.

     Mas só ordenar busca-contra-busca não bastava: uma busca disparada ANTES
     de um clique (então carimbada com um número mais baixo) ainda podia voltar
     DEPOIS da atualização otimista daquele clique e nunca ter sido superada
     por OUTRA busca ainda — nesse caso ela "vencia" o carimbo e apagava por
     cima o que a tela já mostrava (era o "sai, volta, dai sai de vez" na
     remoção). Por isso toda atualização otimista das Integrações também
     avança este mesmo contador, através de avancarVersaoEstado(): ela conta
     como "estado mais novo que qualquer busca anterior", mesmo sem ser ela
     própria uma busca. Só a busca (ou ação) com o número mais alto tem
     permissão de gravar no estado — as atrasadas são descartadas em
     silêncio. */
  const fetchSeqRef = useRef(0);
  const avancarVersaoEstado = () => { fetchSeqRef.current += 1; };

  /* ------------------------------------------------------------------------
     Carga e sincronia
     ------------------------------------------------------------------------
     • Abre com UM pedido (carga_inicial, 26-carga-unica.sql). Sem a função no
       banco, cai no jeito antigo: uma busca por tabela.
     • Se a carga falha, a tela NÃO é apagada: fica o que já estava, aparece o
       aviso e o app tenta de novo sozinho (2 s, 5 s, 10 s, 20 s, 30 s…).
     • Depois de aberto, quem mantém a tela em dia é o tempo real: cada aviso
       do banco traz a linha que mudou e ela é encaixada direto, sem baixar a
       tabela de novo (lib/sincronia.js).
     • Uma carga que saiu ANTES de um aviso do tempo real e chegou DEPOIS
       traria a linha velha: os avisos dos últimos 60 s ficam guardados e são
       reaplicados por cima de qualquer carga que chegue. */
  const cargaRpcRef = useRef('desconhecido');          // 'ok' | 'indisponivel'
  const tempoRealTabelasRef = useRef(new Set(TEMPO_REAL_PADRAO));
  const tempoRealOkRef = useRef(false);
  const eventosRef = useRef([]);                        // { quando, tabela, payload }
  const docsNaCargaRef = useRef(false);
  const ultimaCargaRef = useRef(0);
  const tentativaRef = useRef(0);
  const retryTimerRef = useRef(null);
  const [falhaCarga, setFalhaCarga] = useState(null);  // { segundos } enquanto tenta de novo
  const [primeiraCarga, setPrimeiraCarga] = useState(false);

  const funcaoInexistente = (erro) => erro && (erro.code === 'PGRST202' || erro.code === '42883'
    || /could not find the function|function .* does not exist/i.test(erro.message || ''));

  // Preserva a foto já assinada quando o aviso do tempo real traz o colaborador.
  const manterFoto = (antiga, nova) => ({
    ...nova,
    fotoUrl: antiga && antiga.foto_path === nova.foto_path ? antiga.fotoUrl : null,
  });

  /* Reaplica, sobre listas recém-chegadas do banco, os avisos do tempo real
     que vieram depois de `desde`. `brutas` usa o nome das TABELAS. */
  function reaplicarEventos(brutas, desde) {
    eventosRef.current.forEach((ev) => {
      if (ev.quando <= desde || !(ev.tabela in brutas)) return;
      brutas[ev.tabela] = aplicarEvento(brutas[ev.tabela], ev.payload,
        ev.tabela === 'colaboradores' ? manterFoto : null);
    });
    return brutas;
  }

  async function buscarCargaCompleta() {
    if (cargaRpcRef.current !== 'indisponivel') {
      const r = await supabase.rpc('carga_inicial');
      if (!r.error && r.data) {
        cargaRpcRef.current = 'ok';
        return { ok: true, dados: r.data };
      }
      if (!funcaoInexistente(r.error)) return { ok: false, erro: r.error || new Error('Resposta vazia') };
      cargaRpcRef.current = 'indisponivel';   // banco sem o 26: jeito antigo daqui pra frente
    }
    const nomes = ['colaboradores', 'veiculos', 'programacoes', 'faltas', 'ferias',
      'colaboradores_status_historico', 'patio', 'perfis', 'concessionarias', 'contratos',
      'grupos_integracao', 'grupos_integracao_contratos', 'integracoes'];
    // Estas duas podem não existir num banco antigo (13 e 15 não rodados):
    // viram lista vazia em vez de travar a carga inteira.
    const opcionais = new Set(['ferias', 'colaboradores_status_historico']);
    const res = await Promise.all(nomes.map((t) => buscarTudo(supabase, t)));
    const dados = {};
    for (let i = 0; i < nomes.length; i += 1) {
      if (res[i]?.error && !opcionais.has(nomes[i])) return { ok: false, erro: res[i].error };
      dados[nomes[i]] = res[i]?.data || [];
    }
    return { ok: true, dados };
  }

  function agendarNovaTentativa(erro) {
    console.error('Erro ao carregar dados:', erro?.message || erro);
    const espera = [2, 5, 10, 20, 30][Math.min(tentativaRef.current, 4)];
    tentativaRef.current += 1;
    setFalhaCarga({ segundos: espera });
    if (retryTimerRef.current) clearTimeout(retryTimerRef.current);
    retryTimerRef.current = setTimeout(() => {
      retryTimerRef.current = null;
      fetchDatabaseRef.current();
    }, espera * 1000);
  }

  const fetchDatabase = async () => {
    const minhaVez = ++fetchSeqRef.current;
    const t0 = performance.now();
    const carga = await buscarCargaCompleta();

    // Falhou: NADA de apagar a tela. Fica o que estava, avisa e tenta de novo.
    if (!carga.ok) {
      if (minhaVez === fetchSeqRef.current) agendarNovaTentativa(carga.erro);
      return;
    }
    tentativaRef.current = 0;
    if (retryTimerRef.current) { clearTimeout(retryTimerRef.current); retryTimerRef.current = null; }
    setFalhaCarga(null);

    // Uma busca mais nova já foi disparada (ou houve um clique otimista no
    // meio): esta está velha. Pede a completa de novo em vez de voltar no tempo.
    if (minhaVez !== fetchSeqRef.current) {
      agendarFetchRef.current(null, { completa: true });
      return;
    }

    const d = reaplicarEventos({ ...carga.dados }, t0);
    if (Array.isArray(carga.dados.tempo_real)) {
      tempoRealTabelasRef.current = new Set(carga.dados.tempo_real);
    }

    // Bucket privado: a imagem só abre com URL assinada. As fotos NÃO seguram
    // a primeira tela — os dados entram na hora e os rostos chegam logo depois.
    const colaboradores = d.colaboradores || [];
    const mapaAgora = assinarFotosEmCache(colaboradores.map((c) => c.foto_path));
    const colaboradoresComFoto = colaboradores.map((c) => ({
      ...c,
      fotoUrl: c.foto_path ? mapaAgora[c.foto_path] || null : null,
    }));

    // Medição discreta (só no console do navegador, F12).
    console.info(`[Incovia] carga completa em ${Math.round(performance.now() - t0)} ms · `
      + `${(d.programacoes || []).length} programações · `
      + `${cargaRpcRef.current === 'ok' ? '1 pedido' : 'um pedido por tabela'}`);

    ultimaCargaRef.current = Date.now();
    setDb(normalizeDb({
      colaboradores: colaboradoresComFoto,
      veiculos: d.veiculos || [],
      programacoes: d.programacoes || [],
      faltas: d.faltas || [],
      ferias: d.ferias || [],
      historicoStatus: d.colaboradores_status_historico || [],
      patio: d.patio || [],
      perfis: d.perfis || [],
      concessionarias: d.concessionarias || [],
      contratos: d.contratos || [],
      gruposIntegracao: d.grupos_integracao || [],
      gruposIntegracaoContratos: d.grupos_integracao_contratos || [],
      integracoes: d.integracoes || [],
    }));
    setPrimeiraCarga(true);

    // Documentos: vieram no mesmo pacote (admin e RH) — ou, no jeito antigo,
    // busca à parte para quem pode.
    if (Array.isArray(carga.dados.documentos)) {
      docsNaCargaRef.current = true;
      setDocs({
        tipos: carga.dados.tipos_documento || [],
        documentos: carga.dados.documentos || [],
        pendencias: ordenarPendencias(carga.dados.painel_prazos),
      });
    } else if (cargaRpcRef.current === 'indisponivel' && podeDocsRef.current) {
      fetchDocumentosRef.current();
    }

    // segunda etapa, sem bloquear: assina o que ainda não estava em cache
    const faltando = colaboradores
      .map((c) => c.foto_path)
      .filter((cam) => cam && !mapaAgora[cam]);
    if (faltando.length) {
      assinarFotos(faltando).then((novas) => {
        if (!Object.keys(novas).length) return;
        setDb((atual) => ({
          ...atual,
          colaboradores: atual.colaboradores.map((c) => (
            c.foto_path && novas[c.foto_path] && !c.fotoUrl
              ? { ...c, fotoUrl: novas[c.foto_path] }
              : c
          )),
        }));
      });
    }
  };

  // Mantém sempre a versão mais recente de fetchDatabase acessível de dentro
  // do efeito de realtime, sem precisar recriar a subscription a cada render.
  const fetchDatabaseRef = useRef(fetchDatabase);
  fetchDatabaseRef.current = fetchDatabase;

  /* Carga dos documentos. Roda só para admin — para os outros as policies
     devolveriam três listas vazias, e três requisições para receber nada é o
     tipo de peso que não aparece em nenhum gráfico e atrasa todo mundo.
     Se as tabelas ainda não existem no banco, o erro vira lista vazia e a tela
     explica o que rodar, em vez de quebrar. */
  const fetchDocumentos = async () => {
    const [resTipos, resDocs, resPend] = await Promise.all([
      supabase.from('tipos_documento').select('*'),
      buscarTudo(supabase, 'documentos'),
      buscarTudo(supabase, 'painel_prazos', { ordem: null }),   // é view, sem id garantido
    ]);
    [resTipos, resDocs, resPend].forEach((r) => {
      if (r?.error) console.error('Documentos:', r.error.message);
    });
    setDocs({
      tipos: resTipos?.data || [],
      documentos: resDocs?.data || [],
      pendencias: ordenarPendencias(resPend?.data),
    });
  };

  useEffect(() => {
    if (window.location.hash.includes('type=recovery')) {
      setIsRecovering(true);
    }

    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
      if (session) fetchUserRole(session.user.id); 
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'PASSWORD_RECOVERY') {
        setIsRecovering(true);
      }
      setSession(session);
      if (session) {
        fetchUserRole(session.user.id); 
      } else {
        cargoBuscadoRef.current = { userId: null, promessa: null };
        setUserRole(null); 
      }
    });

    return () => subscription.unsubscribe();
    // Roda uma vez, ao abrir: o fetchUserRole muda a cada render, mas só lê
    // um ref e o supabase — não precisa recriar a escuta da sessão.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Um único agendador de recarga.
     Antes, cada mutação chamava fetchDatabase() na hora E o realtime chamava
     outra 300 ms depois, pelo MESMO evento: duas recargas completas (6 selects
     + assinatura de todas as fotos) por arraste, por clique de status, por
     checkbox. Agora todo mundo agenda no mesmo temporizador e os dois pedidos
     viram um. O atraso é imperceptível e as telas que precisam de resposta
     imediata já fazem atualização otimista. */
  const fetchTimerRef = useRef(null);
  const contadorTmpRef = useRef(0);
  /* Recarga por tabela: quem mexeu só em faltas não precisa baixar de novo as
     13 tabelas (com todo o histórico de programações). agendarFetch() sem
     nada continua sendo a recarga completa; agendarFetch(['faltas']) recarrega
     só aquela. Pedidos próximos se juntam no mesmo temporizador — se algum
     deles pediu tudo, vai tudo. */
  /* Com o tempo real ligado, uma gravação NÃO recarrega as tabelas que ele
     acompanha — o aviso do banco já traz a linha nova. Só as que ele não
     acompanha (contratantes e contratos) são buscadas, e são pequenas. Com o
     tempo real fora do ar, volta o jeito seguro: recarregar.
     `completa: true` força a carga inteira (ex.: reconexão do tempo real). */
  const pendentesRef = useRef(new Set());
  function agendarFetch(tabelas, { completa = false } = {}) {
    const pend = pendentesRef.current;
    const cobertas = tempoRealOkRef.current ? tempoRealTabelasRef.current : new Set();
    if (completa || (!tempoRealOkRef.current && !tabelas)) {
      pend.add('*');
    } else if (!tabelas) {
      if (!cobertas.has('colaboradores')) pend.add('*');
      Object.keys(TABELA_PARA_CHAVE).forEach((t) => { if (!cobertas.has(t)) pend.add(t); });
    } else {
      tabelas.forEach((t) => {
        if (cobertas.has(t)) return;
        if (!TABELA_PARA_CHAVE[t]) pend.add('*');
        else pend.add(t);
      });
    }
    if (!pend.size) return;
    if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current);
    fetchTimerRef.current = setTimeout(() => {
      fetchTimerRef.current = null;
      const lista = [...pendentesRef.current];
      pendentesRef.current = new Set();
      if (lista.includes('*')) fetchDatabaseRef.current();
      else fetchTabelasRef.current(lista);
    }, 250);
  }

  async function fetchTabelas(tabelas, tentativa = 0) {
    const minhaVez = ++fetchSeqRef.current;
    const t0 = performance.now();
    const res = await Promise.all(tabelas.map((t) => buscarTudo(supabase, t)));
    res.forEach((r, i) => { if (r?.error) console.error(`Erro ao carregar ${tabelas[i]}:`, r.error.message); });
    if (minhaVez !== fetchSeqRef.current) {
      // Algo mais novo aconteceu no meio (outra busca ou um clique otimista).
      // Tenta de novo estas mesmas tabelas; se insistir, faz a completa.
      if (tentativa < 2) setTimeout(() => fetchTabelasRef.current(tabelas, tentativa + 1), 250);
      else agendarFetchRef.current(null, { completa: true });
      return;
    }
    // Falhou: a tela fica como está e a carga completa tenta de novo (com aviso).
    if (res.some((r) => r?.error)) { agendarFetchRef.current(null, { completa: true }); return; }
    console.info(`[Incovia] recarregou ${tabelas.join(', ')} em ${Math.round(performance.now() - t0)} ms`);
    const brutas = reaplicarEventos(Object.fromEntries(tabelas.map((t, i) => [t, res[i].data || []])), t0);
    setDb((atual) => {
      const novo = { ...atual };
      tabelas.forEach((t) => { novo[TABELA_PARA_CHAVE[t]] = brutas[t]; });
      return normalizeDb(novo);
    });
  }
  const fetchTabelasRef = useRef(fetchTabelas);
  fetchTabelasRef.current = fetchTabelas;
  const agendarFetchRef = useRef(agendarFetch);
  agendarFetchRef.current = agendarFetch;

  // Tempo real: escuta só as tabelas que interessam e encaixa a linha que
  // mudou direto na tela (sem baixar a tabela de novo).
  const userId = session?.user?.id;

  function aoEventoTempoReal(tabela, payload) {
    if (!eventoAplicavel(payload)) {
      agendarFetchRef.current([tabela], { completa: tabela === 'colaboradores' });
      return;
    }
    const agora = performance.now();
    eventosRef.current = eventosRef.current.filter((e) => agora - e.quando < 60000);
    eventosRef.current.push({ quando: agora, tabela, payload });

    const chave = tabela === 'colaboradores' ? 'colaboradores' : TABELA_PARA_CHAVE[tabela];
    if (!chave) return;
    setDb((atual) => normalizeDb({
      ...atual,
      [chave]: aplicarEvento(atual[chave], payload, tabela === 'colaboradores' ? manterFoto : null),
    }));

    // Colaborador com foto nova: assina só ela.
    const caminho = tabela === 'colaboradores' ? payload.new?.foto_path : null;
    if (caminho) {
      assinarFotos([caminho]).then((novas) => {
        if (!novas[caminho]) return;
        setDb((atual) => ({
          ...atual,
          colaboradores: atual.colaboradores.map((c) => (
            c.foto_path === caminho && !c.fotoUrl ? { ...c, fotoUrl: novas[caminho] } : c
          )),
        }));
      });
    }
  }
  const aoEventoRef = useRef(aoEventoTempoReal);
  aoEventoRef.current = aoEventoTempoReal;

  /* Parâmetros: duas tabelas pequenas, buscadas à parte da carga do dia —
     sem o 28 rodado elas não existem, e isso não pode derrubar a carga. */
  async function carregarParametros() {
    const [a, b] = await Promise.all([
      supabase.from('parametros_itens').select('*'),
      supabase.from('parametros_regras').select('*'),
    ]);
    const erro = a.error || b.error;
    if (erro) {
      definirParametros(null);
      const semTabela = /PGRST205|42P01|does not exist|schema cache/i.test(`${erro.code} ${erro.message}`);
      setParametros({ status: semTabela ? 'sem-tabela' : 'erro', itens: [], regras: [] });
      return;
    }
    definirParametros({ itens: a.data || [], regras: b.data || [] });
    setParametros({ status: 'ok', itens: a.data || [], regras: b.data || [] });
  }
  const carregarParametrosRef = useRef(carregarParametros);
  carregarParametrosRef.current = carregarParametros;
  useEffect(() => {
    if (!userId) return undefined;
    carregarParametrosRef.current();
    // Canal próprio: se as tabelas não existirem, o canal das outras não sofre.
    const canal = supabase.channel('mudancas-parametros');
    ['parametros_itens', 'parametros_regras'].forEach((table) => {
      canal.on('postgres_changes', { event: '*', schema: 'public', table }, () => carregarParametrosRef.current());
    });
    canal.subscribe();
    return () => { supabase.removeChannel(canal); };
  }, [userId]);

  /* "+ Nova função" direto no cadastro do colaborador (só admin). */
  async function criarFuncaoRapida(nome, setor) {
    const valor = String(nome || '').trim();
    if (!valor) return null;
    const lista = itensDe('funcao', { inativos: true });
    const ja = lista.find((x) => x.valor.toLowerCase() === valor.toLowerCase());
    if (ja) return ja.valor;
    const ordem = Math.max(0, ...lista.map((x) => x.ordem || 0)) + 10;
    const res = await supabase.from('parametros_itens')
      .insert([{ lista: 'funcao', valor, ordem, dados: { setor } }]).select();
    if (res.error) { reportarErro('Erro ao criar a função', res.error); return null; }
    await carregarParametros();
    notificar({ mensagem: `Função "${valor}" criada. Ajuste as marcações em Parâmetros, se precisar.`, variante: 'sucesso' });
    return valor;
  }

  useEffect(() => {
    if (!userId) return undefined;
    fetchDatabaseRef.current();

    let jaConectou = false;
    const canal = supabase.channel('mudancas-incovia');
    ['colaboradores', 'veiculos', 'programacoes', 'faltas', 'ferias', 'colaboradores_status_historico', 'patio', 'perfis', 'grupos_integracao', 'grupos_integracao_contratos', 'integracoes'].forEach((table) => {
      canal.on('postgres_changes', { event: '*', schema: 'public', table }, (payload) => aoEventoRef.current(table, payload));
    });
    canal.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        const voltou = jaConectou && !tempoRealOkRef.current;
        tempoRealOkRef.current = true;
        // Reconectou depois de cair: o que mudou nesse meio-tempo não chegou
        // como aviso — uma carga completa (1 pedido) põe tudo em dia.
        if (voltou) agendarFetchRef.current(null, { completa: true });
        jaConectou = true;
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
        tempoRealOkRef.current = false;
      }
    });

    // Rede de segurança: voltou para a aba depois de 3 min fora, confere tudo.
    const aoVoltar = () => {
      if (document.visibilityState === 'visible' && Date.now() - ultimaCargaRef.current > 180000) {
        agendarFetchRef.current(null, { completa: true });
      }
    };
    document.addEventListener('visibilitychange', aoVoltar);

    return () => {
      document.removeEventListener('visibilitychange', aoVoltar);
      tempoRealOkRef.current = false;
      supabase.removeChannel(canal);
    };
  }, [userId]);

  /* Só admin carrega documentos, e só depois que o cargo chegou — antes disso
     a consulta voltaria vazia por policy e a tela mentiria dizendo "tudo em
     dia". Um painel de prazos que erra para menos é pior do que não existir. */
  const ehAdmin = userRole === 'admin';
  /* RH (22-cargo-rh.sql): vê tudo o que o editor vê, mais documentos,
     atestados e férias de todos; edita só documentos, atestados, férias e o
     cadastro/faltas de quem é de fora do trecho. O banco garante isso; aqui é
     só a tela não oferecer o que o banco vai recusar. */
  const ehRH = userRole === 'rh';
  const podeDocs = ehAdmin || ehRH;
  const vePainel = ehAdmin || userRole === 'editor' || ehRH;
  const podeDocsRef = useRef(false);
  podeDocsRef.current = podeDocs;
  const fetchDocumentosRef = useRef(fetchDocumentos);
  fetchDocumentosRef.current = fetchDocumentos;
  useEffect(() => {
    if (!userId || !podeDocs) return;
    // A carga única já traz os documentos; enquanto ela não respondeu, quem
    // decide é ela (fetchDatabase busca à parte se a função não existir).
    if (cargaRpcRef.current === 'desconhecido') return;
    if (cargaRpcRef.current === 'ok' && docsNaCargaRef.current) return;
    fetchDocumentosRef.current();
  }, [userId, podeDocs]);

  /* ------------------------------------------------------------------------
     Registrar / apagar um documento na conferência
     ------------------------------------------------------------------------
     Escrita otimista, como no quadro: na Importação em massa o teclado vai mais
     rápido que a rede, e esperar o banco a cada tecla transformaria a tarefa de
     uma tarde numa tarde inteira. Se o banco recusar, a linha volta ao que era
     e a tela avisa — em vez de mostrar um "tem" que não existe.
     ------------------------------------------------------------------------ */
  async function salvarDocumento({ colaborador, tipo, valido_ate, existente }) {
    const antes = docs.documentos;

    if (existente) {
      setDocs((d) => ({ ...d,
        documentos: d.documentos.map((x) => (x.id === existente.id ? { ...x, valido_ate } : x)) }));
      const res = await supabase.from('documentos')
        .update({ valido_ate }).eq('id', existente.id).select();
      if (res.error || !res.data?.length) {
        setDocs((d) => ({ ...d, documentos: antes }));
        console.error('Documentos:', res.error?.message);
        return false;
      }
      agendarFetchDocs();
      return true;
    }

    const tmp = `tmp-${Date.now()}`;
    const linha = {
      colaboradorId: colaborador.id,
      tipo_id: tipo.id,
      categoria: tipo.categoria,
      titulo: tipo.nome,
      valido_ate,
      repetivel: false,
    };
    setDocs((d) => ({ ...d, documentos: [...d.documentos, { ...linha, id: tmp }] }));
    const res = await supabase.from('documentos').insert([linha]).select();
    if (res.error || !res.data?.length) {
      setDocs((d) => ({ ...d, documentos: antes }));
      console.error('Documentos:', res.error?.message);
      return false;
    }
    setDocs((d) => ({ ...d,
      documentos: d.documentos.map((x) => (x.id === tmp ? res.data[0] : x)) }));
    registrarAcesso(res.data[0].id, colaborador.id, 'enviou');
    agendarFetchDocs();
    return true;
  }

  /* ------------------------------------------------------------------------
     Concessionárias e contratos
     ------------------------------------------------------------------------ */
  async function salvarConcessionaria(dados) {
    const payload = {
      sigla: dados.sigla, nome: dados.nome, cnpj: dados.cnpj || null,
      contato_nome: dados.contato_nome || null,
      contato_email: dados.contato_email || null,
      contato_telefone: dados.contato_telefone || null,
      cor: dados.cor || '#FFC72C',
    };
    const res = dados.id
      ? await supabase.from('concessionarias').update(payload).eq('id', dados.id).select()
      : await supabase.from('concessionarias').insert([payload]).select();
    if (res.error || !res.data?.length) {
      console.error('Concessionárias:', res.error?.message);
      return false;
    }
    await fetchDatabase();
    return true;
  }

  async function salvarContrato(dados) {
    const payload = {
      concessionaria_id: dados.concessionaria_id,
      numero: dados.numero, objeto: dados.objeto || null, trecho: dados.trecho || null,
      inicio: dados.inicio, fim: dados.fim, ativo: Boolean(dados.ativo),
    };
    const res = dados.id
      ? await supabase.from('contratos').update(payload).eq('id', dados.id).select()
      : await supabase.from('contratos').insert([payload]).select();
    if (res.error || !res.data?.length) {
      console.error('Contratos:', res.error?.message);
      return false;
    }
    if (payload.ativo) await ligarProgramacoesSemContrato(res.data[0]);
    await fetchDatabase();
    return true;
  }

  /* Contrato novo não "pega" sozinho as obras que já existiam: elas foram
     gravadas sem contrato (não havia nenhum) e continuavam assim — o
     contratante aparecia, o contrato não. Aqui, ao salvar um contrato ativo,
     oferece ligar as programações daquele contratante que estão SEM contrato
     (dentro do período do contrato, se ele tiver início/fim). Programação que
     já tem contrato nunca é mexida. */
  async function ligarProgramacoesSemContrato(contrato, recemLigadas = []) {
    // recemLigadas: ids que acabaram de ganhar este contratante no servidor
    // (vincularTexto) e ainda aparecem sem ele no estado local.
    const alvo = db.programacoes.filter((p) => (
      (p.concessionaria_id === contrato.concessionaria_id || recemLigadas.includes(p.id))
      && !p.contrato_id
      && (!contrato.inicio || p.data >= contrato.inicio)
      && (!contrato.fim || p.data <= contrato.fim)
    ));
    if (!alvo.length) return;
    const sigla = db.concessionarias.find((c) => c.id === contrato.concessionaria_id)?.sigla || 'este contratante';
    const ok = await confirmar({
      titulo: `Ligar ${alvo.length} programação(ões) a ${contrato.numero}?`,
      mensagem: `${alvo.length === 1 ? 'Existe 1 programação' : `Existem ${alvo.length} programações`} de ${sigla} `
        + `sem contrato${contrato.inicio || contrato.fim ? ' dentro do período deste contrato' : ''}. `
        + 'Ligar todas a ele? As que já têm contrato não mudam.',
      textoConfirmar: 'Ligar',
      textoCancelar: 'Agora não',
      variante: 'atencao',
    });
    if (!ok) return;
    // Filtro no servidor em vez de uma lista de ids: com centenas de obras a
    // lista estouraria o tamanho da URL.
    let q = supabase.from('programacoes')
      .update({ contrato_id: contrato.id })
      .eq('concessionaria_id', contrato.concessionaria_id)
      .is('contrato_id', null);
    if (contrato.inicio) q = q.gte('data', contrato.inicio);
    if (contrato.fim) q = q.lte('data', contrato.fim);
    const r = await q;
    if (r.error) {
      console.error('Ligar contrato:', r.error.message);
      notificar({ titulo: 'Não consegui ligar as programações', mensagem: 'O contrato foi salvo; tente de novo editando-o.', variante: 'erro' });
      return;
    }
    notificar({ titulo: `${alvo.length} programação(ões) ligadas a ${contrato.numero}` });
  }

  /* Excluir contrato NÃO apaga obra nenhuma: a chave estrangeira é
     'on delete set null'. Mas a programação perde a referência, então o aviso
     precisa dizer quantas — quem apaga um contrato com 40 obras merece saber
     disso antes, não depois. */
  async function excluirContratos(alvos, obrasPorContrato = {}) {
    if (!alvos?.length) return false;
    const nObras = alvos.reduce((s, k) => s + (obrasPorContrato[k.id] || 0), 0);
    const nomes = alvos.map((k) => k.numero).join(', ');
    const aviso = nObras > 0
      ? `${nObras} programação(ões) vão ficar sem contrato — o nome do contratante continua registrado nelas.`
      : '';
    if (!(await confirmar({ titulo: `Excluir ${nomes}?`, mensagem: aviso, textoConfirmar: 'Excluir' }))) return false;
    const res = await supabase.from('contratos').delete().in('id', alvos.map((k) => k.id)).select();
    if (res.error) { console.error('Contratos:', res.error.message); return false; }
    await fetchDatabase();
    return true;
  }

  /* Excluir contratante é mais perigoso e por isso é mais chato: o banco tem
     'on delete restrict' nos contratos, então uma empresa com contrato não sai
     — e é bom que não saia. O erro do Postgres não diria isso de forma
     legível, então a checagem acontece aqui, com o nome do que está segurando. */
  async function excluirConcessionarias(alvos) {
    if (!alvos?.length) return false;

    const presos = alvos.filter((c) => db.contratos.some((k) => k.concessionaria_id === c.id));
    if (presos.length) {
      notificar({
        titulo: 'Ainda tem contrato cadastrado',
        mensagem: `${presos.map((c) => c.sigla).join(', ')} ainda tem contrato cadastrado.\n`
          + 'Apague os contratos antes, ou use "Juntar" para passar tudo para outro contratante.',
        variante: 'atencao',
      });
      return false;
    }

    const nObras = alvos.reduce(
      (s, c) => s + db.programacoes.filter((p) => p.concessionaria_id === c.id).length, 0
    );
    const aviso = nObras > 0
      ? `${nObras} programação(ões) vão ficar sem contratante ligado — o nome continua escrito nelas.`
      : '';
    if (!(await confirmar({
      titulo: `Excluir ${alvos.map((c) => c.sigla).join(', ')}?`, mensagem: aviso, textoConfirmar: 'Excluir',
    }))) return false;

    const res = await supabase.from('concessionarias')
      .delete().in('id', alvos.map((c) => c.id)).select();
    if (res.error) { console.error('Contratantes:', res.error.message); return false; }
    await fetchDatabase();
    return true;
  }

  /* Juntar duas concessionárias que são a mesma empresa escrita de dois jeitos.
     A ordem importa: primeiro as programações e os contratos mudam de dono,
     e só depois a duplicata é apagada. Ao contrário, a FK 'on delete restrict'
     dos contratos barraria — ou, pior, as obras ficariam sem ninguém. */
  /* Juntar N contratantes num só. Vem da seleção: com três grafias da mesma
     empresa, juntar de dois em dois faria a mesma operação duas vezes.

     A ordem importa e é a mesma de antes: primeiro as obras e os contratos
     mudam de dono, e SÓ DEPOIS as duplicatas são apagadas. Ao contrário, o
     'on delete restrict' dos contratos barraria a exclusão — ou, num banco mais
     frouxo, as obras ficariam sem ninguém. */
  async function juntarConcessionarias(origens, destino) {
    const lista = [].concat(origens || []).filter((c) => c && c.id !== destino?.id);
    if (!lista.length || !destino) return false;

    const ids = lista.map((c) => c.id);
    const nObras = db.programacoes.filter((p) => ids.includes(p.concessionaria_id)).length;
    const nCtr = db.contratos.filter((k) => ids.includes(k.concessionaria_id)).length;

    if (!(await confirmar({
      titulo: `Juntar ${lista.map((c) => c.sigla).join(', ')} em "${destino.sigla}"?`,
      mensagem: `${nObras} programação(ões) e ${nCtr} contrato(s) passam para ${destino.sigla}, `
        + `e ${lista.length === 1 ? 'o outro cadastro é apagado' : 'os outros cadastros são apagados'}.`,
      textoConfirmar: 'Juntar',
    }))) return false;

    const p1 = await supabase.from('programacoes')
      .update({ concessionaria_id: destino.id, contratante: destino.sigla })
      .in('concessionaria_id', ids);
    const p2 = await supabase.from('contratos')
      .update({ concessionaria_id: destino.id }).in('concessionaria_id', ids);
    if (p1.error || p2.error) {
      console.error('Juntar:', p1.error?.message || p2.error?.message);
      await fetchDatabase();
      return false;
    }

    const del = await supabase.from('concessionarias').delete().in('id', ids);
    if (del.error) console.error('Juntar:', del.error.message);
    await fetchDatabase();
    return true;
  }


  /* Ligar um texto antigo ("Motiva") a uma concessionária, de uma vez em todas
     as programações onde ele aparece. */
  async function vincularTexto(solto, concessionariaId) {
    const conc = db.concessionarias.find((c) => c.id === concessionariaId);
    if (!conc) return false;
    const ids = db.programacoes
      .filter((p) => !p.concessionaria_id
        && String(p.contratante || '').trim().toUpperCase() === solto.chave)
      .map((p) => p.id);
    if (!ids.length) return false;
    const res = await supabase.from('programacoes')
      .update({ concessionaria_id: conc.id, contratante: conc.sigla }).in('id', ids);
    if (res.error) { console.error('Vincular:', res.error.message); return false; }
    // Já tem contrato vigente? Oferece ligar essas obras a ele também.
    const vig = contratosVigentes(db.contratos, conc.id);
    if (vig.length === 1) await ligarProgramacoesSemContrato(vig[0], ids);
    await fetchDatabase();
    return true;
  }

  /* ------------------------------------------------------------------------
     Integrações — mesmo update otimista do quadro (ver gravarCampos): a tela
     muda na hora e o servidor confirma depois, em vez de travar esperando um
     fetchDatabase() inteiro (13 selects) pra cada arraste. Era esse o delay
     chato — a lógica em si já estava certa, só a espera era desnecessária.
     ------------------------------------------------------------------------ */
  /* Arrastou do banco pra dentro de um card: grava uma linha nova ligada ao
     contrato OU ao grupo (nunca aos dois — é o que o card representa). */
  async function integrarColaborador(colaboradorId, unidade, viaContratoId = null) {
    const payload = {
      colaborador_id: colaboradorId,
      contrato_id: unidade.tipo === 'contrato' ? unidade.id : null,
      grupo_id: unidade.tipo === 'grupo' ? unidade.id : null,
      validade: validadePadrao(),
      // Grupo com várias empresas: por qual delas a pessoa foi integrada.
      ...(unidade.tipo === 'grupo' && viaContratoId ? { via_contrato_id: viaContratoId } : {}),
    };
    const anterior = db.integracoes;
    const idProvisorio = `tmp-${Date.now()}`;
    avancarVersaoEstado();
    setDb((atual) => ({
      ...atual,
      integracoes: [
        ...atual.integracoes,
        { ...payload, id: idProvisorio, data_integracao: today(), observacao: null },
      ],
    }));

    let res = await supabase.from('integracoes').insert([payload]).select();
    if (res.error && semColunaVia(res.error) && payload.via_contrato_id) {
      // Banco ainda sem o 19-integracao-empresa.sql: integra mesmo assim, sem a empresa.
      avisarSqlVia();
      const semVia = { ...payload };
      delete semVia.via_contrato_id;
      res = await supabase.from('integracoes').insert([semVia]).select();
    }
    if (res.error || !res.data?.length) {
      avancarVersaoEstado();
      setDb((atual) => ({ ...atual, integracoes: anterior }));
      reportarErro('Integrações', res.error);
      return false;
    }
    /* Mesmo cuidado do inserirOtimista(): troca a linha provisória pela linha
       real (com o id que o banco gerou) assim que a resposta chega. Sem isto,
       um duplo clique pra remover ANTES desse retorno mandava um DELETE
       filtrando pelo id "tmp-..." — que não existe no banco. O delete não
       dava erro (só não achava nada pra apagar), então a tela achava que
       tinha funcionado; a pessoa sumia na hora mas a linha de verdade
       continuava lá, e reaparecia no fetch seguinte. Era o "sai, volta, dai
       sai de vez" que você viu. */
    const real = res.data[0];
    avancarVersaoEstado();
    setDb((atual) => ({
      ...atual,
      integracoes: atual.integracoes.map((i) => (i.id === idProvisorio ? real : i)),
    }));
    agendarFetch();
    return true;
  }

  /* Duplo clique no card: tira a pessoa dali. Não pede confirmação de
     propósito — é o mesmo tipo de ação que tirar alguém de uma equipe do dia,
     não uma exclusão de cadastro. */
  async function removerIntegracao(integ) {
    const anterior = db.integracoes;
    avancarVersaoEstado();
    setDb((atual) => ({ ...atual, integracoes: atual.integracoes.filter((i) => i.id !== integ.id) }));

    const res = await supabase.from('integracoes').delete().eq('id', integ.id).select();
    if (res.error || !res.data?.length) {
      // !res.data?.length sem erro = nenhuma linha com esse id (ex.: RLS
      // barrou, ou é a mesma corrida de id provisório que integrarColaborador
      // agora evita) — sem checar isso, a tela achava que tinha apagado e a
      // pessoa reaparecia sozinha no fetch seguinte.
      avancarVersaoEstado();
      setDb((atual) => ({ ...atual, integracoes: anterior }));
      if (res.error) reportarErro('Integrações', res.error); else semPermissao('remover esta integração');
      return false;
    }
    agendarFetch(['integracoes']);
    return true;
  }

  async function salvarValidadeIntegracao(integ, novaValidadeIso) {
    const anterior = db.integracoes;
    /* O banco exige validade >= data da integração (16-integracoes.sql), e a
       data da integração nasce como o dia do cadastro. Então uma validade que
       JÁ VENCEU (cadastrada de propósito, pra gerar o alerta) era recusada.
       Se a validade nova é anterior à data da integração, a data da
       integração recua junto: se já venceu, a integração foi feita antes. */
    const dataIntegracao = integ.data_integracao || today();
    const patch = novaValidadeIso < dataIntegracao
      ? { validade: novaValidadeIso, data_integracao: novaValidadeIso }
      : { validade: novaValidadeIso };
    avancarVersaoEstado();
    setDb((atual) => ({
      ...atual,
      integracoes: atual.integracoes.map((i) => (
        i.id === integ.id ? { ...i, ...patch } : i
      )),
    }));

    const res = await supabase.from('integracoes')
      .update(patch).eq('id', integ.id).select();
    if (res.error || !res.data?.length) {
      avancarVersaoEstado();
      setDb((atual) => ({ ...atual, integracoes: anterior }));
      if (res.error) reportarErro('Integrações', res.error); else semPermissao('editar esta validade');
      return false;
    }
    agendarFetch(['integracoes']);
    return true;
  }

  /* Junta N contratos soltos num grupo novo. Quem já estava integrado em
     qualquer um deles entra no grupo com a validade mais longa entre os
     contratos juntados — ninguém perde tempo de integração por causa de como
     o cadastro estava organizado antes. As linhas antigas, ligadas aos
     contratos, saem: a partir daqui a integração é do grupo.

     Ação de admin, rara — não precisa de update otimista antes do primeiro
     insert (o id do grupo só existe depois que o servidor responde), mas
     aplica o resultado direto ao voltar, em vez de disparar outro
     fetchDatabase() inteiro por cima do que já teve que esperar. */
  /* Grupo dividido por empresa: arrastou de novo uma pessoa que já estava
     no grupo para a seção de OUTRA empresa — só troca a marca. */
  async function mudarEmpresaIntegracao(integ, viaContratoId) {
    const anterior = db.integracoes;
    avancarVersaoEstado();
    setDb((atual) => ({
      ...atual,
      integracoes: atual.integracoes.map((i) => (i.id === integ.id ? { ...i, via_contrato_id: viaContratoId } : i)),
    }));
    const res = await supabase.from('integracoes')
      .update({ via_contrato_id: viaContratoId }).eq('id', integ.id).select();
    if (res.error || !res.data?.length) {
      avancarVersaoEstado();
      setDb((atual) => ({ ...atual, integracoes: anterior }));
      if (res.error && semColunaVia(res.error)) avisarSqlVia();
      else if (res.error) reportarErro('Integrações', res.error);
      else semPermissao('alterar esta integração');
      return false;
    }
    agendarFetch(['integracoes']);
    return true;
  }

  async function criarGrupoIntegracao(nome, contratoIds) {
    const gRes = await supabase.from('grupos_integracao').insert([{ nome }]).select();
    if (gRes.error || !gRes.data?.length) { reportarErro('Integrações', gRes.error); return false; }
    const grupo = gRes.data[0];

    const vinculosPayload = contratoIds.map((contrato_id) => ({ grupo_id: grupo.id, contrato_id }));
    const vRes = await supabase.from('grupos_integracao_contratos').insert(vinculosPayload).select();
    if (vRes.error) {
      reportarErro('Integrações', vRes.error);
      await supabase.from('grupos_integracao').delete().eq('id', grupo.id);
      return false;
    }

    const integradosAntigos = db.integracoes.filter((i) => contratoIds.includes(i.contrato_id));
    const mesclados = mesclarIntegrados([integradosAntigos]);
    let novasLinhas = [];
    if (mesclados.length) {
      // Cada pessoa leva junto a empresa (contrato) pela qual estava integrada.
      const upsertPayload = mesclados.map((i) => ({
        colaborador_id: i.colaborador_id, grupo_id: grupo.id,
        data_integracao: i.data_integracao, validade: i.validade, observacao: i.observacao || null,
        via_contrato_id: i.contrato_id || i.via_contrato_id || null,
      }));
      let uRes = await supabase.from('integracoes')
        .upsert(upsertPayload, { onConflict: 'colaborador_id,grupo_id' }).select();
      if (uRes.error && semColunaVia(uRes.error)) {
        avisarSqlVia();
        uRes = await supabase.from('integracoes')
          .upsert(upsertPayload.map((r) => { const c = { ...r }; delete c.via_contrato_id; return c; }), { onConflict: 'colaborador_id,grupo_id' })
          .select();
      }
      if (uRes.error) { reportarErro('Integrações', uRes.error); await fetchDatabase(); return false; }
      novasLinhas = uRes.data?.length ? uRes.data : upsertPayload;

      const dRes = await supabase.from('integracoes').delete().in('contrato_id', contratoIds);
      if (dRes.error) { reportarErro('Integrações', dRes.error); await fetchDatabase(); return false; }
    }

    avancarVersaoEstado();
    setDb((atual) => ({
      ...atual,
      gruposIntegracao: [...atual.gruposIntegracao, grupo],
      gruposIntegracaoContratos: [...atual.gruposIntegracaoContratos, ...(vRes.data?.length ? vRes.data : vinculosPayload)],
      integracoes: [
        ...atual.integracoes.filter((i) => !contratoIds.includes(i.contrato_id)),
        ...novasLinhas,
      ],
    }));
    agendarFetch();
    return true;
  }

  /* Desfaz um grupo: cada contrato volta a ser solto, e quem estava integrado
     no grupo continua integrado em TODOS os contratos que saíram dele — copia
     a mesma validade pra cada um, em vez de escolher um e deixar o resto sem
     nada. Mesmo raciocínio de criarGrupoIntegracao: aplica o resultado ao
     voltar, sem outro fetchDatabase() inteiro por cima. */
  async function desfazerGrupoIntegracao(unidade) {
    if (!(await confirmar({
      titulo: `Desfazer o grupo "${unidade.titulo}"?`,
      mensagem: 'Os contratos voltam a ser soltos. Cada pessoa volta para o contrato da empresa pela qual foi '
        + 'integrada. Quem estava sem empresa marcada fica integrado em todos.',
      textoConfirmar: 'Desfazer',
    }))) return false;

    const contratoIds = unidade.contratos.map((k) => k.id);
    let copias = [];
    if (unidade.integrados.length && contratoIds.length) {
      /* Cada pessoa volta SÓ para o contrato da empresa pela qual foi integrada
         (via_contrato_id). Antes todo mundo era copiado para todos os
         contratos do grupo — quem foi integrado pela GARCIA aparecia também
         na FIRCON depois de desfazer. Só quem não tem empresa marcada (grupo
         antigo) continua indo para todos, porque não dá pra saber qual era. */
      const copiasPayload = unidade.integrados.flatMap((i) => {
        const destinos = contratoIds.includes(i.via_contrato_id) ? [i.via_contrato_id] : contratoIds;
        return destinos.map((contrato_id) => ({
          colaborador_id: i.colaborador_id, contrato_id,
          data_integracao: i.data_integracao, validade: i.validade, observacao: i.observacao || null,
        }));
      });
      const uRes = await supabase.from('integracoes')
        .upsert(copiasPayload, { onConflict: 'colaborador_id,contrato_id' }).select();
      if (uRes.error) { reportarErro('Integrações', uRes.error); return false; }
      copias = uRes.data?.length ? uRes.data : copiasPayload;
    }

    const dRes = await supabase.from('grupos_integracao').delete().eq('id', unidade.id);
    if (dRes.error) { reportarErro('Integrações', dRes.error); await fetchDatabase(); return false; }

    avancarVersaoEstado();
    setDb((atual) => ({
      ...atual,
      gruposIntegracao: atual.gruposIntegracao.filter((g) => g.id !== unidade.id),
      gruposIntegracaoContratos: atual.gruposIntegracaoContratos.filter((v) => v.grupo_id !== unidade.id),
      integracoes: [
        ...atual.integracoes.filter((i) => i.grupo_id !== unidade.id),
        ...copias,
      ],
    }));
    agendarFetch();
    return true;
  }

  /* Corrigir a data de um documento já registrado. Separado do salvarDocumento
     porque aqui a linha sempre existe: é edição, não conferência. */
  async function salvarValidade(doc, valido_ate) {
    const antes = docs.documentos;
    setDocs((d) => ({ ...d,
      documentos: d.documentos.map((x) => (x.id === doc.id ? { ...x, valido_ate } : x)) }));
    const res = await supabase.from('documentos')
      .update({ valido_ate }).eq('id', doc.id).select();
    if (res.error || !res.data?.length) {
      setDocs((d) => ({ ...d, documentos: antes }));
      console.error('Documentos:', res.error?.message);
      return false;
    }
    agendarFetchDocs();
    return true;
  }

  async function removerDocumento(doc) {
    // Um registro sem arquivo é só uma anotação: apagar é corrigir a
    // conferência. Com PDF anexado é outra coisa, e aí a pessoa confirma.
    if (doc.caminho && !(await confirmar({
      titulo: 'Apagar registro?',
      mensagem: 'Este documento tem um PDF anexado. Apagar o registro deixa o arquivo sem referência.',
      textoConfirmar: 'Apagar',
    }))) return false;

    const antes = docs.documentos;
    setDocs((d) => ({ ...d, documentos: d.documentos.filter((x) => x.id !== doc.id) }));
    const res = await supabase.from('documentos').delete().eq('id', doc.id).select();
    if (res.error || !res.data?.length) {
      setDocs((d) => ({ ...d, documentos: antes }));
      console.error('Documentos:', res.error?.message);
      return false;
    }
    registrarAcesso(null, doc.colaboradorId, 'apagou');
    agendarFetchDocs();
    return true;
  }

  /* O rastro de acesso é obrigação de LGPD, não funcionalidade da tela: se
     falhar, não pode derrubar a marcação que o usuário acabou de fazer. Por
     isso vai solto, com o erro só no console. */
  function registrarAcesso(documentoId, colaboradorId, acao) {
    // 'quem' é obrigatório: a policy do 07 exige quem = auth.uid(), para
    // ninguém escrever rastro em nome de outro. Sem este campo o insert é
    // recusado e o log simplesmente não acontece.
    supabase.from('documentos_acessos')
      .insert([{
        documento_id: documentoId, colaborador_id: colaboradorId, acao,
        quem: session?.user?.id || null,
      }])
      .then((r) => { if (r.error) console.error('Auditoria:', r.error.message); });
  }

  /* A view de pendências só muda de verdade quando a rajada de marcações para.
     Recalcular pessoa × tipo a cada tecla seria pagar caro por um número que
     ninguém está olhando naquele instante. */
  const timerDocsRef = useRef(null);
  function agendarFetchDocs() {
    if (timerDocsRef.current) clearTimeout(timerDocsRef.current);
    timerDocsRef.current = setTimeout(() => {
      timerDocsRef.current = null;
      fetchDocumentosRef.current();
    }, 1200);
  }

  const maps = useMemo(() => ({
      colaboradores: Object.fromEntries(db.colaboradores.map((x) => [x.id, x])),
      veiculos: Object.fromEntries(db.veiculos.map((x) => [x.id, x])),
  }), [db.colaboradores, db.veiculos]);

  // Só o pessoal do trecho (e as faltas/pátio/férias deles): é o que a
  // Programação, o Calendário, as Integrações, os Relatórios e os exports da
  // programação enxergam. Escritório, oficina etc. ficam só no cadastro e
  // em Documentos (lib/setor.js).
  // parametros nas dependências: mudar "entra na programação" de um setor
  // muda quem é do trecho.
  const dbTrecho = useMemo(() => soTrecho(db), [db, parametros]); // eslint-disable-line react-hooks/exhaustive-deps

  // Primeira escala/falta/pátio de cada pessoa — decide quem estava na
  // empresa nos dias que o histórico de status não cobre (lib/dia.js).
  const primeiraAtividade = useMemo(
    () => primeirasAtividades(db),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [db.programacoes, db.faltas, db.patio],
  );

  const programacoesDoDia = useMemo(() =>
      db.programacoes
        .filter((p) => p.data === selectedDate)
        .sort((a, b) => (a.tipoEquipe || '').localeCompare(b.tipoEquipe || '', 'pt-BR')),
    [db.programacoes, selectedDate]
  );

  /* Mesma conta que o quadro usa, vinda de src/lib/dia.js — a fita e a lista
     não podem discordar sobre quantos estão livres. */
  const resumoDia = useMemo(() => derivarDia(dbTrecho, selectedDate), [dbTrecho, selectedDate]);

  /* Seletor de data: quais dias têm programação e quais têm equipe sem baixa
     (bolinhas do calendário). */
  const { diasComProgramacao, diasSemBaixaTodos } = useMemo(() => {
    const hoje = today();
    const com = new Set();
    const sem = new Set();
    for (const p of db.programacoes) {
      if (!p.data) continue;
      com.add(p.data);
      if (p.data < hoje && (p.statusExecucao || 'EXECUTANDO') === 'EXECUTANDO') sem.add(p.data);
    }
    return { diasComProgramacao: com, diasSemBaixaTodos: sem };
  }, [db.programacoes]);

  function irParaDia(iso) {
    setSelectedDate(iso);
  }

  /* Atalhos na Programação: ← → trocam o dia, H volta pra hoje. Não valem
     enquanto se digita num campo nem com uma janela (modal) aberta. */
  useEffect(() => {
    if (page !== 'programacao') return undefined;
    const tecla = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const alvo = e.target;
      if (alvo && (alvo.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(alvo.tagName))) return;
      if (modal || document.querySelector('.dlg-confirmar, .sd-pop, .modal-backdrop, .modal')) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); irParaDia(shiftDate(selectedDate, -1)); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); irParaDia(shiftDate(selectedDate, 1)); }
      else if (e.key === 'h' || e.key === 'H') irParaDia(today());
    };
    window.addEventListener('keydown', tecla);
    return () => window.removeEventListener('keydown', tecla);
  }, [page, selectedDate, modal]); // eslint-disable-line react-hooks/exhaustive-deps
  const nRepetidas = useMemo(
    () => (userRole === 'admin' ? equipesRepetidas(db.programacoes, db.faltas).length : 0),
    [db.programacoes, db.faltas, userRole],
  );

  /* Equipes de dias ANTERIORES que continuam "Em campo": ninguém marcou
     Concluído nem Não realizado. Olha só os últimos dias definidos em Parâmetros (dias_sem_baixa) — o
     histórico mais antigo fica em Relatórios › Status, senão a faixa nasceria
     com um número enorme de coisa velha e ninguém mais olharia pra ela. */
  const semBaixa = useMemo(() => {
    const hoje = today();
    const limite = shiftDate(hoje, -regra('dias_sem_baixa'));
    const porDia = new Map();
    for (const p of db.programacoes) {
      if (!p.data || p.data >= hoje || p.data < limite) continue;
      if ((p.statusExecucao || 'EXECUTANDO') !== 'EXECUTANDO') continue;
      porDia.set(p.data, (porDia.get(p.data) || 0) + 1);
    }
    const dias = [...porDia.entries()].sort((x, y) => y[0].localeCompare(x[0]));
    return { total: dias.reduce((t, [, n]) => t + n, 0), dias };
  }, [db.programacoes]);

  /* Pendências de documento separadas: o app principal (menu, faixa da
     Programação, tela Documentos) fala só do trecho; o /administrativo, só de
     quem é de fora. */
  const colaboradoresFora = useMemo(() => db.colaboradores.filter((c) => !ehTrecho(c)), [db.colaboradores, parametros]); // eslint-disable-line react-hooks/exhaustive-deps
  const idsFora = useMemo(() => new Set(colaboradoresFora.map((c) => c.id)), [colaboradoresFora]);
  const pendenciasTrecho = useMemo(
    () => docs.pendencias.filter((p) => !idsFora.has(p.colaborador_id)),
    [docs.pendencias, idsFora]
  );
  const pendenciasFora = useMemo(
    () => docs.pendencias.filter((p) => idsFora.has(p.colaborador_id)),
    [docs.pendencias, idsFora]
  );

  /* Só o que já é irregular HOJE conta para o selo do menu e para a faixa da
     Programação. "Vence em 30 dias" é assunto da aba Documentos; se entrasse
     aqui, o aviso ficaria aceso o ano inteiro e viraria paisagem. */
  const pendenciasGraves = useMemo(
    () => pendenciasTrecho.filter((p) => p.urgencia <= 2).length,
    [pendenciasTrecho]
  );

  /* Quantas pendências cada pessoa tem — para o menu da ficha e para a faixa
     saber de quem está falando. */
  const pendenciasPorPessoa = useMemo(() => {
    const m = {};
    docs.pendencias.forEach((p) => { m[p.colaborador_id] = (m[p.colaborador_id] || 0) + 1; });
    return m;
  }, [docs.pendencias]);

  const colaboradoresComStats = useMemo(() => {
    const progPorId = new Map(db.programacoes.map((p) => [p.id, p]));
    // Colaboradores e Histórico são do trecho; quem é de fora vive no /administrativo.
    return dbTrecho.colaboradores.map((c) => {
      const escalas = db.programacoes.filter((p) => p.membroIds.includes(c.id));
      const faltas = db.faltas.filter((f) => f.colaboradorId === c.id);
      // Meio período não conta como "uma falta" — vira horas, à parte.
      const inteiras = faltas.filter((f) => !ehParcial(f));
      const minutosParciais = faltas
        .filter(ehParcial)
        .reduce((s, f) => s + (resumoDaFalta(f, progPorId)?.minutosFaltados || 0), 0);
      return {
        ...c,
        escalas: escalas.length,
        faltas: inteiras.length,
        horasParciais: minutosParciais ? duracaoTexto(minutosParciais) : '',
        cidades: new Set(escalas.map((x) => x.cidade)).size,
        ultimaEscala: [...escalas].sort((a, b) => b.data.localeCompare(a.data))[0] || null,
      };
    });
  }, [dbTrecho.colaboradores, db.programacoes, db.faltas]);

  const veiculosComStats = useMemo(() => {
    return db.veiculos.map((v) => {
      const usos = db.programacoes.filter((p) => p.veiculoIds.includes(v.id));
      return {
        ...v,
        usos: usos.length,
        cidades: new Set(usos.map((x) => x.cidade)).size,
        historico: usos,
      };
    });
  }, [db.veiculos, db.programacoes]);

  const filteredColaboradores = colaboradoresComStats.filter((c) => {
    const t = search.toLowerCase();
    return c.nome.toLowerCase().includes(t) || (c.funcao || '').toLowerCase().includes(t);
  });

  /* Só conta como selecionado quem ainda está visível na lista filtrada: se a
     busca esconde alguém, agir sobre ele seria agir às cegas. */
  const colabsMarcados = filteredColaboradores.filter((c) => colabsSel[c.id]);
  const colabsAtivosMarcados = colabsMarcados.filter((c) => c.status === 'ativo');


  const filteredVeiculos = veiculosComStats.filter((v) => {
    const t = search.toLowerCase();
    return v.placa.toLowerCase().includes(t) || v.modelo.toLowerCase().includes(t);
  });

  const veicsMarcados = filteredVeiculos.filter((v) => veicsSel[v.id]);
  const veicsAtivosMarcados = veicsMarcados.filter((v) => !veiculoFora(v));


  const historyItems = colaboradoresComStats.filter((c) => c.nome.toLowerCase().includes(search.toLowerCase()));

  const calendarDays = useMemo(() => {
    return getDaysInMonth(calendarMonth.getFullYear(), calendarMonth.getMonth());
  }, [calendarMonth]);

  useEffect(() => {
    if (window.innerWidth <= 768 && activeDrawer) {
      setTimeout(() => {
        const drawerEl = document.querySelector('.drawer');
        if (drawerEl) {
          const y = drawerEl.getBoundingClientRect().top + window.scrollY - 20;
          window.scrollTo({ top: y, behavior: 'smooth' });
        }
      }, 100);
    }
  }, [activeDrawer]);

  function getDaysInMonth(year, month) {
    const numDays = new Date(year, month + 1, 0).getDate();
    const firstDay = new Date(year, month, 1).getDay();
    const days = [];
    for (let i = 0; i < firstDay; i++) days.push(null); 
    for (let i = 1; i <= numDays; i++) {
      days.push(`${year}-${pad(month + 1)}-${pad(i)}`);
    }
    return days;
  }

  function nextMonth() {
    setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1));
  }

  function prevMonth() {
    setCalendarMonth(new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1));
  }

  function changePage(nextPage) {
    setPage(nextPage);
    if (nextPage !== 'documentos') setDocPessoa(null);
    setSearch('');
    setActiveDrawer(null);

    setTimeout(() => {
      if (window.innerWidth <= 768) {
        const mainEl = document.querySelector('.main-area');
        if (mainEl) {
          const y = mainEl.getBoundingClientRect().top + window.scrollY - 10;
          window.scrollTo({ top: y, behavior: 'smooth' });
        }
      }
    }, 100);
  }

  /* ------------------------------------------------------------------
     Operações do quadro. Todas fazem update otimista: a interface responde
     na hora e só volta atrás se o servidor recusar.
     ------------------------------------------------------------------ */

  async function gravarCampos(equipe, patch) {
    const anterior = db.programacoes;
    setDb((atual) => ({
      ...atual,
      programacoes: atual.programacoes.map((p) =>
        p.id === equipe.id ? { ...p, ...patch } : p
      ),
    }));

    const res = await supabase
      .from('programacoes')
      .update(patch)
      .eq('id', equipe.id)
      .select();

    if (res.error) {
      setDb((atual) => ({ ...atual, programacoes: anterior }));
      return reportarErro('Erro ao atualizar a equipe', res.error);
    }
    if (!res.data?.length) {
      setDb((atual) => ({ ...atual, programacoes: anterior }));
      return semPermissao('alterar esta equipe');
    }
    agendarFetch(['programacoes']);
  }

  function adicionarMembro(equipe, pessoaId) {
    const atuais = Array.isArray(equipe.membroIds) ? equipe.membroIds : [];
    if (atuais.includes(pessoaId)) return;
    gravarCampos(equipe, { membroIds: [...atuais, pessoaId] });
  }

  // A primeira pessoa solta numa equipe sem encarregado vira o encarregado —
  // e entra também na lista de membros, que é de onde saem os relatórios.
  function definirEncarregado(equipe, pessoaId) {
    const atuais = Array.isArray(equipe.membroIds) ? equipe.membroIds : [];
    gravarCampos(equipe, {
      encarregadoId: pessoaId,
      membroIds: atuais.includes(pessoaId) ? atuais : [...atuais, pessoaId],
    });
  }

  function removerMembro(equipe, pessoaId) {
    if (equipe.encarregadoId === pessoaId) {
      notificar({ mensagem: 'Para trocar o encarregado, abra a programação.', variante: 'atencao' });
      return;
    }
    gravarCampos(equipe, { membroIds: (equipe.membroIds || []).filter((id) => id !== pessoaId) });
    apagarParcialDaEquipe(equipe, pessoaId);
  }

  /* Falta parcial só existe DENTRO de uma equipe: tirou a pessoa da equipe,
     a meia falta vai junto — senão ela ficaria presa na zona de Faltas, travada,
     sem equipe onde clicar pra desfazer. */
  function apagarParcialDaEquipe(equipe, pessoaId) {
    const reg = db.faltas.find(
      (f) => f.programacao_id === equipe.id && f.colaboradorId === pessoaId
    );
    if (reg) removerOtimista('faltas', reg.id, 'remover a falta parcial');
  }

  // Clique duplo no encarregado: mesma remoção direta que os demais membros
  // já têm. A equipe fica sem encarregado (não sem gente — ele também some
  // dos membros) e a próxima pessoa arrastada para dentro assume o posto,
  // graças à regra que já existe em onDefinirEncarregado/validar().
  function removerEncarregado(equipe, pessoaId) {
    gravarCampos(equipe, {
      encarregadoId: null,
      membroIds: (equipe.membroIds || []).filter((id) => id !== pessoaId),
    });
    apagarParcialDaEquipe(equipe, pessoaId);
  }

  function adicionarVeiculo(equipe, veiculoId) {
    const atuais = Array.isArray(equipe.veiculoIds) ? equipe.veiculoIds : [];
    if (atuais.includes(veiculoId)) return;
    gravarCampos(equipe, { veiculoIds: [...atuais, veiculoId] });
  }

  function removerVeiculo(equipe, veiculoId) {
    gravarCampos(equipe, { veiculoIds: (equipe.veiculoIds || []).filter((id) => id !== veiculoId) });
  }

  /* Criação direto do quadro: os horários entram no padrão da empresa e o
     resto se ajusta arrastando. Abrir o formulário completo continua sendo
     uma opção, mas deixou de ser obrigatório para começar um dia. */
  async function criarProgramacaoRapida({
    tipoEquipe, cidade, contratante, concessionaria_id, contrato_id, encarregadoId,
  }) {
    const linha = {
      data: selectedDate,
      tipoEquipe,
      cidade,
      contratante,
      concessionaria_id: concessionaria_id || null,
      contrato_id: contrato_id || null,
      engenheiro: '',
      encarregadoId: encarregadoId || null,
      membroIds: encarregadoId ? [encarregadoId] : [],
      veiculoIds: [],
      statusExecucao: 'EXECUTANDO',
      motivoNaoExecucao: null,
      observacoes: '',
      horarioInicio: '06:30',
      horarioInicioObra: '07:30',
      horarioSaidaAlmoco: '11:30',
      horarioRetornoAlmoco: '13:00',
      horarioFimObra: '17:00',
      horarioSaida: '18:00',
    };

    const res = await supabase.from('programacoes').insert([linha]).select();
    if (res.error) return reportarErro('Erro ao criar programação', res.error);
    if (!res.data?.length) return semPermissao('criar programações');
    agendarFetch();
  }

  /**
   * Copia as equipes selecionadas para outra data.
   * A estratégia decide o que fazer com quem está indisponível no destino —
   * indisponível aqui é: já escalado naquele dia, ou com falta lançada nele.
   */
  async function copiarProgramacoes(equipes, dataDestino, estrategia) {
    if (!equipes.length || !dataDestino) return;

    const noDestino = db.programacoes.filter((p) => p.data === dataDestino);
    const ocupadosNoDestino = new Set();
    noDestino.forEach((p) => {
      [p.encarregadoId, ...(p.membroIds || [])].filter(Boolean).forEach((id) =>
        ocupadosNoDestino.add(id)
      );
    });
    const faltosos = new Set(
      db.faltas.filter((f) => f.data === dataDestino).map((f) => f.colaboradorId)
    );

    const indisponivel = (id) =>
      (estrategia !== 'substituir' && ocupadosNoDestino.has(id)) || faltosos.has(id);

    if (estrategia === 'substituir' && noDestino.length) {
      const del = await supabase
        .from('programacoes')
        .delete()
        .eq('data', dataDestino)
        .select();
      if (del.error) return reportarErro('Erro ao limpar o dia de destino', del.error);
      if (!del.data?.length) return semPermissao('apagar programações do dia de destino');
    }

    const novas = [];
    let ignoradas = 0;
    let removidas = 0;

    equipes.forEach((eq) => {
      const membros = (eq.membroIds || []).filter(Boolean);
      const problema = membros.some(indisponivel) || (eq.encarregadoId && indisponivel(eq.encarregadoId));

      if (estrategia === 'pular' && problema) {
        ignoradas += 1;
        return;
      }

      let membrosFinais = membros;
      let encarregadoFinal = eq.encarregadoId;
      if (estrategia === 'fila') {
        membrosFinais = membros.filter((id) => !indisponivel(id));
        removidas += membros.length - membrosFinais.length;
        if (encarregadoFinal && indisponivel(encarregadoFinal)) {
          encarregadoFinal = null;
          removidas += 1;
        }
      }

      novas.push({
        data: dataDestino,
        tipoEquipe: eq.tipoEquipe,
        cidade: eq.cidade,
        contratante: eq.contratante,
        // Contratante e contrato CADASTRADOS vão junto. Antes só o texto era
        // copiado: o dia novo nascia com "CONVIAS" escrito, mas sem ligação
        // com o cadastro nem com o contrato — e virava "texto solto".
        concessionaria_id: eq.concessionaria_id || null,
        contrato_id: eq.contrato_id || null,
        engenheiro: eq.engenheiro || '',
        encarregadoId: encarregadoFinal,
        membroIds: membrosFinais,
        veiculoIds: eq.veiculoIds || [],
        // Execução não se copia: status, motivo, observações e horários
        // realizados pertencem ao dia de origem. Só os horários padrão vão.
        statusExecucao: 'EXECUTANDO',
        motivoNaoExecucao: null,
        observacoes: '',
        horarioInicio: eq.horarioInicio,
        horarioInicioObra: eq.horarioInicioObra,
        horarioSaidaAlmoco: eq.horarioSaidaAlmoco,
        horarioRetornoAlmoco: eq.horarioRetornoAlmoco,
        horarioFimObra: eq.horarioFimObra,
        horarioSaida: eq.horarioSaida,
      });
    });

    if (!novas.length) {
      notificar({
        mensagem: 'Nenhuma equipe foi copiada: todas tinham alguém indisponível no dia escolhido.',
        variante: 'atencao',
      });
      return;
    }

    const res = await supabase.from('programacoes').insert(novas).select();
    if (res.error) return reportarErro('Erro ao copiar programações', res.error);
    if (!res.data?.length) return semPermissao('criar programações');

    const partes = [`${novas.length} ${novas.length === 1 ? 'equipe copiada' : 'equipes copiadas'}`];
    if (removidas) partes.push(`${removidas} ${removidas === 1 ? 'pessoa ficou' : 'pessoas ficaram'} de fora`);
    if (ignoradas) partes.push(`${ignoradas} ${ignoradas === 1 ? 'equipe ignorada' : 'equipes ignoradas'}`);
    notificar({ titulo: 'Programações copiadas', mensagem: partes.join(' · ') + '.', variante: 'sucesso' });

    setSelectedDate(dataDestino);
    agendarFetch();
  }

  /* ------------------------------------------------------------------
     Conciliação com o Kartado. Guardamos só a marcação — o boletim em si
     não vai para o banco, foi a sua escolha. Quatro colunas dão o que a
     medição precisa: se foi lançado, quais seriais, quando e por quem.
     ------------------------------------------------------------------ */
  async function lancarApontamento(programacao, ap) {
    const atuais = Array.isArray(programacao.apontamentoSeriais)
      ? programacao.apontamentoSeriais : [];
    if (atuais.includes(ap.serial)) return;

    const patch = {
      apontamentoSeriais: [...atuais, ap.serial],
      apontamentoLancado: true,
      apontamentoEm: new Date().toISOString(),
      apontamentoPor: session?.user?.id || null,
    };
    return atualizarOtimista('programacoes', programacao.id, patch, 'lançar apontamentos');
  }

  /* Checkbox de apontamento no quadro do dia.
     A conciliação do Kartado marca sozinha; aqui é a marcação manual, para o
     serviço que foi executado mas não veio no boletim (ou ainda não veio).
     Por isso 'apontamentoLancado' é independente de 'apontamentoSeriais':
     marcado sem serial = lançado na mão. */
  async function alternarApontamento(programacao) {
    const marcar = !programacao.apontamentoLancado;
    const seriais = programacao.apontamentoSeriais || [];

    // Desmarcar uma equipe conciliada desfaz o vínculo com o boletim. Isso some
    // da tela de Apontamentos, então não pode acontecer por clique distraído.
    if (!marcar && seriais.length) {
      const ok = await confirmar({
        titulo: 'Desfazer vínculo com o Kartado?',
        mensagem: `Esta equipe está vinculada ao boletim do Kartado (${seriais.join(', ')}).\n`
          + 'Desmarcar desfaz esse vínculo e o apontamento volta para a fila de conciliação.',
        textoConfirmar: 'Desmarcar',
        variante: 'atencao',
      });
      if (!ok) return;
    }

    const patch = marcar
      ? {
        apontamentoLancado: true,
        apontamentoEm: new Date().toISOString(),
        apontamentoPor: session?.user?.id || null,
      }
      : {
        apontamentoLancado: false,
        apontamentoSeriais: [],
        apontamentoEm: null,
        apontamentoPor: null,
      };

    return atualizarOtimista('programacoes', programacao.id, patch, 'marcar apontamentos');
  }

  async function desfazerApontamento(programacao, ap) {
    const restantes = (programacao.apontamentoSeriais || [])
      .filter((s) => s !== ap.serial);
    const patch = {
      apontamentoSeriais: restantes,
      apontamentoLancado: restantes.length > 0,
      apontamentoEm: restantes.length ? programacao.apontamentoEm : null,
      apontamentoPor: restantes.length ? programacao.apontamentoPor : null,
    };
    return atualizarOtimista('programacoes', programacao.id, patch, 'desfazer lançamentos');
  }

  /* Troca de status direto no quadro, sem abrir a equipe.
     Status e motivo vão juntos porque 'NÃO FOI POSSÍVEL REALIZAR' sem motivo é
     um estado que o próprio formulário recusa — não dá para gravar pela metade. */
  async function mudarStatusEquipe(programacao, statusExecucao, motivo = null) {
    if (programacao.statusExecucao === statusExecucao
      && (programacao.motivoNaoExecucao || null) === motivo) return;

    const payload = {
      statusExecucao,
      motivoNaoExecucao: statusExecucao === 'NÃO FOI POSSÍVEL REALIZAR' ? motivo : null,
    };

    const anterior = db.programacoes;
    setDb((atual) => ({
      ...atual,
      programacoes: atual.programacoes.map(
        (p) => (p.id === programacao.id ? { ...p, ...payload } : p)
      ),
    }));

    const res = await supabase
      .from('programacoes').update(payload).eq('id', programacao.id).select();

    if (res.error || !res.data?.length) {
      setDb((atual) => ({ ...atual, programacoes: anterior }));
      if (res.error) return reportarErro('Erro ao mudar o status', res.error);
      return semPermissao('mudar o status');
    }
    agendarFetch(['programacoes']);
  }


  /* Obra antiga gravada antes do contrato existir: ao abrir, já sugere o
     contrato (quando o contratante tem um vigente só). Salvar confirma. */
  const comContratoSugerido = (item) => (
    item.concessionaria_id && !item.contrato_id
      ? { ...item, contrato_id: contratoAutomatico(db.contratos, item.concessionaria_id) }
      : item
  );

  /* A equipe abre no painel lateral (PainelEquipe). `original` é o que veio
     do banco: com ele o painel sabe se algo mudou (Salvar acende, e fechar
     pergunta antes de jogar fora). Quem só visualiza abre em modo leitura. */
  function openProgramacaoModal(item = null, { leitura = false } = {}) {
    const f = item ? comContratoSugerido({ ...item }) : emptyProgramacao(selectedDate);
    setProgramacaoForm(f);
    setProgramacaoOriginal(item ? { ...item } : f);
    setProgramacaoSoLeitura(leitura);
    setModal('programacao');
  }

  function duplicateProgramacao(item) {
   const f = comContratoSugerido({ ...item, id: '' });
   setProgramacaoForm(f);
   setProgramacaoOriginal(f);
   setProgramacaoSoLeitura(false);
   setModal('programacao');
  }

  async function fecharPainelEquipe(mudou) {
    if (mudou && !(await confirmar({ titulo: 'Descartar as alterações desta equipe?', textoConfirmar: 'Descartar' }))) return;
    setModal(null);
  }

  function openColaboradorModal(item = null, setorNovo = 'trecho') {
    setColaboradorForm(item ? { ...item, setor: setorDe(item) } : { ...emptyColaborador(), setor: setorNovo, funcao: setorEhCampo(setorNovo) ? funcaoPadraoTrecho() : '' });
    setModal('colaborador');
  }

  function irParaArea(novaArea) {
    const url = novaArea === 'administrativo' ? '/administrativo' : '/';
    if (window.location.pathname !== url) window.history.pushState({}, '', url);
    setActiveDrawer(null);
    setModal(null);
    setArea(novaArea);
  }

  function openVeiculoModal(item = null) {
    setVeiculoForm(item ? { ...item } : emptyVeiculo());
    setModal('veiculo');
  }

  function openFaltaModal(item = null) {
    setFaltaForm(item ? { ...item } : emptyFalta());
    setModal('falta');
  }

  /* O ÚNICO jeito de lançar atestado: um período (início e fim) e o arquivo,
     na hora ou depois. As faltas de cada dia o banco gera sozinho
     (13-atestados-ferias.sql). Só admin e RH (LGPD) — o editor não vê esta
     janela, e "Atestado médico" saiu dos motivos de falta avulsa.
     `existente` = um atestado já lançado, para anexar o arquivo que faltava
     ou corrigir o período. */
  function openAtestadoModal(colaboradorId, { dia = null, existente = null, tipo = 'atestado' } = {}) {
    setErroAtestadoFerias('');
    const codigoExistente = existente ? (docs.tipos.find((t) => t.id === existente.tipo_id)?.codigo || 'atestado') : null;
    setAtestadoForm(existente
      ? {
        ...emptyAtestado(), colaboradorId: existente.colaboradorId, existente,
        emitido_em: existente.emitido_em, valido_ate: existente.valido_ate, observacao: existente.observacao || '',
        tipo: codigoExistente === 'licenca' ? 'licenca' : 'atestado',
        duracao: existente.hora_de ? 'horas' : 'dias',
        hora_de: horaCurta(existente.hora_de) || '07:30',
        hora_ate: horaCurta(existente.hora_ate) || '11:30',
        subtipo: existente.subtipo || '',
      }
      : { ...emptyAtestado(), tipo, colaboradorId, ...(dia ? { emitido_em: dia, valido_ate: dia } : {}) });
    setModal('atestado');
  }

  // Ao contrário de atestado, férias pode ser corrigida — a data foi digitada
  // errada, ou o período mudou depois de já lançado. 'item' vindo preenchido
  // é o período existente a editar; sem ele, é um período novo.
  function openFeriasModal(colaboradorId, item = null) {
    setErroAtestadoFerias('');
    setFeriasForm(item ? { ...item, arquivo: null } : { ...emptyFerias(), colaboradorId });
    setModal('ferias');
  }

  async function exportarModelo02Intervalo() {
    const { de, ate } = exportModelo02Form;
    if (!de || !ate) {
      notificar({ mensagem: 'Selecione a data inicial e a data final do período.', variante: 'atencao' });
      return;
    }
    if (ate < de) {
      notificar({ mensagem: 'A data final não pode ser anterior à data inicial.', variante: 'atencao' });
      return;
    }

    setExportandoModelo02(true);
    try {
      if (de === ate) {
        // Um único dia: comportamento e nome de arquivo idênticos aos de sempre.
        await exportProgramacaoModeloAntigo(dbTrecho, de);
      } else {
        const resultado = await exportProgramacaoModeloAntigoIntervalo(dbTrecho, de, ate);
        notificar({
          mensagem: resultado.diasPulados > 0
            ? `Arquivo exportado com ${resultado.diasExportados} aba(s) — ${resultado.diasPulados} dia(s) sem programação foram pulados.`
            : `Arquivo exportado com ${resultado.diasExportados} aba(s), uma por dia.`,
          variante: 'sucesso',
        });
      }
      setModal(null);
    } catch (error) {
      notificar({
        titulo: 'Exportar Modelo 02',
        mensagem: error.message || 'Não foi possível exportar. Tente novamente.',
        variante: 'erro',
      });
    } finally {
      setExportandoModelo02(false);
    }
  }

  /* Período padrão do Modelo 04: a semana (segunda a domingo) da data aberta
     na Programação. Os atalhos trocam para a semana ou o mês. */
  function periodoDe(tipo, base) {
    const d = new Date(`${base}T12:00:00`);
    const iso = (x) => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
    if (tipo === 'mes') {
      return { de: iso(new Date(d.getFullYear(), d.getMonth(), 1, 12)), ate: iso(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12)) };
    }
    const seg = new Date(d); seg.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const dom = new Date(seg); dom.setDate(seg.getDate() + 6);
    return { de: iso(seg), ate: iso(dom) };
  }

  async function exportarEquipesPeriodo() {
    const { de, ate } = exportEquipesForm;
    if (!de || !ate) {
      notificar({ mensagem: 'Selecione a data inicial e a data final do período.', variante: 'atencao' });
      return;
    }
    if (ate < de) {
      notificar({ mensagem: 'A data final não pode ser anterior à data inicial.', variante: 'atencao' });
      return;
    }
    setExportandoEquipes(true);
    try {
      const r = await exportEquipesPeriodo(dbTrecho, de, ate);
      notificar({
        mensagem: r.nEquipes
          ? `Exportado: ${r.nEquipes} ${r.nEquipes === 1 ? 'equipe' : 'equipes'} e ${r.nPessoas} ${r.nPessoas === 1 ? 'colaborador' : 'colaboradores'} no período.`
          : 'Exportado — nenhuma equipe programada neste período.',
        variante: 'sucesso',
      });
      setModal(null);
    } catch (error) {
      notificar({ titulo: 'Exportar Modelo 04', mensagem: error.message || 'Não foi possível exportar. Tente novamente.', variante: 'erro' });
    } finally {
      setExportandoEquipes(false);
    }
  }

  async function saveProgramacao() {
    if (!programacaoForm.tipoEquipe || !programacaoForm.cidade || !programacaoForm.contratante || !programacaoForm.encarregadoId) {
      notificar({ mensagem: 'Preencha os campos principais da programação.', variante: 'atencao' });
      return;
    }
    if (programacaoForm.statusExecucao === 'NÃO FOI POSSÍVEL REALIZAR' && !programacaoForm.motivoNaoExecucao) {
      notificar({ mensagem: 'Selecione o motivo quando não for possível realizar.', variante: 'atencao' });
      return;
    }

    const mergedMemberIds = Array.from(new Set([programacaoForm.encarregadoId, ...programacaoForm.membroIds])).filter(Boolean);
    if (mergedMemberIds.length > regra('max_equipe')) {
      notificar({ mensagem: `Cada equipe pode ter no máximo ${regra('max_equipe')} pessoas.`, variante: 'atencao' });
      return;
    }

    const payload = {
      ...programacaoForm,
      membroIds: mergedMemberIds,
      cidade: programacaoForm.cidade.toUpperCase(),
      contratante: programacaoForm.contratante.toUpperCase(),
    };

    if (!payload.id) delete payload.id;
    // 'perfis' não é mais injetado em cada programação pelo normalizeDb,
    // então não precisa ser removido aqui.
    delete payload.tipoServico;

    let res;
    if (programacaoForm.id) {
      res = await supabase.from('programacoes').update(payload).eq('id', programacaoForm.id);
    } else {
      res = await supabase.from('programacoes').insert([payload]);
    }

    if (res.error) {
      reportarErro('Erro ao salvar Programação', res.error);
      return;
    }

    agendarFetch();
    setModal(null);
  }

  async function saveColaborador() {
    if (!colaboradorForm.nome || !colaboradorForm.funcao) {
      notificar({ mensagem: 'Preencha nome e função.', variante: 'atencao' });
      return;
    }
    
    const payload = {
      nome: colaboradorForm.nome,
      apelido: colaboradorForm.apelido,
      funcao: colaboradorForm.funcao,
      telefone: colaboradorForm.telefone,
      status: colaboradorForm.status,
      setor: setorDe(colaboradorForm),
    };

    setSalvandoFoto(Boolean(colaboradorForm.fotoArquivo));

    // Grava primeiro, envia a foto depois: um colaborador novo só ganha id
    // no insert, e o caminho da foto no bucket é derivado desse id.
    const gravar = (dados) => (colaboradorForm.id
      ? supabase.from('colaboradores').update(dados).eq('id', colaboradorForm.id).select()
      : supabase.from('colaboradores').insert([dados]).select());
    let res = await gravar(payload);

    // Banco ainda sem a coluna (21-setor.sql não rodou): quem é do trecho
    // salva normalmente sem ela; quem não é, avisa — senão a pessoa entraria
    // na Programação como se fosse de campo.
    // Setor novo com o banco ainda travado na lista antiga de quatro.
    if (res.error && /colaboradores_setor_check/i.test(res.error.message || '')) {
      setSalvandoFoto(false);
      notificar({
        titulo: 'Falta um passo no banco',
        mensagem: 'Para usar setores novos, rode o arquivo supabase/30-setores-motivos-documentos.sql no SQL Editor do Supabase.',
        variante: 'erro',
      });
      return;
    }
    if (res.error && /setor/i.test(res.error.message || '')) {
      if (payload.setor !== 'trecho') {
        setSalvandoFoto(false);
        notificar({
          titulo: 'Falta um passo no banco',
          mensagem: 'Para cadastrar gente de fora do trecho, rode o arquivo supabase/21-setor.sql no SQL Editor do Supabase.',
          variante: 'erro',
        });
        return;
      }
      const semSetor = { ...payload };
      delete semSetor.setor;
      res = await gravar(semSetor);
    }

    if (res.error) {
      setSalvandoFoto(false);
      reportarErro('Erro ao salvar Colaborador', res.error);
      return;
    }
    if (!res.data?.length) {
      setSalvandoFoto(false);
      return semPermissao('salvar colaboradores');
    }

    const salvo = res.data[0];

    if (colaboradorForm.fotoArquivo) {
      try {
        const caminho = await enviarFoto(salvo.id, colaboradorForm.fotoArquivo);
        const up = await supabase
          .from('colaboradores')
          .update({ foto_path: caminho })
          .eq('id', salvo.id);
        if (up.error) throw up.error;
      } catch (e) {
        // A pessoa já foi salva; só a foto falhou. Dizer isso é mais útil do
        // que um erro genérico que faz parecer que nada foi gravado.
        console.error(e);
        notificar({
          titulo: 'Colaborador salvo',
          mensagem: 'A foto não subiu: ' + (e.message || 'erro desconhecido'),
          variante: 'erro',
        });
      }
    }

    setSalvandoFoto(false);
    agendarFetch();
    setModal(null);
  }

  // Lê o arquivo escolhido, reduz para 256px e guarda a prévia no formulário.
  async function escolherFoto(arquivo) {
    if (!arquivo) return;
    try {
      const blob = await prepararFoto(arquivo);
      setColaboradorForm((f) => ({
        ...f,
        fotoArquivo: blob,
        fotoPreview: URL.createObjectURL(blob),
      }));
    } catch (e) {
      notificar({ mensagem: e.message || 'Não foi possível usar esta imagem.', variante: 'erro' });
    }
  }

  async function saveVeiculo() {
    if (!veiculoForm.placa || !veiculoForm.modelo) {
      notificar({ mensagem: 'Preencha placa e modelo.', variante: 'atencao' });
      return;
    }

    const payload = {
      placa: veiculoForm.placa,
      modelo: veiculoForm.modelo,
      ano: veiculoForm.ano,
      tipo: veiculoForm.tipo,
      status: veiculoForm.status
    };

    let res;
    if (veiculoForm.id) {
      res = await supabase.from('veiculos').update(payload).eq('id', veiculoForm.id);
    } else {
      res = await supabase.from('veiculos').insert([payload]);
    }

    if (res.error) {
      reportarErro('Erro ao salvar Veículo', res.error);
      console.error(res.error);
      return;
    }

    agendarFetch();
    setModal(null);
  }

  async function saveFalta() {
    if (!faltaForm.colaboradorId || !faltaForm.data || !faltaForm.motivo) {
      notificar({ mensagem: 'Preencha colaborador, data e motivo.', variante: 'atencao' });
      return;
    }

    const payload = { ...faltaForm };
    if (!payload.id) delete payload.id;

    let res;
    if (faltaForm.id) {
      res = await supabase.from('faltas').update(payload).eq('id', faltaForm.id);
    } else {
      res = await supabase.from('faltas').insert([payload]);
    }

    if (res.error) {
      reportarErro('Erro ao salvar Falta', res.error);
      console.error(res.error);
      return;
    }

    agendarFetch(['faltas']);
    setModal(null);
  }

  /* Atestado grava direto em 'documentos' (admin-only): o gatilho do
     13-atestados-ferias.sql cuida de gerar a falta sozinho. Por isso, ao
     contrário de saveFalta, aqui não é agendarFetch() — é agendarFetchDocs(),
     e a falta gerada chega pelo canal realtime de 'faltas' que já existe. */
  async function saveAtestado() {
    if (!atestadoForm.colaboradorId) {
      setErroAtestadoFerias('Escolha de quem é o atestado.');
      return;
    }
    const colaborador = maps.colaboradores[atestadoForm.colaboradorId];
    const ehLicenca = atestadoForm.tipo === 'licenca';
    const tipoAtestado = docs.tipos.find((t) => t.codigo === (ehLicenca ? 'licenca' : 'atestado'));
    if (!colaborador || !tipoAtestado) {
      setErroAtestadoFerias(ehLicenca
        ? 'Não encontrei o tipo "Licença" no catálogo — rode o 29-ausencia-horas-licencas.sql no Supabase.'
        : 'Não encontrei o tipo "Atestado médico" no catálogo — rode o 13-atestados-ferias.sql (e o 10-atestados.sql) no Supabase.');
      return;
    }
    if (ehLicenca && !atestadoForm.subtipo) {
      setErroAtestadoFerias('Escolha o tipo de licença.');
      return;
    }
    const horas = atestadoForm.duracao === 'horas';
    if (horas && !(atestadoForm.hora_de && atestadoForm.hora_ate && atestadoForm.hora_de < atestadoForm.hora_ate)) {
      setErroAtestadoFerias('O fim precisa ser depois do início.');
      return;
    }
    setErroAtestadoFerias('');
    setSalvandoAtestadoFerias(true);
    try {
      await salvarAtestado({
        colaborador,
        tipoAtestado,
        emitidoEm: atestadoForm.emitido_em,
        validoAte: horas ? atestadoForm.emitido_em : atestadoForm.valido_ate,
        horaDe: horas ? atestadoForm.hora_de : null,
        horaAte: horas ? atestadoForm.hora_ate : null,
        subtipo: ehLicenca ? atestadoForm.subtipo : null,
        observacao: atestadoForm.observacao,
        arquivo: atestadoForm.arquivo,
        existente: atestadoForm.existente || null,
        quem: session?.user?.id,
      });
      agendarFetchDocs();
      agendarFetch();   // a falta gerada pelo gatilho entra em 'db.faltas'
      setModal(null);
    } catch (e) {
      setErroAtestadoFerias(e.message || (ehLicenca ? 'Não consegui registrar a licença.' : 'Não consegui registrar o atestado.'));
    }
    setSalvandoAtestadoFerias(false);
  }

  async function saveFerias() {
    if (!feriasForm.colaboradorId) return;
    const colaborador = maps.colaboradores[feriasForm.colaboradorId];
    if (!colaborador) return;
    setErroAtestadoFerias('');
    setSalvandoAtestadoFerias(true);
    try {
      await salvarFerias({
        colaborador,
        dataInicio: feriasForm.data_inicio,
        dataFim: feriasForm.data_fim,
        observacao: feriasForm.observacao,
        arquivo: feriasForm.arquivo,
        existente: feriasForm.id ? feriasForm : null,
      });
      agendarFetch();
      setModal(null);
    } catch (e) {
      setErroAtestadoFerias(e.message || 'Não consegui registrar as férias.');
    }
    setSalvandoAtestadoFerias(false);
  }

  async function deleteFerias(item) {
    if (!(await confirmar({ titulo: 'Excluir este período de férias?', textoConfirmar: 'Excluir' }))) return;
    try {
      await apagarFerias(item);
      agendarFetch();
    } catch (e) {
      reportarErro('Erro ao excluir Férias', e);
    }
  }

  async function abrirAtestadoArquivo(doc) {
    try {
      await abrirArquivoDoc(doc, session?.user?.id);
    } catch (e) {
      notificar({ mensagem: e.message || 'Não consegui abrir o arquivo.', variante: 'erro' });
    }
  }

  async function abrirFeriasArquivo(item) {
    try {
      await abrirArquivoFerias(item);
    } catch (e) {
      notificar({ mensagem: e.message || 'Não consegui abrir o arquivo.', variante: 'erro' });
    }
  }

  async function deleteProgramacao(itemId) {
    if (!(await confirmar({ titulo: 'Excluir esta programação?', textoConfirmar: 'Excluir' }))) return false;
    const res = await supabase.from('programacoes').delete().eq('id', itemId).select();
    if (res.error) { reportarErro('Erro ao excluir Programação', res.error); return false; }
    if (!res.data?.length) { semPermissao('excluir esta programação'); return false; }
    agendarFetch();
    return true;
  }

  /* Exclusão em lote a partir da seleção do quadro (a mesma dos checkboxes que
     já servem para copiar). Some de vez, então o aviso lista o que vai embora
     em vez de perguntar "tem certeza?" sobre um número solto. */
  async function excluirProgramacoes(lista, aviso = '') {
    if (!lista.length) return false;

    const nomes = lista.slice(0, 6)
      .map((e) => `· ${e.tipoEquipe || 'Sem tipo'} — ${e.cidade || 'sem cidade'}`)
      .join('\n');
    const resto = lista.length > 6 ? `\n· e mais ${lista.length - 6}` : '';
    const ok = await confirmar({
      titulo: `Excluir ${lista.length} ${lista.length === 1 ? 'programação' : 'programações'}?`,
      mensagem: `${aviso ? `${aviso}\n\n` : ''}${nomes}${resto}\n\nEsta ação não pode ser desfeita.`,
      textoConfirmar: 'Excluir',
    });
    if (!ok) return false;

    const ids = lista.map((e) => e.id);
    const res = await supabase.from('programacoes').delete().in('id', ids).select();
    if (res.error) { reportarErro('Erro ao excluir programações', res.error); return false; }

    const apagadas = res.data?.length || 0;
    if (!apagadas) { semPermissao('excluir programações'); return false; }
    // Apagar menos do que foi pedido quase sempre é RLS barrando algumas
    // linhas. Dizer o número evita a impressão de que sumiu tudo.
    if (apagadas < ids.length) {
      reportarErro(
        'Exclusão parcial',
        { message: `${apagadas} de ${ids.length} foram excluídas. `
          + 'As demais podem estar fora da sua permissão.' }
      );
    }
    agendarFetch();
    return true;
  }
  /* ---- Conferência de dados ---- */
  function abrirDiaNaProgramacao(data) {
    setSelectedDate(data);
    changePage('programacao');
  }

  async function excluirCopiasRepetidas(grupo) {
    const n = (p) => new Set([p.encarregadoId, ...(p.membroIds || [])].filter(Boolean)).size;
    const aviso = `Fica a equipe com ${n(grupo.fica)} ${n(grupo.fica) === 1 ? 'pessoa' : 'pessoas'}`
      + `${grupo.fica.statusExecucao && grupo.fica.statusExecucao !== 'EXECUTANDO' ? ` (${grupo.fica.statusExecucao.toLowerCase()})` : ''}.`
      + ` ${grupo.sobram.length === 1 ? 'Sai a cópia abaixo' : 'Saem as cópias abaixo'}:`;
    return excluirProgramacoes(grupo.sobram, aviso);
  }

  async function ligarObrasAoContrato(conc, contrato, quantas) {
    const ok = await confirmar({
      titulo: `Ligar ${quantas} ${quantas === 1 ? 'obra' : 'obras'} de ${conc.sigla} ao ${contrato.numero}?`,
      mensagem: 'Só as obras deste contratante que estão SEM contrato. As que já têm contrato não mudam.',
      textoConfirmar: 'Ligar',
      variante: 'atencao',
    });
    if (!ok) return false;
    // Filtro no servidor (e não lista de ids): com centenas de obras a lista
    // estouraria o tamanho do endereço.
    const res = await supabase.from('programacoes')
      .update({ contrato_id: contrato.id })
      .eq('concessionaria_id', conc.id)
      .is('contrato_id', null)
      .select('id');
    if (res.error) { reportarErro('Erro ao ligar as obras', res.error); return false; }
    const feitas = res.data?.length || 0;
    if (!feitas) { semPermissao('alterar estas obras'); return false; }
    notificar({ titulo: `${feitas} ${feitas === 1 ? 'obra ligada' : 'obras ligadas'} a ${contrato.numero}` });
    agendarFetch(['programacoes']);
    return true;
  }


  /* ------------------------------------------------------------------
     Pátio e faltas pelo arraste do quadro.
     Pátio = veio trabalhar e não saiu para obra. Falta = não veio. São
     tabelas separadas justamente para não misturar as duas contagens.
     ------------------------------------------------------------------ */
  /* ------------------------------------------------------------------
     Escrita otimista em lista.
     A tela aplica a mudança na hora e desfaz se o servidor recusar. Sem isto,
     cada clique custava a ida à rede MAIS a recarga completa — medimos 800ms
     num arraste para o pátio, contra 0ms de percepção agora. Quem monta o dia
     dá dezenas desses cliques seguidos; esperar em cada um é o "peso".
     ------------------------------------------------------------------ */
  /* Update otimista por id, para qualquer tabela. */
  async function atualizarOtimista(tabela, id, patch, oQue) {
    const anterior = db[tabela];
    avancarVersaoEstado();
    setDb((atual) => ({
      ...atual,
      [tabela]: atual[tabela].map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));

    const res = await supabase.from(tabela).update(patch).eq('id', id).select();
    if (res.error || !res.data?.length) {
      setDb((atual) => ({ ...atual, [tabela]: anterior }));
      if (res.error) return reportarErro(`Erro ao ${oQue}`, res.error);
      return semPermissao(oQue);
    }
    return true;
  }

  async function inserirOtimista(tabela, linha, oQue) {
    const provisorio = { ...linha, id: `tmp-${tabela}-${contadorTmpRef.current += 1}` };
    avancarVersaoEstado();
    setDb((atual) => ({ ...atual, [tabela]: [...atual[tabela], provisorio] }));

    const res = await supabase.from(tabela).insert([linha]).select();

    if (res.error || !res.data?.length) {
      // desfaz só a linha provisória — mexer no resto atropelaria o que o
      // usuário fez nos milissegundos seguintes
      setDb((atual) => ({
        ...atual, [tabela]: atual[tabela].filter((r) => r.id !== provisorio.id),
      }));
      if (res.error) return reportarErro(`Erro ao ${oQue}`, res.error);
      return semPermissao(oQue);
    }

    // troca a provisória pela linha real, com o id que veio do banco
    const real = res.data[0];
    avancarVersaoEstado();
    // O aviso do tempo real pode ter chegado antes e já posto a linha real na
    // lista: aí a provisória só sai, para não ficar duplicada.
    setDb((atual) => ({
      ...atual,
      [tabela]: atual[tabela].some((r) => r.id === real.id)
        ? atual[tabela].filter((r) => r.id !== provisorio.id)
        : atual[tabela].map((r) => (r.id === provisorio.id ? real : r)),
    }));
    return true;
  }

  async function removerOtimista(tabela, id, oQue) {
    const anterior = db[tabela];
    avancarVersaoEstado();
    setDb((atual) => ({ ...atual, [tabela]: atual[tabela].filter((r) => r.id !== id) }));

    const res = await supabase.from(tabela).delete().eq('id', id).select();
    if (res.error || !res.data?.length) {
      setDb((atual) => ({ ...atual, [tabela]: anterior }));
      if (res.error) return reportarErro(`Erro ao ${oQue}`, res.error);
      return semPermissao(oQue);
    }
    return true;
  }

  async function adicionarAoPatio(colaboradorId) {
    if (db.patio.some((p) => p.data === selectedDate && p.colaboradorId === colaboradorId)) return;
    return inserirOtimista('patio', { colaboradorId, data: selectedDate }, 'registrar pátio');
  }

  async function removerDoPatio(colaboradorId) {
    const reg = db.patio.find(
      (p) => p.data === selectedDate && p.colaboradorId === colaboradorId
    );
    if (!reg) return;
    return removerOtimista('patio', reg.id, 'tirar do pátio');
  }

  // 'motivo' é NOT NULL no banco, então quem chama precisa escolher — a tela
  // pergunta no momento do drop em vez de gravar um motivo inventado.
  async function registrarFalta(colaboradorId, motivo) {
    if (db.faltas.some((f) => f.data === selectedDate && f.colaboradorId === colaboradorId)) return;
    return inserirOtimista(
      'faltas',
      { colaboradorId, data: selectedDate, motivo, observacao: '' },
      'registrar faltas'
    );
  }

  async function removerFalta(colaboradorId) {
    const reg = db.faltas.find(
      (f) => f.data === selectedDate && f.colaboradorId === colaboradorId
    );
    if (!reg) return;
    // Falta parcial é travada na zona de Faltas de propósito: ela se desfaz
    // pela própria equipe (clique na pessoa → "Trabalhou o dia todo").
    if (ehParcial(reg)) return;
    // Apagar falta é só de admin no security.sql — se voltar vazio, o aviso
    // explica em vez de o botão parecer quebrado.
    return removerOtimista('faltas', reg.id, 'remover faltas');
  }

  /* ------------------------------------------------------------------
     Falta parcial (meio período). Uma falta por pessoa por dia continua
     valendo: se já existe uma PARCIAL, é atualizada (mudou o horário ou o
     motivo); se existe uma de DIA INTEIRO, não mexe — a pessoa está na zona
     de Faltas e aquilo precisa ser resolvido lá primeiro.
     ------------------------------------------------------------------ */
  async function salvarFaltaParcial(colaboradorId, equipe, { motivo, trabalhou_de, trabalhou_ate }) {
    const reg = db.faltas.find(
      (f) => f.data === selectedDate && f.colaboradorId === colaboradorId
    );
    if (reg && !ehParcial(reg)) {
      notificar({
        mensagem: 'Essa pessoa já tem falta de dia inteiro hoje. Tire da zona de Faltas antes de lançar meio período.',
        variante: 'atencao',
      });
      return false;
    }
    if (reg && ehHoras(reg) && reg.origem_documento_id) {
      notificar({ mensagem: 'Essa pessoa tem atestado/licença de horas hoje. Ajuste pela ficha dela.', variante: 'atencao' });
      return false;
    }
    // Uma ausência de horas lançada no pátio vira o meio período desta equipe.
    const campos = { motivo, programacao_id: equipe.id, trabalhou_de, trabalhou_ate, ausente_de: null, ausente_ate: null };
    if (reg) return atualizarOtimista('faltas', reg.id, campos, 'alterar a falta parcial');
    return inserirOtimista(
      'faltas',
      { colaboradorId, data: selectedDate, observacao: '', ...campos },
      'registrar a falta parcial'
    );
  }

  /* ------------------------------------------------------------------
     Ausência de HORAS sem equipe (pátio, consulta) — faltas.ausente_de/ate
     (29-ausencia-horas-licencas.sql). Atestado ou licença de horas vão como
     DOCUMENTO (o banco gera a falta, igual ao atestado de dias); o resto é
     uma falta comum com o intervalo.
     ------------------------------------------------------------------ */
  async function salvarAusenciaHoras(colaboradorId, { motivo, ausente_de, ausente_ate, arquivo, subtipo, observacao }) {
    const reg = db.faltas.find((f) => f.data === selectedDate && f.colaboradorId === colaboradorId);
    if (reg && !ehParcial(reg)) {
      notificar({ mensagem: 'Essa pessoa já tem falta de dia inteiro hoje.', variante: 'atencao' });
      return false;
    }
    if (reg?.origem_documento_id) {
      notificar({ mensagem: 'Essa ausência veio de um atestado/licença — ajuste pela ficha da pessoa.', variante: 'atencao' });
      return false;
    }
    if (motivo === 'atestado_medico' || motivo === 'licenca') {
      const codigo = motivo === 'licenca' ? 'licenca' : 'atestado';
      const tipo = docs.tipos.find((t) => t.codigo === codigo);
      const colaborador = maps.colaboradores[colaboradorId];
      if (!tipo || !colaborador) {
        notificar({ mensagem: 'Falta um passo no banco: rode o 29-ausencia-horas-licencas.sql no Supabase.', variante: 'erro' });
        return false;
      }
      try {
        // A falta de horas que estava aí dá lugar à do documento.
        if (reg) {
          const r = await supabase.from('faltas').delete().eq('id', reg.id).select();
          if (r.error) throw r.error;
        }
        await salvarAtestado({
          colaborador, tipoAtestado: tipo, emitidoEm: selectedDate, validoAte: selectedDate,
          horaDe: ausente_de, horaAte: ausente_ate, subtipo: motivo === 'licenca' ? subtipo : null,
          observacao, arquivo, existente: null, quem: session?.user?.id,
        });
        agendarFetchDocs();
        agendarFetch(['faltas']);
        return true;
      } catch (e) {
        reportarErro('Erro ao salvar', e);
        return false;
      }
    }
    const campos = { motivo, ausente_de, ausente_ate, programacao_id: null, trabalhou_de: null, trabalhou_ate: null };
    if (reg) return atualizarOtimista('faltas', reg.id, campos, 'alterar a ausência');
    return inserirOtimista(
      'faltas',
      { colaboradorId, data: selectedDate, observacao: observacao || '', ...campos },
      'registrar a ausência'
    );
  }

  async function removerAusenciaHoras(colaboradorId) {
    const reg = db.faltas.find((f) => f.data === selectedDate && f.colaboradorId === colaboradorId && ehHoras(f));
    if (!reg || reg.origem_documento_id) return;
    return removerOtimista('faltas', reg.id, 'remover a ausência');
  }

  async function removerFaltaParcial(colaboradorId) {
    const reg = db.faltas.find(
      (f) => f.data === selectedDate && f.colaboradorId === colaboradorId && f.programacao_id
    );
    if (!reg) return;
    return removerOtimista('faltas', reg.id, 'remover a falta parcial');
  }

  /* ------------------------------------------------------------------
     Ativar / inativar colaborador.
     Inativar preserva escalas e faltas; excluir apaga tudo em cascata. Por
     isso inativar é a ação da frente e excluir ficou no fim do menu.
     ------------------------------------------------------------------ */
  async function alternarAtivoColaborador(item) {
    const novo = item.status === 'ativo' ? 'inativo' : 'ativo';
    return atualizarOtimista(
      'colaboradores', item.id, { status: novo }, 'mudar o status do colaborador'
    );
  }

  async function inativarColaboradores(lista) {
    // Quem já está inativo não entra: reenviar o mesmo status só gastaria
    // escrita e ainda mexeria no updated_at de quem não mudou nada.
    const alvos = lista.filter((c) => c.status === 'ativo');
    if (!alvos.length) return false;

    const nomes = alvos.slice(0, 6).map((c) => `· ${c.nome}`).join('\n');
    const resto = alvos.length > 6 ? `\n· e mais ${alvos.length - 6}` : '';
    const jaInativos = lista.length - alvos.length;
    const ok = await confirmar({
      titulo: `Inativar ${alvos.length} ${alvos.length === 1 ? 'colaborador' : 'colaboradores'}?`,
      mensagem: `${nomes}${resto}\n\n`
        + (jaInativos ? `${jaInativos} da seleção já ${jaInativos === 1 ? 'está inativo' : 'estão inativos'} e não ${jaInativos === 1 ? 'será tocado' : 'serão tocados'}.\n\n` : '')
        + 'Eles somem das listas de escalação, mas o histórico é preservado.',
      textoConfirmar: 'Inativar',
      variante: 'atencao',
    });
    if (!ok) return false;

    const res = await supabase.from('colaboradores')
      .update({ status: 'inativo' }).in('id', alvos.map((c) => c.id)).select();
    if (res.error) { reportarErro('Erro ao inativar', res.error); return false; }
    if (!res.data?.length) { semPermissao('inativar colaboradores'); return false; }
    agendarFetch();
    return true;
  }

  async function excluirColaboradores(lista) {
    if (!lista.length) return false;
    const nomes = lista.slice(0, 6).map((c) => `· ${c.nome}`).join('\n');
    const resto = lista.length > 6 ? `\n· e mais ${lista.length - 6}` : '';
    const ok = await confirmar({
      titulo: `Excluir ${lista.length} ${lista.length === 1 ? 'colaborador' : 'colaboradores'}?`,
      mensagem: `${nomes}${resto}\n\n`
        + 'As faltas atreladas a eles serão apagadas junto. Para apenas tirar '
        + 'das listas sem perder histórico, use Inativar.',
      textoConfirmar: 'Excluir',
    });
    if (!ok) return false;

    const ids = lista.map((c) => c.id);
    const res = await supabase.from('colaboradores').delete().in('id', ids).select();
    if (res.error) { reportarErro('Erro ao excluir colaboradores', res.error); return false; }
    const apagados = res.data?.length || 0;
    if (!apagados) { semPermissao('excluir colaboradores'); return false; }
    if (apagados < ids.length) {
      reportarErro('Exclusão parcial', {
        message: `${apagados} de ${ids.length} foram excluídos. `
          + 'Os demais podem estar fora da sua permissão.',
      });
    }
    if (activeDrawer?.type === 'colaborador' && ids.includes(activeDrawer.item.id)) {
      setActiveDrawer(null);
    }
    agendarFetch();
    return true;
  }

  async function deleteColaborador(itemId) {
    if (!(await confirmar({
      titulo: 'Excluir este colaborador?',
      mensagem: 'Todas as faltas atreladas a ele serão apagadas.',
      textoConfirmar: 'Excluir',
    }))) return;
    const res = await supabase.from('colaboradores').delete().eq('id', itemId).select();
    if (res.error) return reportarErro('Erro ao excluir Colaborador', res.error);
    if (!res.data?.length) return semPermissao('excluir este colaborador');
    {
      agendarFetch();
      if (activeDrawer?.type === 'colaborador' && activeDrawer.item.id === itemId) setActiveDrawer(null);
    }
  }

  async function deletePerfil(id) {
    if (!(await confirmar({
      titulo: 'Excluir este usuário definitivamente do sistema?',
      textoConfirmar: 'Excluir',
    }))) return;
    const { error } = await supabase.rpc('deletar_usuario_completo', { uid: id });

    if (error) {
      reportarErro('Erro ao excluir usuário', error);
    } else {
      notificar({ mensagem: 'Usuário e credenciais excluídos com sucesso!', variante: 'sucesso' });
      agendarFetch();
    }
  }

  async function enviarEmailReset(email) {
   if (!email) {
     notificar({ mensagem: 'Este usuário não tem e-mail cadastrado.', variante: 'atencao' });
     return;
   }
   if (!(await confirmar({
     titulo: `Enviar link de redefinição de senha para ${email}?`, textoConfirmar: 'Enviar', variante: 'atencao',
   }))) return;
   const { error } = await supabase.auth.resetPasswordForEmail(email, {
     redirectTo: window.location.origin,
   });
   if (error) reportarErro('Erro ao enviar e-mail', error);
   else notificar({ mensagem: 'E-mail de recuperação enviado com sucesso para ' + email, variante: 'sucesso' });
  }

  /* Veículo não é liga-desliga: as situações estão em Parâmetros. Reativar
     devolve para "Disponível" — nunca para "Em uso", que quem define é a
     programação. Qualquer situação que tira de circulação conta como inativo. */
  async function alternarAtivoVeiculo(item) {
    const novo = veiculoFora(item) ? situacaoDoSistema('disponivel') : situacaoDoSistema('inativo');
    return atualizarOtimista(
      'veiculos', item.id, { status: novo }, 'mudar o status do veículo'
    );
  }

  async function inativarVeiculos(lista) {
    const alvos = lista.filter((v) => !veiculoFora(v));
    if (!alvos.length) return false;

    // Tirar de circulação um veículo que está numa equipe hoje é o erro caro
    // aqui: a programação continuaria apontando para ele. Avisamos com nome.
    const emUso = alvos.filter((v) => v.status === situacaoDoSistema('em_uso'));
    const nomes = alvos.slice(0, 6).map((v) => `· ${v.placa} — ${v.modelo}`).join('\n');
    const resto = alvos.length > 6 ? `\n· e mais ${alvos.length - 6}` : '';
    const jaInativos = lista.length - alvos.length;

    const ok = await confirmar({
      titulo: `Inativar ${alvos.length} ${alvos.length === 1 ? 'veículo' : 'veículos'}?`,
      mensagem: `${nomes}${resto}\n\n`
        + (jaInativos ? `${jaInativos} da seleção já ${jaInativos === 1 ? 'está inativo' : 'estão inativos'} e não ${jaInativos === 1 ? 'será tocado' : 'serão tocados'}.\n\n` : '')
        + (emUso.length ? `ATENÇÃO: ${emUso.length} ${emUso.length === 1 ? 'está' : 'estão'} EM USO (${emUso.map((v) => v.placa).join(', ')}).\n\n` : '')
        + 'Eles somem da lista de veículos disponíveis, mas o histórico é preservado.',
      textoConfirmar: 'Inativar',
      variante: 'atencao',
    });
    if (!ok) return false;

    const res = await supabase.from('veiculos')
      .update({ status: situacaoDoSistema('inativo') }).in('id', alvos.map((v) => v.id)).select();
    if (res.error) { reportarErro('Erro ao inativar', res.error); return false; }
    if (!res.data?.length) { semPermissao('inativar veículos'); return false; }
    agendarFetch();
    return true;
  }

  async function excluirVeiculos(lista) {
    if (!lista.length) return false;
    const nomes = lista.slice(0, 6).map((v) => `· ${v.placa} — ${v.modelo}`).join('\n');
    const resto = lista.length > 6 ? `\n· e mais ${lista.length - 6}` : '';
    const ok = await confirmar({
      titulo: `Excluir ${lista.length} ${lista.length === 1 ? 'veículo' : 'veículos'}?`,
      mensagem: `${nomes}${resto}\n\n`
        + 'Para apenas tirar da lista de disponíveis sem perder o cadastro, use Inativar.',
      textoConfirmar: 'Excluir',
    });
    if (!ok) return false;

    const ids = lista.map((v) => v.id);
    const res = await supabase.from('veiculos').delete().in('id', ids).select();
    if (res.error) { reportarErro('Erro ao excluir veículos', res.error); return false; }
    const apagados = res.data?.length || 0;
    if (!apagados) { semPermissao('excluir veículos'); return false; }
    if (apagados < ids.length) {
      reportarErro('Exclusão parcial', {
        message: `${apagados} de ${ids.length} foram excluídos. `
          + 'Os demais podem estar fora da sua permissão.',
      });
    }
    if (activeDrawer?.type === 'veiculo' && ids.includes(activeDrawer.item.id)) {
      setActiveDrawer(null);
    }
    agendarFetch();
    return true;
  }

  async function deleteVeiculo(itemId) {
    if (!(await confirmar({ titulo: 'Excluir este veículo?', textoConfirmar: 'Excluir' }))) return;
    const res = await supabase.from('veiculos').delete().eq('id', itemId).select();
    if (res.error) return reportarErro('Erro ao excluir Veículo', res.error);
    if (!res.data?.length) return semPermissao('excluir este veículo');
    {
      agendarFetch();
      if (activeDrawer?.type === 'veiculo' && activeDrawer.item.id === itemId) setActiveDrawer(null);
    }
  }

  /* Observação de uma falta já lançada (pela ficha). Encaixa a linha que
     voltou do banco na tela na hora; o tempo real só confirma. */
  async function salvarObservacaoFalta(id, texto) {
    const res = await supabase.from('faltas').update({ observacao: texto.trim() || null }).eq('id', id).select();
    if (res.error) { reportarErro('Erro ao salvar a observação', res.error); return false; }
    if (!res.data?.length) { semPermissao('mudar a observação desta falta'); return false; }
    setDb((atual) => ({ ...atual, faltas: aplicarEvento(atual.faltas, { eventType: 'UPDATE', new: res.data[0] }) }));
    return true;
  }

  async function deleteFalta(itemId) {
    if (!(await confirmar({ titulo: 'Excluir este registro de falta?', textoConfirmar: 'Excluir' }))) return;
    const res = await supabase.from('faltas').delete().eq('id', itemId).select();
    if (res.error) return reportarErro('Erro ao excluir Falta', res.error);
    if (!res.data?.length) return semPermissao('excluir este registro de falta');
    agendarFetch();
  }

  async function aprovarUsuario(id, novoCargo) {
   // Alterar 'cargo' direto na tabela é bloqueado pela RLS de propósito:
   // quem valida se você é admin tem que ser o servidor, não o React.
   const { error } = await supabase.rpc('definir_cargo_usuario', {
     uid: id,
     novo_cargo: novoCargo,
   });
   if (error) reportarErro('Erro ao alterar acesso', error);
   else {
     notificar({ mensagem: 'Acesso atualizado com sucesso!', variante: 'sucesso' });
     agendarFetch();
   }
  }

  if (isRecovering) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', background: 'var(--asfalto)', padding: '20px' }}>
        <div className="card" style={{ maxWidth: '400px', width: '100%', padding: '40px', textAlign: 'center', borderRadius: '25px' }}>
          <div style={{ fontSize: '40px', marginBottom: '10px' }}>🔑</div>
          <h2 style={{ marginBottom: '10px' }}>Nova Senha</h2>
          <p style={{ color: 'var(--tinta-media)', marginBottom: '25px', fontSize: '14px' }}>Digite a sua nova senha de acesso abaixo.</p>
          
          <input
            type="password"
            placeholder="Digite a nova senha"
            value={novaSenha}
            onChange={(e) => setNovaSenha(e.target.value)}
            style={{ width: '100%', marginBottom: '18px', textAlign: 'center', fontSize: '15px' }}
          />
          
          <button
            className="primary-btn full"
            style={{ borderRadius: '50px', padding: '12px', fontWeight: 'bold' }}
            onClick={async () => {
              if (novaSenha.length < 6) {
                notificar({ mensagem: 'A senha precisa ter pelo menos 6 caracteres!', variante: 'atencao' });
                return;
              }

              const { error } = await supabase.auth.updateUser({ password: novaSenha });

              if (error) {
                reportarErro('Erro ao salvar senha', error);
              } else {
                notificar({ mensagem: 'Senha atualizada com sucesso!', variante: 'sucesso' });
                window.location.hash = '';
                setIsRecovering(false);
              }
            }}
          >
            Salvar Senha e Entrar
          </button>
        </div>
      </div>
    );
  }

  if (!session) {
    return <Auth />;
  }

  if (userRole === 'pendente') {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '100vh', background: 'var(--asfalto)', padding: '20px' }}>
        <div className="card" style={{ textAlign: 'center', maxWidth: '400px', padding: '40px' }}>
          <div style={{ fontSize: '48px', marginBottom: '20px' }}>🔒</div>
          <h2>Aguardando Aprovação</h2>
          <p style={{ color: 'var(--tinta-media)', marginTop: '10px', marginBottom: '30px' }}>
            Sua conta foi criada, mas o acesso ao sistema Incovia precisa ser liberado por um Administrador. Por favor, aguarde.
          </p>
          <button 
            className="ghost-btn" 
            onClick={() => supabase.auth.signOut()}
            style={{ color: 'var(--erro-texto)' }}
          >
            Sair e voltar depois
          </button>
        </div>
      </div>
    );
  }

  /* Aviso de carga: "Carregando…" até a primeira carga chegar, e o aviso de
     falha com nova tentativa automática — a tela nunca fica vazia por erro. */
  const avisoCargaJsx = falhaCarga ? (
    <div className="aviso-carga erro" role="status">
      <span>Não consegui atualizar os dados. Tentando de novo em {falhaCarga.segundos} s…</span>
      <button type="button" onClick={() => fetchDatabaseRef.current()}>Tentar agora</button>
    </div>
  ) : !primeiraCarga ? (
    <div className="aviso-carga" role="status"><span className="giro" aria-hidden="true" />Carregando dados…</div>
  ) : null;

  /* Gaveta e janelas são as mesmas nas duas áreas (app do trecho e
     /administrativo): ficam numa variável e cada layout as coloca no lugar. */
  const drawerJsx = (activeDrawer && (
            <aside className="drawer">
              <div className="drawer-head between">
                <strong>
                  {activeDrawer.type === 'colaborador'
                    ? activeDrawer.item.nome
                    : activeDrawer.type === 'veiculo'
                    ? activeDrawer.item.placa
                    : activeDrawer.type === 'resumo-dia'
                    ? formatDateLabel(activeDrawer.date).full
                    : activeDrawer.item.tipoEquipe}
                </strong>
                <button className="icon-btn" onClick={() => setActiveDrawer(null)}>×</button>
              </div>

              {activeDrawer.type === 'resumo-dia' && (
                <ResumoDiaDrawer
                  date={activeDrawer.date}
                  db={dbTrecho}
                  maps={maps}
                  onGoToDate={() => {
                    setSelectedDate(activeDrawer.date);
                    changePage('programacao');
                  }}
                  onAbrirEquipe={(equipe) => {
                    changePage('programacao');
                    setSelectedDate(activeDrawer.date);
                    setFocoEquipeId(equipe.id);   // o quadro rola até ela e destaca
                  }}
                />
              )}

              {activeDrawer.type === 'colaborador' && (
                <ColaboradorDrawer
                  item={activeDrawer.item}
                  db={db}
                  docs={docs}
                  userRole={userRole}
                  podeDocs={podeDocs}
                  openEdit={() => openColaboradorModal(activeDrawer.item)}
                  openFalta={() => openFaltaModal({ ...emptyFalta(), colaboradorId: activeDrawer.item.id })}
                  openAtestado={(existente) => openAtestadoModal(activeDrawer.item.id, { existente })}
                  openFerias={(item) => openFeriasModal(activeDrawer.item.id, item)}
                  deleteFalta={deleteFalta}
                  salvarObservacaoFalta={salvarObservacaoFalta}
                  deleteFerias={deleteFerias}
                  abrirAtestadoArquivo={abrirAtestadoArquivo}
                  abrirFeriasArquivo={abrirFeriasArquivo}
                />
              )}

              {activeDrawer.type === 'veiculo' && (
                <VeiculoDrawer
                  item={activeDrawer.item}
                  db={db}
                  userRole={userRole}
                  openEdit={() => openVeiculoModal(activeDrawer.item)}
                />
              )}
            </aside>
          ));

  const painelEquipeJsx = modal === 'programacao' && (
    <PainelEquipe
      form={programacaoForm}
      setForm={setProgramacaoForm}
      original={programacaoOriginal}
      db={db}
      colaboradores={dbTrecho.colaboradores}
      veiculos={db.veiculos}
      tiposEquipe={valoresDe('tipo_servico')}
      motivos={valoresDe('motivo_nao_realizado')}
      maxMembros={regra('max_equipe')}
      disponivel={(c) => disponivelEm(db.historicoStatus, c, programacaoForm.data, primeiraAtividade)}
      somenteLeitura={programacaoSoLeitura}
      podeExcluir={userRole === 'admin'}
      onSalvar={saveProgramacao}
      onFechar={fecharPainelEquipe}
      onDuplicar={() => duplicateProgramacao(programacaoForm)}
      onExcluir={async () => { if (await deleteProgramacao(programacaoForm.id)) setModal(null); }}
    />
  );

  const modalJsx = (modal && modal !== 'programacao' && (
        <div className="modal-backdrop">
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <div className="drawer-head between">
              <strong>
                {modal === 'colaborador' && (area === 'administrativo'
                  ? (colaboradorForm.id ? 'Editar pessoa' : 'Nova pessoa')
                  : (colaboradorForm.id ? 'Editar Colaborador' : 'Novo Colaborador'))}
                {modal === 'veiculo' && (veiculoForm.id ? 'Editar Veículo' : 'Novo Veículo')}
                {modal === 'falta' && (faltaForm.id ? 'Editar Falta' : 'Registrar Falta')}
                {modal === 'atestado' && (atestadoForm.existente
                  ? (atestadoForm.tipo === 'licenca' ? 'Licença' : 'Atestado')
                  : 'Registrar atestado ou licença')}
                {modal === 'ferias' && (feriasForm.id ? 'Editar Férias' : 'Registrar Férias')}
                {modal === 'exportarModelo02' && 'Exportar Modelo 02'}
                {modal === 'exportarEquipes' && 'Exportar Modelo 04 — Equipes por período'}
              </strong>
              <button className="icon-btn" onClick={() => setModal(null)}>×</button>
            </div>

            {modal === 'colaborador' && (
              <div className="form-grid two">
                <Input label="Nome" value={colaboradorForm.nome} onChange={(v) => setColaboradorForm({ ...colaboradorForm, nome: v })} />
                {/* Setor decide onde a pessoa aparece: setor que "entra na
                    programação" (Parâmetros → Setores) vai para o quadro; os
                    outros só cadastro, Documentos, faltas e férias. Quem vai a
                    campo escolhe entre as funções de campo; fora, a função é
                    livre, com sugestões. */}
                <Select
                  label="Setor"
                  value={setorDe(colaboradorForm)}
                  onChange={(v) => setColaboradorForm((f) => ({
                    ...f,
                    setor: v,
                    funcao: setorEhCampo(v)
                      ? (funcoesDoSetor('trecho').includes(f.funcao) ? f.funcao : funcaoPadraoTrecho())
                      : (funcoesDoSetor('trecho').includes(f.funcao) ? '' : f.funcao),
                  }))}
                  // Setor desativado só aparece para quem já está nele.
                  options={listaSetores({ inativos: true })
                    .filter((x) => x.ativo || x.valor === setorDe(colaboradorForm))
                    .map((x) => ({ value: x.valor, label: x.rotulo }))}
                />
                {ehTrecho(colaboradorForm) ? (
                  <CampoFuncao
                    valor={colaboradorForm.funcao}
                    opcoes={funcoesDoSetor('trecho')}
                    podeCriar={userRole === 'admin' && parametros.status === 'ok'}
                    onMudar={(v) => setColaboradorForm((f) => ({ ...f, funcao: v }))}
                    onCriar={(nome) => criarFuncaoRapida(nome, 'trecho')}
                  />
                ) : (
                  <label>
                    <span>Função</span>
                    <input
                      list="funcoes-fora-trecho"
                      value={colaboradorForm.funcao || ''}
                      placeholder="Digite ou escolha…"
                      onChange={(e) => setColaboradorForm({ ...colaboradorForm, funcao: e.target.value })}
                    />
                    <datalist id="funcoes-fora-trecho">
                      {[...new Set([
                        ...funcoesDoSetor('fora'),
                        ...db.colaboradores.filter((c) => !ehTrecho(c)).map((c) => c.funcao),
                      ])].filter(Boolean).map((f) => <option key={f} value={f} />)}
                    </datalist>
                  </label>
                )}
                <Input 
                label="Apelido (Como aparecerá nos relatórios)" 
                value={colaboradorForm.apelido} 
                onChange={(v) => setColaboradorForm({ ...colaboradorForm, apelido: v })} 
              />
                <Input
                  label="Telefone"
                  value={colaboradorForm.telefone}
                  onChange={(v) => setColaboradorForm({ ...colaboradorForm, telefone: v })}
                />
                <Select
                  label="Status"
                  value={colaboradorForm.status}
                  onChange={(v) => setColaboradorForm({ ...colaboradorForm, status: v })}
                  options={[
                    { value: 'ativo', label: 'ativo' },
                    { value: 'inativo', label: 'inativo' },
                  ]}
                />
                <div className="full-row zona-foto-linha">
                  <Avatar
                    nome={colaboradorForm.nome}
                    url={colaboradorForm.fotoPreview || colaboradorForm.fotoUrl}
                    tamanho="big"
                  />
                  <div className="zona-foto-texto">
                    <strong>Foto</strong>
                    <span className="small-muted">
                      Opcional. Sem foto, aparecem as iniciais. A imagem é recortada
                      no centro e reduzida antes de enviar.
                    </span>
                    <div className="chips-row tight" style={{ marginTop: '8px' }}>
                      <label className="chip-btn" style={{ cursor: 'pointer' }}>
                        {colaboradorForm.fotoPreview || colaboradorForm.fotoUrl ? 'Trocar foto' : 'Escolher foto'}
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          style={{ display: 'none' }}
                          onChange={(e) => escolherFoto(e.target.files?.[0])}
                        />
                      </label>
                      {colaboradorForm.fotoPreview && (
                        <button
                          type="button"
                          className="chip-btn"
                          onClick={() =>
                            setColaboradorForm((f) => ({ ...f, fotoArquivo: null, fotoPreview: null }))
                          }
                        >
                          Desfazer
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                <div className="modal-actions full">
                  <button className="ghost-btn" onClick={() => setModal(null)} disabled={salvandoFoto}>Cancelar</button>
                  <button className="primary-btn" onClick={saveColaborador} disabled={salvandoFoto}>
                    {salvandoFoto ? 'Enviando foto...' : 'Salvar'}
                  </button>
                </div>
              </div>
            )}

            {modal === 'veiculo' && (
              <div className="form-grid two">
                <Input
                  label="Placa"
                  value={veiculoForm.placa}
                  onChange={(v) => setVeiculoForm({ ...veiculoForm, placa: v.toUpperCase() })}
                />
                <Input
                  label="Modelo"
                  value={veiculoForm.modelo}
                  onChange={(v) => setVeiculoForm({ ...veiculoForm, modelo: v })}
                />
                <Input
                  label="Ano"
                  type="number"
                  value={veiculoForm.ano}
                  onChange={(v) => setVeiculoForm({ ...veiculoForm, ano: Number(v) })}
                />
                <Select
                  label="Tipo"
                  value={veiculoForm.tipo}
                  onChange={(v) => setVeiculoForm({ ...veiculoForm, tipo: v })}
                  options={[...new Set([...valoresDe('tipo_veiculo'), veiculoForm.tipo].filter(Boolean))].map((x) => ({ value: x, label: x }))}
                />
                <Select
                  label="Status"
                  value={veiculoForm.status}
                  onChange={(v) => setVeiculoForm({ ...veiculoForm, status: v })}
                  options={[...new Set([...valoresDe('situacao_veiculo'), veiculoForm.status].filter(Boolean))].map((x) => ({ value: x, label: x }))}
                />
                <div className="modal-actions full">
                  <button className="ghost-btn" onClick={() => setModal(null)}>Cancelar</button>
                  <button className="primary-btn" onClick={saveVeiculo}>Salvar</button>
                </div>
              </div>
            )}

            {modal === 'falta' && (
              <div className="form-grid two">
                <Select
                  label="Colaborador"
                  value={faltaForm.colaboradorId || ''}
                  onChange={(v) => setFaltaForm({ ...faltaForm, colaboradorId: v })}
                  options={(area === 'administrativo' ? colaboradoresFora : dbTrecho.colaboradores)
                    .map((x) => ({ value: x.id, label: x.nome }))}
                  placeholder="Selecione"
                />
                <Input
                  label="Data"
                  type="date"
                  value={faltaForm.data}
                  onChange={(v) => setFaltaForm({ ...faltaForm, data: v })}
                />
                <Select
                  label="Motivo"
                  value={faltaForm.motivo}
                  onChange={(v) => setFaltaForm({ ...faltaForm, motivo: v })}
                  /* Mesma lista do quadro (lib/motivos.js) — antes era uma cópia à
                     parte, e motivo novo aparecia num lugar e não no outro.
                     Férias fica de fora: tem cadastro próprio ("Registrar férias"). */
                  options={motivosFalta()
                    .filter(([v]) => v !== 'ferias' && v !== 'atestado_medico')
                    .map(([value, label]) => ({ value, label }))}
                />
                {/* Falta antiga que já era "Atestado médico" continua mostrando o
                    motivo; nova não escolhe mais — atestado tem janela própria. */}
                <div className="full aviso-atestado">
                  {podeDocs ? (
                    <>
                      É atestado médico?{' '}
                      <button
                        type="button"
                        className="link-btn"
                        onClick={() => openAtestadoModal(faltaForm.colaboradorId, { dia: faltaForm.data })}
                      >
                        Registrar como atestado (com período e arquivo)
                      </button>
                    </>
                  ) : (
                    'Atestado médico é registrado pelo RH, com o período e o arquivo.'
                  )}
                </div>
                <TextArea
                  label="Observação"
                  value={faltaForm.observacao}
                  onChange={(v) => setFaltaForm({ ...faltaForm, observacao: v })}
                  full
                />
                <div className="modal-actions full">
                  <button className="ghost-btn" onClick={() => setModal(null)}>Cancelar</button>
                  <button className="primary-btn" onClick={saveFalta}>Salvar</button>
                </div>
              </div>
            )}

            {modal === 'atestado' && (() => {
              const f = atestadoForm;
              const set = (patch) => setAtestadoForm((a) => ({ ...a, ...patch }));
              const ehLic = f.tipo === 'licenca';
              const horas = f.duracao === 'horas';
              const fora = horas && f.hora_de && f.hora_ate && f.hora_de < f.hora_ate
                ? resumoHoras({ ausente_de: f.hora_de, ausente_ate: f.hora_ate }) : null;
              const nDias = !horas && f.emitido_em && f.valido_ate && f.valido_ate >= f.emitido_em
                ? Math.round((new Date(`${f.valido_ate}T12:00:00`) - new Date(`${f.emitido_em}T12:00:00`)) / 86400000) + 1 : null;
              return (
                <div className="form-grid two at-form">
                  {/* Atestado ou licença: o mesmo jeito de lançar — período (dias
                      ou horas) e o arquivo, na hora ou depois. As faltas o banco
                      gera sozinho (29-ausencia-horas-licencas.sql). */}
                  {!f.existente && (
                    <div className="at-seg full" role="radiogroup" aria-label="Tipo">
                      <button type="button" className={!ehLic ? 'on' : ''} onClick={() => set({ tipo: 'atestado' })}>Atestado médico</button>
                      <button type="button" className={ehLic ? 'on' : ''} onClick={() => set({ tipo: 'licenca' })}>Licença</button>
                    </div>
                  )}
                  <Select
                    label="Colaborador"
                    value={f.colaboradorId || ''}
                    onChange={(v) => set({ colaboradorId: v })}
                    options={db.colaboradores
                      .filter((x) => x.status !== 'inativo' || x.id === f.colaboradorId)
                      .map((x) => ({ value: x.id, label: x.nome }))}
                    placeholder="Selecione"
                    disabled={Boolean(f.existente)}
                    full
                  />
                  {ehLic && (
                    <div className="full">
                      <span className="at-rot">Tipo de licença</span>
                      <div className="at-chips">
                        {[...new Set([...valoresDe('tipo_licenca'), f.subtipo].filter(Boolean))].map((t) => (
                          <button key={t} type="button" className={`chip-btn${f.subtipo === t ? ' ativo' : ''}`} aria-pressed={f.subtipo === t}
                            onClick={() => set({ subtipo: t })}>{t}</button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="full">
                    <span className="at-rot">Duração</span>
                    <div className="at-seg" role="radiogroup" aria-label="Duração">
                      <button type="button" className={!horas ? 'on' : ''} onClick={() => set({ duracao: 'dias' })}>Dias inteiros</button>
                      <button type="button" className={horas ? 'on' : ''} onClick={() => set({ duracao: 'horas', valido_ate: f.emitido_em })}>Algumas horas</button>
                    </div>
                  </div>
                  {horas ? (
                    <div className="full at-horas">
                      <Input label="Dia" type="date" value={f.emitido_em} onChange={(v) => set({ emitido_em: v, valido_ate: v })} />
                      <Input label="Das" type="time" value={f.hora_de} onChange={(v) => set({ hora_de: v })} />
                      <Input label="Às" type="time" value={f.hora_ate} onChange={(v) => set({ hora_ate: v })} />
                    </div>
                  ) : (
                    <>
                      <Input label="Primeiro dia" type="date" value={f.emitido_em} onChange={(v) => set({ emitido_em: v })} />
                      <Input label="Último dia" type="date" value={f.valido_ate} onChange={(v) => set({ valido_ate: v })} />
                    </>
                  )}
                  <p className="small-muted full at-resumo">
                    {horas
                      ? (fora ? <>Fora <b>{fora.fora}</b> · <b>{fora.duracao}</b> do horário padrão — vira uma ausência de horas no dia, e a pessoa continua podendo ser escalada.</> : 'O fim precisa ser depois do início.')
                      : (nDias ? <><b>{nDias} {nDias === 1 ? 'dia' : 'dias'}</b> · a pessoa fica indisponível para equipes no período e cada dia entra como {ehLic ? '“Licença”' : '“Atestado”'} nas Ausências.</> : 'O último dia não pode vir antes do primeiro.')}
                  </p>
                  <TextArea label="Observação" value={f.observacao} onChange={(v) => set({ observacao: v })} full />
                  <label className="full">
                    <span>
                      {f.existente?.caminho
                        ? 'Trocar o arquivo (opcional) — PDF, JPG, PNG ou WEBP, até 15 MB'
                        : `Arquivo ${ehLic ? 'da licença (certidão, declaração…)' : 'do atestado'} — PDF, JPG, PNG ou WEBP, até 15 MB. Pode anexar depois.`}
                    </span>
                    <input
                      type="file"
                      accept="application/pdf,image/jpeg,image/png,image/webp"
                      onChange={(e) => set({ arquivo: e.target.files?.[0] || null })}
                    />
                  </label>
                  {erroAtestadoFerias && <div className="mut-erro full">{erroAtestadoFerias}</div>}
                  <div className="modal-actions full">
                    <button className="ghost-btn" onClick={() => setModal(null)} disabled={salvandoAtestadoFerias}>Cancelar</button>
                    <button className="primary-btn" onClick={saveAtestado} disabled={salvandoAtestadoFerias}>
                      {salvandoAtestadoFerias ? 'Salvando…' : 'Salvar'}
                    </button>
                  </div>
                </div>
              );
            })()}

            {modal === 'ferias' && (
              <div className="form-grid two">
                <p className="small-muted full">
                  A pessoa continua disponível para equipes — só ganha o anel amarelo
                  de aviso no card, com o período ao passar o mouse.
                </p>
                <Input
                  label="Início"
                  type="date"
                  value={feriasForm.data_inicio}
                  onChange={(v) => setFeriasForm({ ...feriasForm, data_inicio: v })}
                />
                <Input
                  label="Fim"
                  type="date"
                  value={feriasForm.data_fim}
                  onChange={(v) => setFeriasForm({ ...feriasForm, data_fim: v })}
                />
                <TextArea
                  label="Observação"
                  value={feriasForm.observacao}
                  onChange={(v) => setFeriasForm({ ...feriasForm, observacao: v })}
                  full
                />
                <label className="full">
                  <span>
                    {feriasForm.nome_arquivo
                      ? `Anexo — já tem "${feriasForm.nome_arquivo}". Escolha outro só se quiser substituir.`
                      : 'Anexo (opcional) — PDF, JPG, PNG ou WEBP, até 15 MB'}
                  </span>
                  <input
                    type="file"
                    accept="application/pdf,image/jpeg,image/png,image/webp"
                    onChange={(e) => setFeriasForm({ ...feriasForm, arquivo: e.target.files?.[0] || null })}
                  />
                </label>
                {erroAtestadoFerias && <div className="mut-erro full">{erroAtestadoFerias}</div>}
                <div className="modal-actions full">
                  <button className="ghost-btn" onClick={() => setModal(null)} disabled={salvandoAtestadoFerias}>Cancelar</button>
                  <button className="primary-btn" onClick={saveFerias} disabled={salvandoAtestadoFerias}>
                    {salvandoAtestadoFerias ? 'Salvando…' : 'Salvar'}
                  </button>
                </div>
              </div>
            )}

            {modal === 'exportarModelo02' && (
              <div className="form-grid two">
                <p className="small-muted full">
                  Selecione o período que deseja exportar. Escolhendo mais de um dia,
                  todos são reunidos no mesmo arquivo — uma aba por dia. Dias sem
                  programação são pulados automaticamente.
                </p>
                <Input
                  label="De"
                  type="date"
                  value={exportModelo02Form.de}
                  onChange={(v) => setExportModelo02Form({ ...exportModelo02Form, de: v })}
                />
                <Input
                  label="Até"
                  type="date"
                  value={exportModelo02Form.ate}
                  onChange={(v) => setExportModelo02Form({ ...exportModelo02Form, ate: v })}
                />
                <div className="modal-actions full">
                  <button className="ghost-btn" onClick={() => setModal(null)} disabled={exportandoModelo02}>Cancelar</button>
                  <button className="primary-btn" onClick={exportarModelo02Intervalo} disabled={exportandoModelo02}>
                    {exportandoModelo02 ? 'Exportando…' : 'Exportar'}
                  </button>
                </div>
              </div>
            )}

            {modal === 'exportarEquipes' && (
              <div className="form-grid two">
                <p className="small-muted full">
                  Um Excel com todas as equipes de cada dia do período e o nome de quem
                  estava em cada uma. Três abas: <b>Por dia</b>, <b>Por colaborador</b> (com
                  filtro) e <b>Resumo</b> (dias em equipe de cada pessoa). Equipes não
                  realizadas entram marcadas, com o motivo.
                </p>
                <div className="full exp-atalhos">
                  <button type="button" className="ghost-btn" onClick={() => setExportEquipesForm(periodoDe('semana', selectedDate))}>Semana de {selectedDate.slice(8, 10)}/{selectedDate.slice(5, 7)}</button>
                  <button type="button" className="ghost-btn" onClick={() => setExportEquipesForm(periodoDe('mes', selectedDate))}>Mês inteiro</button>
                </div>
                <Input
                  label="De"
                  type="date"
                  value={exportEquipesForm.de}
                  onChange={(v) => setExportEquipesForm({ ...exportEquipesForm, de: v })}
                />
                <Input
                  label="Até"
                  type="date"
                  value={exportEquipesForm.ate}
                  onChange={(v) => setExportEquipesForm({ ...exportEquipesForm, ate: v })}
                />
                <div className="modal-actions full">
                  <button className="ghost-btn" onClick={() => setModal(null)} disabled={exportandoEquipes}>Cancelar</button>
                  <button className="primary-btn" onClick={exportarEquipesPeriodo} disabled={exportandoEquipes}>
                    {exportandoEquipes ? 'Exportando…' : 'Exportar'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      ));

  if (area === 'administrativo') {
    // Entram admin e RH — os dois cargos que veem documentos (LGPD).
    if (!userRole) return <div className="adm-carregando">Carregando…</div>;
    if (!podeDocs) {
      return (
        <div className="adm-sem-acesso">
          <b>Esta área ainda não está liberada para o seu usuário.</b>
          <span>Fale com o administrador do Incovia.</span>
          <button type="button" className="ghost-btn" onClick={() => irParaArea('app')}>Ir para o Incovia</button>
        </div>
      );
    }
    const perfil = db.perfis.find((x) => x.id === session?.user?.id);
    return (
      <>
        <Administrativo
          pessoas={colaboradoresFora}
          pessoasTrecho={dbTrecho.colaboradores}
          tipos={docs.tipos}
          documentos={docs.documentos}
          pendencias={docs.pendencias}
          faltas={db.faltas}
          ferias={db.ferias || []}
          quem={session?.user?.id || null}
          nomeUsuario={perfil?.nome || session?.user?.email || ''}
          cargo={userRole}
          podeVerApp={vePainel}
          podeEditar={podeDocs}
          gaveta={drawerJsx}
          gavetaAberta={Boolean(activeDrawer)}
          onNovaPessoa={(s) => openColaboradorModal(null, s || listaSetores().find((x) => !x.campo)?.valor || 'escritorio')}
          onEditar={(p) => openColaboradorModal(p)}
          onVerFicha={(p) => setActiveDrawer({ type: 'colaborador', item: p })}
          onRegistrarFalta={() => openFaltaModal()}
          onRegistrarAtestado={podeDocs ? () => openAtestadoModal(null) : null}
          onSalvarDocumento={salvarDocumento}
          onRemoverDocumento={removerDocumento}
          onSalvarValidade={salvarValidade}
          onRecarregar={fetchDocumentos}
          onVoltarAoApp={() => irParaArea('app')}
          onSair={() => supabase.auth.signOut()}
        />
        {modalJsx}
        {painelEquipeJsx}
        {avisoCargaJsx}
      </>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <img className="brand-logo" src="/icon-192.png" alt="Incovia" />
          <div>
            <h1>Incovia</h1>
            <p>Gestão de Equipes</p>
          </div>
        </div>

        {/* Menu em grupos que recolhem pela setinha (GrupoMenu, no fim do
            arquivo). Fechado, o grupo mostra a soma dos alertas de dentro;
            o grupo da tela aberta abre sozinho. */}
        <nav className="menu menu-grupos">
          <GrupoMenu
            id="sinalizacao"
            titulo="Sinalização"
            ativo={['programacao', 'calendario', 'apontamentos', 'conferencia', 'relatorios', 'historico'].includes(page)}
            selo={userRole === 'admin' ? nRepetidas : 0}
          >
            <NavButton active={page === 'programacao'} onClick={() => changePage('programacao')}>Programação</NavButton>
            <NavButton active={page === 'calendario'} onClick={() => changePage('calendario')}>Calendários</NavButton>
            {vePainel && <NavButton active={page === 'apontamentos'} onClick={() => changePage('apontamentos')}>Apontamentos</NavButton>}
            {userRole === 'admin' && (
              <NavButton active={page === 'conferencia'} onClick={() => changePage('conferencia')}>
                Conferência
                {nRepetidas > 0 && <span className="nav-selo">{nRepetidas}</span>}
              </NavButton>
            )}
            {vePainel && <NavButton active={page === 'relatorios'} onClick={() => changePage('relatorios')}>Relatórios</NavButton>}
            {vePainel && <NavButton active={page === 'historico'} onClick={() => changePage('historico')}>Histórico</NavButton>}
          </GrupoMenu>

          {vePainel && (
            <GrupoMenu
              id="pessoas"
              titulo="Pessoas"
              ativo={['colaboradores', 'documentos', 'integracoes'].includes(page)}
              selo={podeDocs ? pendenciasGraves + pendenciasFora.filter((p) => p.urgencia <= 2).length : 0}
            >
              <NavButton active={page === 'colaboradores'} onClick={() => changePage('colaboradores')}>Colaboradores</NavButton>
              {podeDocs && (
                <NavButton active={page === 'documentos'} onClick={() => changePage('documentos')}>
                  Documentos
                  {/* O número no menu é o ponto do desenho: o prazo cobra
                      sozinho, sem depender de alguém lembrar de abrir a aba. */}
                  {pendenciasGraves > 0 && <span className="nav-selo">{pendenciasGraves}</span>}
                </NavButton>
              )}
              <NavButton active={page === 'integracoes'} onClick={() => changePage('integracoes')}>Integrações</NavButton>
              {/* A área do escritório tem endereço e layout próprios. */}
              {podeDocs && (
                <NavButton active={false} onClick={() => irParaArea('administrativo')}>
                  Administrativo ↗
                  {pendenciasFora.filter((p) => p.urgencia <= 2).length > 0 && (
                    <span className="nav-selo">{pendenciasFora.filter((p) => p.urgencia <= 2).length}</span>
                  )}
                </NavButton>
              )}
            </GrupoMenu>
          )}

          {vePainel && (
            <GrupoMenu id="cadastros" titulo="Cadastros" ativo={['contratos', 'veiculos'].includes(page)}>
              {(userRole === 'admin' || ehRH) && (
                <NavButton active={page === 'contratos'} onClick={() => changePage('contratos')}>Contratantes</NavButton>
              )}
              <NavButton active={page === 'veiculos'} onClick={() => changePage('veiculos')}>Veículos</NavButton>
            </GrupoMenu>
          )}

          {/* RH entra em Parâmetros só para a parte de pessoal (documentos
              exigidos, tipos de licença, motivos de ausência). */}
          {(userRole === 'admin' || ehRH) && (
            <GrupoMenu
              id="sistema"
              titulo="Sistema"
              ativo={['parametros', 'acessos'].includes(page)}
              selo={ehAdmin && parametros.status === 'sem-tabela' ? 1 : 0}
            >
              <NavButton active={page === 'parametros'} onClick={() => changePage('parametros')}>
                Parâmetros
                {parametros.status === 'sem-tabela' && <span className="nav-selo" title="Falta rodar o 28-parametros.sql">!</span>}
              </NavButton>
              {userRole === 'admin' && (
                <NavButton active={page === 'acessos'} onClick={() => changePage('acessos')}>Aprovações</NavButton>
              )}
            </GrupoMenu>
          )}
        </nav>

        <div className="sidebar-bottom">
          <button 
            className="ghost-btn logout-btn" onClick={() => supabase.auth.signOut()} title="Sair do sistema"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"></path>
              <polyline points="16 17 21 12 16 7"></polyline>
              <line x1="21" y1="12" x2="9" y2="12"></line>
            </svg>
            <span className="logout-text">Sair</span>
          </button>
        </div>
      </aside>

      <main className="main-area">
        <header className="topbar">
          <div>
            <span className="eyebrow">Painel Operacional</span>
            <strong>Incovia</strong>
          </div>

          <div className="topbar-actions">
            {page === 'programacao' && (
              <>
                {userRole !== 'visualizador' && (
                  <>
                    <button className="ghost-btn" onClick={() => exportProgramacaoXlsx(dbTrecho, selectedDate)}>
                      Exportar Modelo 01
                    </button>
                    <button
                      className="ghost-btn"
                      onClick={() => {
                        setExportModelo02Form({ de: selectedDate, ate: selectedDate });
                        setModal('exportarModelo02');
                      }}
                    >
                      Exportar Modelo 02
                    </button>
                    <button className="ghost-btn" onClick={() => exportProgramacaoPdfModelo03(dbTrecho, selectedDate)}>
                      Exportar Modelo 03
                    </button>
                    <button
                      className="ghost-btn"
                      title="Equipes por período: todas as equipes de cada dia e quem estava nelas"
                      onClick={() => {
                        setExportEquipesForm(periodoDe('semana', selectedDate));
                        setModal('exportarEquipes');
                      }}
                    >
                      Exportar Modelo 04
                    </button>
                  </>
                )}
                
                {(userRole === 'admin' || userRole === 'editor') && (
                  <button className="primary-btn" onClick={() => openProgramacaoModal()}>
                    + Nova Programação
                  </button>
                )}
              </>
            )}

            {page === 'colaboradores' && (
          <>
            <button className="ghost-btn" onClick={() => exportPessoasXlsx(db)}>
              Exportar Colaboradores
            </button>
            {(userRole === 'admin' || userRole === 'editor' || ehRH) && (
              <>
                <button className="ghost-btn" onClick={() => openFaltaModal()}>
                  Registrar Falta
                </button>
                <button className="primary-btn" onClick={() => openColaboradorModal()}>
                  + Novo
                </button>
              </>
            )}
          </>
          )}

            {page === 'veiculos' && (
              <>
                <button className="ghost-btn" onClick={() => exportVeiculosXlsx(db)}>
                  Exportar Veículos
                </button>
                {(userRole?.toLowerCase() === 'admin' || userRole?.toLowerCase() === 'editor') && (
                <button className="primary-btn" onClick={() => openVeiculoModal()}>
                  + Novo Veículo
                </button>
                )}
              </>
            )}

            {page === 'historico' && (
              <button className="ghost-btn" onClick={() => exportHistoricoXlsx(db)}>
                Exportar Histórico
              </button>
            )}
          </div>
        </header>

        <div className={`content-grid ${activeDrawer ? 'with-drawer' : ''}`}>
          <section className="content-column">

            {page === 'apontamentos' && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Apontamentos</h2>
                    <p>Importe o boletim do Kartado e concilie com as equipes</p>
                  </div>
                </div>
                <Apontamentos
                  db={db}
                  maps={maps}
                  podeEditar={userRole === 'admin' || userRole === 'editor'}
                  onLancar={lancarApontamento}
                  onDesfazer={desfazerApontamento}
                />
              </>
            )}

            {page === 'relatorios' && vePainel && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Relatórios</h2>
                    <p>Onde cada equipe esteve e como andam as faltas</p>
                  </div>
                </div>
                <Relatorios
                  onAbrirEquipe={(equipe) => {
                    // mesmo caminho do painel do Calendário: troca de tela, vai pro
                    // dia certo e o quadro rola até a equipe e destaca
                    changePage('programacao');
                    setSelectedDate(equipe.data);
                    setFocoEquipeId(equipe.id);
                  }}
                  colaboradores={dbTrecho.colaboradores}
                  programacoes={db.programacoes}
                  faltas={dbTrecho.faltas}
                  concessionarias={db.concessionarias}
                  contratos={db.contratos}
                />
              </>
            )}

            {page === 'conferencia' && userRole === 'admin' && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Conferência de dados</h2>
                    <p>O que parece fora do lugar no histórico. Arrumar aqui deixa os Relatórios e os exports certos.</p>
                  </div>
                </div>
                <Conferencia
                  db={db}
                  onAbrirDia={abrirDiaNaProgramacao}
                  onExcluirCopias={excluirCopiasRepetidas}
                  onLigarContrato={ligarObrasAoContrato}
                />
              </>
            )}

            {page === 'contratos' && (userRole === 'admin' || ehRH) && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Contratantes</h2>
                    <p>As empresas e os contratos que a programação usa</p>
                  </div>
                </div>
                <Contratos
                  concessionarias={db.concessionarias}
                  contratos={db.contratos}
                  programacoes={db.programacoes}
                  podeEditar={userRole === 'admin'}
                  onSalvarConcessionaria={salvarConcessionaria}
                  onSalvarContrato={salvarContrato}
                  onExcluirContratos={excluirContratos}
                  onExcluirConcessionarias={excluirConcessionarias}
                  onJuntarConcessionarias={juntarConcessionarias}
                  onVincularTexto={vincularTexto}
                />
              </>
            )}

            {page === 'integracoes' && vePainel && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Integrações</h2>
                    <p>Quem já passou pela integração de segurança de cada contrato</p>
                  </div>
                </div>
                <Integracoes
                  colaboradores={dbTrecho.colaboradores}
                  contratos={db.contratos}
                  concessionarias={db.concessionarias}
                  gruposIntegracao={db.gruposIntegracao}
                  gruposIntegracaoContratos={db.gruposIntegracaoContratos}
                  integracoes={db.integracoes}
                  podeEditar={userRole === 'admin' || userRole === 'editor'}
                  ehAdmin={userRole === 'admin'}
                  onIntegrar={integrarColaborador}
                  onRemoverIntegracao={removerIntegracao}
                  onSalvarValidade={salvarValidadeIntegracao}
                  onCriarGrupo={criarGrupoIntegracao}
                  onDesfazerGrupo={desfazerGrupoIntegracao}
                  onMudarEmpresa={mudarEmpresaIntegracao}
                />
              </>
            )}

            {page === 'documentos' && podeDocs && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Documentos</h2>
                    <p>Validades, pendências e a conferência da pasta de cada um</p>
                  </div>
                </div>
                <Documentos
                  key={docPessoa || 'fila'}
                  colaboradores={dbTrecho.colaboradores}
                  tipos={docs.tipos}
                  documentos={docs.documentos}
                  pendencias={pendenciasTrecho}
                  quem={session?.user?.id || null}
                  pessoaInicial={docPessoa}
                  onSalvarDocumento={salvarDocumento}
                  onRemoverDocumento={removerDocumento}
                  onSalvarValidade={salvarValidade}
                  onRecarregar={fetchDocumentos}
                />
              </>
            )}

            {page === 'calendario' && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Visão Geral</h2>
                    <p>Resumo mensal de programações e faltas</p>
                  </div>
                </div>

                <div className="date-card" style={{ marginBottom: '20px' }}>
                  <button className="icon-btn" onClick={prevMonth}>‹</button>
                  <div>
                    <h3 className="capitalize">
                      {calendarMonth.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}
                    </h3>
                  </div>
                  <button className="icon-btn" onClick={nextMonth}>›</button>
                </div>

                <div className="calendar-grid">
                  {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(dia => (
                    <div key={dia} className="calendar-header">{dia}</div>
                  ))}
                  
                  {calendarDays.map((dateStr, index) => {
                    if (!dateStr) return <div key={`empty-${index}`} />;

                    const dayObj = new Date(`${dateStr}T12:00:00`);
                    const isToday = dateStr === today();
                    const isSelected = activeDrawer?.type === 'resumo-dia' && activeDrawer.date === dateStr;
                    
                    const progsNoDia = db.programacoes.filter(p => p.data === dateStr);
                    const faltasNoDia = dbTrecho.faltas.filter(f => f.data === dateStr);

                    return (
                      <div 
                        key={dateStr} 
                        className={`calendar-day ${isToday ? 'today' : ''} ${isSelected ? 'selected' : ''}`}
                        onClick={() => setActiveDrawer({ type: 'resumo-dia', date: dateStr })}
                      >
                        <div className="day-number">
                          {dayObj.getDate()}
                        </div>
                        
                        <div className="calendar-tags">
                          {progsNoDia.length > 0 && (
                            <span className="tag success" title={`${progsNoDia.length} equipes`}>
                              {progsNoDia.length} eqp
                            </span>
                          )}
                          {faltasNoDia.length > 0 && (
                            <span className="tag danger-cal" title={`${faltasNoDia.length} faltas`}>
                              {faltasNoDia.length} falt
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
              {page === 'parametros' && (userRole === 'admin' || ehRH) && (
                <Parametros
                  status={parametros.status}
                  linhas={parametros}
                  db={db}
                  documentos={docs.documentos}
                  tipos={docs.tipos}
                  soPessoal={!ehAdmin}
                  onDocsMudaram={agendarFetchDocs}
                  onRecarregar={carregarParametros}
                  onDadosMudaram={() => { agendarFetch(null, { completa: true }); if (podeDocs) agendarFetchDocs(); }}
                />
              )}
              {page === 'acessos' && userRole === 'admin' && (
              <>
              <div className="page-head" style={{ marginTop: '40px' }}>
              <div>
                <h2>Usuários Ativos</h2>
                <p>Gerencie o nível de acesso de cada colaborador</p>
              </div>
              </div>

              <div className="cards-grid three">
              {db.perfis.map((perfil) => (
                <div key={perfil.id} className="card">
                  <div className="card-header between">
                    <div>
                      <strong>{perfil.nome || 'Sem Nome'}</strong>
                      <div className="meta-row">{perfil.email}</div>
                    </div>
                    <span className={`tag ${
                      perfil.cargo === 'admin' ? 'danger' : 
                      perfil.cargo === 'editor' ? 'primary' : 
                      perfil.cargo === 'pendente' ? 'warning' : 'success'
                    }`}>
                      {perfil.cargo || 'pendente'}
                    </span>
                  </div>

                  <div className="section-line" />

                  <div className="card-actions full" style={{ padding: '10px' }}>
                    <select 
                      value={perfil.cargo || 'pendente'} 
                       style={{ 
                        width: '100%', 
                        padding: '10px 15px', 
                        borderRadius: '50px',
                        border: '1px solid var(--faixa-texto)',
                        backgroundColor: 'var(--faixa-fundo)',
                        color: 'var(--faixa-texto)',
                        fontWeight: 'bold',
                        cursor: 'pointer',
                        outline: 'none',
                        textAlign: 'center'
                      }}
                      onChange={(e) => aprovarUsuario(perfil.id, e.target.value)}
                      disabled={perfil.id === session?.user?.id}
                    >
                      <option value="pendente">Pendente (Aguardando)</option>
                      <option value="visualizador">Visualizador</option>
                      <option value="editor">Editor</option>
                      <option value="rh">RH (documentos e pessoas)</option>
                      <option value="admin">Admin</option>
                    </select>
                      <button
                        className="ghost-btn full"
                        style={{ borderRadius: '50px' }}
                        onClick={() => enviarEmailReset(perfil.email)}
                      >
                        Enviar link de nova senha
                      </button>

                      {perfil.id !== session?.user?.id && (
                        <button
                          className="ghost-btn full"
                          style={{
                            color: 'var(--erro-texto)',
                            borderColor: 'var(--erro-texto)',
                            backgroundColor: 'var(--erro-fundo)',
                            borderRadius: '50px'
                          }}
                          onClick={() => deletePerfil(perfil.id)}
                        >
                          Excluir Usuário
                        </button>
                      )}
                  </div>
                </div>
              ))}
              </div>
              </>
              )}

            {page === 'programacao' && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Programação Diária</h2>
                    <p>Monte e gerencie as equipes de campo</p>
                  </div>
                </div>

                {/* Faixa de aviso: só link, nunca formulário. Quem está montando
                    a programação das 6h não vai parar para cadastrar validade —
                    mas precisa saber, antes de escalar, que tem gente com NR
                    vencida. */}
                {podeDocs && pendenciasGraves > 0 && (
                  <button
                    type="button"
                    className="aviso-faixa clicavel"
                    onClick={() => changePage('documentos')}
                  >
                    <b>{pendenciasGraves}</b>
                    {pendenciasGraves === 1
                      ? ' documento vencido ou nunca entregue'
                      : ' documentos vencidos ou nunca entregues'}
                    <span className="ir">ver em Documentos →</span>
                  </button>
                )}

                {/* Baixa pendente: amarelo (pendência), não vermelho
                    (impedimento). Cada dia é um atalho pro quadro daquele dia. */}
                {(userRole === 'admin' || userRole === 'editor') && semBaixa.total > 0 && (
                  <div className="aviso-faixa atencao sem-baixa">
                    <span className="sb-txt">
                      <b>{semBaixa.total}</b>
                      {semBaixa.total === 1
                        ? ' equipe de dia anterior ainda está como '
                        : ' equipes de dias anteriores ainda estão como '}
                      <i>Em campo</i>
                    </span>
                    <span className="sb-dias">
                      {semBaixa.dias.slice(0, 6).map(([dia, n]) => (
                        <button
                          type="button"
                          key={dia}
                          className={`sb-dia${dia === selectedDate ? ' on' : ''}`}
                          onClick={() => { setSelectedDate(dia); }}
                          title={`Abrir o quadro de ${dia.slice(8, 10)}/${dia.slice(5, 7)}`}
                        >
                          {dia.slice(8, 10)}/{dia.slice(5, 7)} <i>{n}</i>
                        </button>
                      ))}
                      {semBaixa.dias.length > 6 && (
                        <span className="sb-mais">+{semBaixa.dias.length - 6} dias</span>
                      )}
                    </span>
                  </div>
                )}

                {/* Fita do dia: navegação e contadores na mesma linha. Antes
                    eram dois blocos de 198px para mostrar dois números que já
                    apareciam repetidos logo abaixo, no quadro. */}
                <div className="fita-dia">
                  <span className="fd-nav">
                    <SeletorData
                      data={selectedDate}
                      onMudar={irParaDia}
                      diasComProgramacao={diasComProgramacao}
                      diasSemBaixa={diasSemBaixaTodos}
                    />
                  </span>

                  <span className="fd-risco" />

                  <span className="fd-contas">
                    {/* zero fica apagado de propósito: "0 equipes" não pede
                        ação nenhuma e não deve competir com o que pede. */}
                    <Pastilha n={programacoesDoDia.length} rotulo="equipes" />
                    <Pastilha n={resumoDia.pessoasEscaladas} rotulo="escalados" />
                    <Pastilha n={resumoDia.pessoasLivres.length} rotulo="livres" tom="destaque" />
                    <Pastilha n={resumoDia.veiculosLivres.length} rotulo="veíc. parados" />
                    {resumoDia.faltosos.size - resumoDia.parciais.size > 0 && (
                      <Pastilha
                        n={resumoDia.faltosos.size - resumoDia.parciais.size}
                        rotulo={resumoDia.faltosos.size - resumoDia.parciais.size === 1 ? 'ausência' : 'ausências'}
                        tom="alerta"
                      />
                    )}
                    {resumoDia.parciais.size > 0 && (
                      <Pastilha n={resumoDia.parciais.size} rotulo="meio período" tom="alerta" />
                    )}
                    {resumoDia.noPatio.size > 0 && (
                      <Pastilha n={resumoDia.noPatio.size} rotulo="no pátio" />
                    )}
                  </span>

                  {selectedDate !== today() && (
                    <button
                      className="fd-hoje"
                      onClick={() => { setSelectedDate(today()); }}
                    >
                      Hoje
                    </button>
                  )}
                </div>

                {/* O quadro substitui a grade de cartões como forma de MONTAR o dia.
                    Os cartões continuam existindo, mas só para a equipe aberta —
                    é ali que se edita status, horários e observações. */}
                <QuadroDia
                  db={dbTrecho}
                  maps={maps}
                  selectedDate={selectedDate}
                  focoEquipeId={focoEquipeId}
                  onFocoFeito={() => setFocoEquipeId(null)}
                  podeEditar={userRole === 'admin' || userRole === 'editor'}
                  tiposEquipe={valoresDe('tipo_servico')}
                  onAdicionarMembro={adicionarMembro}
                  onDefinirEncarregado={definirEncarregado}
                  onRemoverMembro={removerMembro}
                  onRemoverEncarregado={removerEncarregado}
                  onAdicionarVeiculo={adicionarVeiculo}
                  onRemoverVeiculo={removerVeiculo}
                  onCriarRapida={criarProgramacaoRapida}
                  onAbrirEquipe={(eq) => openProgramacaoModal(eq, { leitura: !(userRole === 'admin' || userRole === 'editor') })}
                  onEditarEquipe={openProgramacaoModal}
                  onNovaEquipe={() => openProgramacaoModal()}
                  onCopiar={copiarProgramacoes}
                  onAlternarApontamento={alternarApontamento}
                  onAoPatio={adicionarAoPatio}
                  onTirarDoPatio={removerDoPatio}
                  onRegistrarFalta={registrarFalta}
                  onRegistrarAtestado={podeDocs ? (pessoaId) => openAtestadoModal(pessoaId, { dia: selectedDate }) : null}
                  onRemoverFalta={removerFalta}
                  onSalvarFaltaParcial={salvarFaltaParcial}
                  onSalvarAusenciaHoras={salvarAusenciaHoras}
                  onRemoverAusenciaHoras={removerAusenciaHoras}
                  podeAtestado={podeDocs}
                  onRemoverFaltaParcial={removerFaltaParcial}
                  onMudarStatus={mudarStatusEquipe}
                  podeMudarStatus={userRole === 'admin'}
                  podeExcluir={userRole === 'admin'}
                  onExcluir={excluirProgramacoes}
                />

              </>
            )}

            {page === 'colaboradores' && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Colaboradores</h2>
                    <p>{dbTrecho.colaboradores.length} cadastrados no trecho</p>
                  </div>
                </div>
                <SearchBox value={search} onChange={setSearch} placeholder="Buscar por nome ou função..." />
                {colabsMarcados.length > 0 && (
                  <div className="barra-sel solta">
                    <span>
                      {colabsMarcados.length}{' '}
                      {colabsMarcados.length === 1 ? 'selecionado' : 'selecionados'}
                      {colabsAtivosMarcados.length !== colabsMarcados.length && (
                        <span className="sel-nota">
                          {' · '}
                          {colabsMarcados.length - colabsAtivosMarcados.length} já inativo(s)
                        </span>
                      )}
                    </span>
                    <div className="chips-row tight">
                      <button className="chip-btn" onClick={() => setColabsSel({})}>Limpar</button>
                      {/* Suspenso quando não há ninguém ativo na seleção: o botão
                          não teria efeito nenhum e o clique só geraria dúvida. */}
                      <button
                        className="chip-btn"
                        disabled={colabsAtivosMarcados.length === 0}
                        title={colabsAtivosMarcados.length === 0
                          ? 'Todos os selecionados já estão inativos'
                          : `Inativar ${colabsAtivosMarcados.length}`}
                        onClick={async () => {
                          const feito = await inativarColaboradores(colabsMarcados);
                          if (feito) setColabsSel({});
                        }}
                      >
                        Inativar
                      </button>
                      <button
                        className="chip-btn perigo"
                        onClick={async () => {
                          const feito = await excluirColaboradores(colabsMarcados);
                          if (feito) setColabsSel({});
                        }}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                )}

                <div className="cards-grid three">
                  {filteredColaboradores.map((item) => (
                    <FichaColaborador
                      key={item.id}
                      item={item}
                      ehAdmin={userRole === 'admin'}
                      podeCadastro={userRole === 'admin' || ehRH}
                      selecionado={Boolean(colabsSel[item.id])}
                      onSelecionar={(id) => setColabsSel((s) => ({ ...s, [id]: !s[id] }))}
                      onVer={(c) => setActiveDrawer({ type: 'colaborador', item: c })}
                      pendencias={pendenciasPorPessoa[item.id] || 0}
                      onDocumentos={(c) => { setDocPessoa(c.id); changePage('documentos'); }}
                      onEditar={openColaboradorModal}
                      onAlternarAtivo={alternarAtivoColaborador}
                      onExcluir={(c) => deleteColaborador(c.id)}
                    />
                  ))}
                </div>
              </>
            )}

            {page === 'veiculos' && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Veículos</h2>
                    <p>{db.veiculos.length} cadastrados</p>
                  </div>
                </div>
                <SearchBox value={search} onChange={setSearch} placeholder="Buscar por placa ou modelo..." />
                {veicsMarcados.length > 0 && (
                  <div className="barra-sel solta">
                    <span>
                      {veicsMarcados.length}{' '}
                      {veicsMarcados.length === 1 ? 'selecionado' : 'selecionados'}
                      {veicsAtivosMarcados.length !== veicsMarcados.length && (
                        <span className="sel-nota">
                          {' · '}
                          {veicsMarcados.length - veicsAtivosMarcados.length} já inativo(s)
                        </span>
                      )}
                    </span>
                    <div className="chips-row tight">
                      <button className="chip-btn" onClick={() => setVeicsSel({})}>Limpar</button>
                      <button
                        className="chip-btn"
                        disabled={veicsAtivosMarcados.length === 0}
                        title={veicsAtivosMarcados.length === 0
                          ? 'Todos os selecionados já estão inativos'
                          : `Inativar ${veicsAtivosMarcados.length}`}
                        onClick={async () => {
                          const feito = await inativarVeiculos(veicsMarcados);
                          if (feito) setVeicsSel({});
                        }}
                      >
                        Inativar
                      </button>
                      <button
                        className="chip-btn perigo"
                        onClick={async () => {
                          const feito = await excluirVeiculos(veicsMarcados);
                          if (feito) setVeicsSel({});
                        }}
                      >
                        Excluir
                      </button>
                    </div>
                  </div>
                )}

                <div className="cards-grid three">
                  {filteredVeiculos.map((item) => (
                    <FichaVeiculo
                      key={item.id}
                      item={item}
                      ehAdmin={userRole === 'admin'}
                      selecionado={Boolean(veicsSel[item.id])}
                      onSelecionar={(id) => setVeicsSel((s) => ({ ...s, [id]: !s[id] }))}
                      onVer={(v) => setActiveDrawer({ type: 'veiculo', item: v })}
                      onEditar={openVeiculoModal}
                      onAlternarAtivo={alternarAtivoVeiculo}
                      onExcluir={(v) => deleteVeiculo(v.id)}
                      classeStatus={statusVeiculoClasse(item.status)}
                      classeTag={tagVeiculo(item.status)}
                      icone={iconeVeiculo(item.tipo)}
                    />
                  ))}
                </div>
              </>
            )}

            {page === 'historico' && (
              <>
                <div className="page-head">
                  <div>
                    <h2>Histórico</h2>
                    <p>Acompanhe escalas e faltas</p>
                  </div>
                </div>
                <div className="stats-grid three">
                  <StatCard number={dbTrecho.colaboradores.length} label="Colaboradores" />
                  <StatCard number={db.programacoes.length} label="Total Escalas" subtle />
                  <StatCard number={db.faltas.length} label="Total Faltas" danger />
                </div>
                <SearchBox value={search} onChange={setSearch} placeholder="Buscar colaborador..." />
                <div className="history-list">
                  {historyItems.map((item) => (
                    <div key={item.id} className="history-row">
                      <div className="title-row">
                        <Avatar nome={item.nome} url={item.fotoUrl} />
                        <div>
                          <strong>{item.nome}</strong>
                          <div className="meta-row">
                            {item.escalas} escalas · {item.faltas} faltas · {item.ultimaEscala?.cidade || 'sem cidade'}
                          </div>
                        </div>
                      </div>
                      <div className="history-actions">
                        <span className="small-muted">
                          Última escala {item.ultimaEscala?.data ? new Date(`${item.ultimaEscala.data}T12:00:00`).toLocaleDateString('pt-BR') : '-'}
                        </span>
                        <button className="ghost-btn" onClick={() => setActiveDrawer({ type: 'colaborador', item })}>Abrir</button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </section>

          {drawerJsx}
        </div>
      </main>

      {modalJsx}
        {painelEquipeJsx}
      {avisoCargaJsx}
    </div>
  );
}

/* Grupo do menu lateral, com setinha. Lembra aberto/fechado neste navegador;
   abre sozinho quando a tela atual é de dentro dele. Sem item visível (cargo
   sem acesso a nenhum), não aparece. */
function GrupoMenu({ id, titulo, ativo = false, selo = 0, children }) {
  const chave = `incovia:menu:${id}`;
  const [aberto, setAberto] = useState(() => {
    try {
      const v = localStorage.getItem(chave);
      return v == null ? true : v === '1';
    } catch {
      return true;
    }
  });
  useEffect(() => { if (ativo) setAberto(true); }, [ativo]);
  const itens = (Array.isArray(children) ? children : [children]).flat().filter(Boolean);
  if (!itens.length) return null;
  const alternar = () => setAberto((a) => {
    try { localStorage.setItem(chave, a ? '0' : '1'); } catch { /* sem problema */ }
    return !a;
  });
  return (
    <div className={`menu-grupo${aberto ? ' aberto' : ''}`}>
      <button type="button" className="menu-grupo-cab" onClick={alternar} aria-expanded={aberto}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        {titulo}
        {!aberto && selo > 0 && <span className="nav-selo">{selo}</span>}
      </button>
      {aberto && <div className="menu-grupo-itens">{itens}</div>}
    </div>
  );
}

/* Função do trecho no cadastro: escolhe da lista de Parâmetros, ou — para o
   admin — "+ Nova função…" cria ali mesmo, sem sair do cadastro. */
function CampoFuncao({ valor, opcoes, podeCriar, onMudar, onCriar }) {
  const [criando, setCriando] = useState(false);
  const [nome, setNome] = useState('');
  const [salvando, setSalvando] = useState(false);
  const lista = [...new Set([...opcoes, valor].filter(Boolean))];
  async function criar() {
    setSalvando(true);
    const v = await onCriar(nome);
    setSalvando(false);
    if (v) { onMudar(v); setCriando(false); setNome(''); }
  }
  if (criando) {
    return (
      <label>
        <span>Nova função</span>
        <span className="campo-funcao-novo">
          <input
            autoFocus
            value={nome}
            placeholder="Ex.: Operador de munck"
            onChange={(e) => setNome(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); criar(); }
              if (e.key === 'Escape') { e.stopPropagation(); setCriando(false); }
            }}
          />
          <button type="button" className="ghost-btn" onClick={() => setCriando(false)} disabled={salvando}>Cancelar</button>
          <button type="button" className="primary-btn" onClick={criar} disabled={salvando || !nome.trim()}>
            {salvando ? 'Criando…' : 'Criar'}
          </button>
        </span>
      </label>
    );
  }
  return (
    <label>
      <span>Função</span>
      <select
        value={valor || ''}
        onChange={(e) => { if (e.target.value === '__nova__') setCriando(true); else onMudar(e.target.value); }}
      >
        {!valor && <option value="">Selecione</option>}
        {lista.map((x) => <option key={x} value={x}>{x}</option>)}
        {podeCriar && <option value="__nova__">+ Nova função…</option>}
      </select>
    </label>
  );
}

function NavButton({ active, children, onClick }) {
  return (
    <button className={`nav-btn ${active ? 'active' : ''}`} onClick={onClick}>
      {children}
    </button>
  );
}

function SearchBox({ value, onChange, placeholder }) {
  return (
    <input
      className="search-box"
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
    />
  );
}

/* Contador compacto da fita do dia. O zero fica apagado: uma tela cheia de
   números fortes iguais não ajuda ninguém a achar o que importa. */
function Pastilha({ n, rotulo, tom }) {
  const cor = n === 0 ? 'zero' : (tom || '');
  return (
    <span className={`pastilha ${cor}`} title={`${n} ${rotulo}`}>
      <b>{n}</b>
      <span>{rotulo}</span>
    </span>
  );
}

function StatCard({ number, label, subtle = false, danger = false }) {
  return (
    <div className={`stat-card ${subtle ? 'subtle' : ''} ${danger ? 'danger' : ''}`}>
      <strong>{number}</strong>
      <span>{label}</span>
    </div>
  );
}

// ETÍQUETA DE STATUS CORRIGIDA
function StatusBadge({ status, motivo }) {
  const cls = status === 'CONCLUÍDO' ? 'green' : status === 'EXECUTANDO' ? 'yellow' : 'red';
  
  const textoExibido = (status === 'NÃO FOI POSSÍVEL REALIZAR' && motivo) 
    ? motivo.toUpperCase() 
    : status;

  return <span className={`status-badge ${cls}`}>{textoExibido}</span>;
}


function Input({ label, value, onChange, type = 'text', full = false }) {
  return (
    <label className={full ? 'full' : ''}>
      <span>{label}</span>
      <input type={type} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
    </label>
  );
}

function Select({ label, value, onChange, options, placeholder = '', disabled = false, full = false }) {
  return (
    <label className={full ? 'full' : ''}>
      <span>{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        {placeholder !== '' && <option value="">{placeholder}</option>}
        {options.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextArea({ label, value, onChange, full = false, disabled = false, defaultValue, onBlur, onClick }) {
  return (
    <label className={full ? 'full' : ''}>
      <span>{label}</span>
      {defaultValue !== undefined ? (
        <textarea rows="3" disabled={disabled} defaultValue={defaultValue} onBlur={onBlur} onClick={onClick} />
      ) : (
        <textarea rows="3" disabled={disabled} value={value ?? ''} onChange={(e) => onChange(e.target.value)} />
      )}
    </label>
  );
}


/* " · meio período, faltou 13:00–17:00 (4h)" — ou nada, se for dia inteiro. */
function textoParcial(f, db) {
  if (ehHoras(f)) {
    const r = resumoHoras(f);
    return ` · ${r.duracao}, fora ${r.fora}`;
  }
  if (!f.programacao_id) return '';
  const eq = db.programacoes.find((p) => p.id === f.programacao_id);
  if (!eq) return ' · meio período';
  const r = resumoParcial(eq, f);
  return ` · meio período, faltou ${r.faltouTexto} (${r.duracao})`;
}

function ResumoDiaDrawer({ date, db, maps, onGoToDate, onAbrirEquipe }) {
  const programacoes = db.programacoes.filter(p => p.data === date);
  const faltas = db.faltas.filter(f => f.data === date);
  const totalPessoas = programacoes.reduce((acc, p) => acc + p.membroIds.length, 0);

  return (
    <div className="drawer-body">
      <div className="stats-grid three compact">
        <StatCard number={programacoes.length} label="Equipes" />
        <StatCard number={totalPessoas} label="Pessoas" subtle />
        <StatCard number={faltas.length} label="Faltas" danger />
      </div>

      <div className="card-actions full">
        <button className="primary-btn full" onClick={onGoToDate}>
          Ir para Programação Diária
        </button>
      </div>

      <div className="drawer-section">
        <strong>Faltas Registradas</strong>
        {faltas.length === 0 ? (
          <p className="small-muted">Nenhuma falta neste dia.</p>
        ) : (
          faltas.map((f) => {
            const pessoa = maps.colaboradores[f.colaboradorId];
            return (
              <div key={f.id} className="mini-card" style={{ borderLeft: '3px solid var(--erro)' }}>
                <strong>{pessoa ? pessoa.nome : 'Colaborador excluído'}</strong>
                <div className="meta-row">{rotuloMotivo(f.motivo)}{textoParcial(f, db)}</div>
              </div>
            );
          })
        )}
      </div>

      <div className="drawer-section">
        <strong>Equipes em Campo</strong>
        {programacoes.length === 0 ? (
          <p className="small-muted">Nenhuma equipe escalada.</p>
        ) : (
          programacoes.map((p) => {
            const encarregado = maps.colaboradores[p.encarregadoId];
            const nomeEncarregado = encarregado ? encarregado.nome.split(' ')[0] : 'Sem Líder';

            return (
              <div
                key={p.id}
                className="mini-card clicavel"
                style={{ borderLeft: '3px solid var(--faixa)' }}
                onClick={() => onAbrirEquipe(p)}
                title="Ir direto para esta equipe na Programação"
              >
                <strong>{p.tipoEquipe}</strong>
                <div className="meta-row">📍 {p.cidade.toUpperCase()} · Líder: {nomeEncarregado} · {p.membroIds.length} pessoas</div>
                <StatusBadge status={p.statusExecucao} motivo={p.motivoNaoExecucao} />
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* Seção da ficha que abre e fecha pela setinha. O cabeçalho mostra quantos
   itens tem (e um alerta, se houver), então dá para saber o que tem lá dentro
   sem abrir. Aberta ou fechada fica lembrado neste navegador. */
function SecaoFicha({ chave, titulo, n, alerta = null, inicial = false, children }) {
  const memoria = `incovia:ficha:${chave}`;
  const [aberta, setAberta] = useState(() => {
    try {
      const v = localStorage.getItem(memoria);
      return v == null ? inicial : v === '1';
    } catch {
      return inicial;
    }
  });
  const alternar = () => {
    setAberta((a) => {
      try { localStorage.setItem(memoria, a ? '0' : '1'); } catch { /* sem problema */ }
      return !a;
    });
  };
  return (
    <div className={`drawer-section secao-ficha${aberta ? ' aberta' : ''}`}>
      <button type="button" className="secao-ficha-cab" onClick={alternar} aria-expanded={aberta}>
        <svg className="seta" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" /></svg>
        <strong>{titulo}</strong>
        <span className="secao-ficha-n">{n}</span>
        {alerta && <span className="tag aten">{alerta}</span>}
      </button>
      {aberta && <div className="secao-ficha-corpo">{children}</div>}
    </div>
  );
}

/* Falta na ficha. A observação dá para pôr ou corrigir depois de lançada,
   ali mesmo, sem abrir o formulário; sem observação, não ocupa linha. */
function CartaoFalta({ falta, titulo, podeApagar, podeObservar, onApagar, onSalvarObservacao }) {
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState('');
  const [salvando, setSalvando] = useState(false);
  const abrir = () => { setTexto(falta.observacao || ''); setEditando(true); };
  const salvar = async () => {
    setSalvando(true);
    const ok = await onSalvarObservacao(texto);
    setSalvando(false);
    if (ok) setEditando(false);
  };
  return (
    <div className="mini-card cartao-falta">
      <div className="between">
        <strong>{titulo}</strong>
        <span className="chips-row tight">
          {podeObservar && !editando && (
            <button className="chip-btn" onClick={abrir} title={falta.observacao ? 'Editar a observação' : 'Adicionar observação'}>
              {falta.observacao ? '✎ Obs.' : '+ Obs.'}
            </button>
          )}
          {podeApagar && <button className="mini-danger" onClick={onApagar}>Excluir</button>}
        </span>
      </div>
      <div className="meta-row">{new Date(`${falta.data}T12:00:00`).toLocaleDateString('pt-BR')}</div>
      {editando ? (
        <div className="obs-edicao">
          <textarea
            autoFocus
            rows={2}
            value={texto}
            maxLength={500}
            placeholder="Ex.: avisou por telefone, levou declaração…"
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditando(false);
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) salvar();
            }}
          />
          <div className="obs-acoes">
            <button className="ghost-btn" onClick={() => setEditando(false)} disabled={salvando}>Cancelar</button>
            <button className="primary-btn" onClick={salvar} disabled={salvando}>{salvando ? 'Salvando…' : 'Salvar'}</button>
          </div>
        </div>
      ) : falta.observacao && <p>{falta.observacao}</p>}
    </div>
  );
}

function ColaboradorDrawer({
  item, db, docs, userRole, podeDocs, openEdit, openFalta, openAtestado, openFerias,
  deleteFalta, deleteFerias, abrirAtestadoArquivo, abrirFeriasArquivo, salvarObservacaoFalta,
}) {
  // Admin e RH cuidam do pessoal de todo mundo, trecho incluído: cadastro,
  // faltas, atestados e férias (a mesma regra do banco, 31-rh-acesso.sql).
  const podeCadastro = userRole === 'admin' || userRole === 'rh';
  const podeApagarFalta = () => podeCadastro;
  const escalas = db.programacoes
    .filter((p) => p.membroIds.includes(item.id))
    .sort((a, b) => b.data.localeCompare(a.data));
  const faltas = db.faltas
    .filter((f) => f.colaboradorId === item.id)
    .sort((a, b) => b.data.localeCompare(a.data));
  // 'documentos' só chega preenchido para admin (fetchDocumentos), então esta
  // lista naturalmente fica vazia para os outros cargos — mesma régua que já
  // vale para o resto da tela de Documentos.
  const codigoPorTipo = new Map((docs?.tipos || []).map((t) => [t.id, t.codigo]));
  const codigoDoc = (d) => codigoPorTipo.get(d.tipo_id) || 'atestado';
  const atestados = (docs?.documentos || [])
    .filter((d) => d.colaboradorId === item.id && d.repetivel)
    .sort((a, b) => String(b.emitido_em || '').localeCompare(String(a.emitido_em || '')));
  const ferias = (db.ferias || [])
    .filter((f) => f.colaboradorId === item.id)
    .sort((a, b) => b.data_fim.localeCompare(a.data_fim));

  return (
    <div className="drawer-body">
      <div className="hero-block">
        <Avatar nome={item.nome} url={item.fotoUrl} tamanho="big" />
        <div>
          <h3>{item.nome}</h3>
          <div className="chips-row tight">
            <span className="tag">{item.funcao}</span>
            <span className="tag success">{item.status}</span>
          </div>
          <div className="meta-row">☎ {item.telefone || '-'}</div>
        </div>
      </div>

      {/* Quem é de fora do trecho não tem escala nem cidade: só as faltas. */}
      {ehTrecho(item) ? (
        <div className="stats-grid three compact">
          <StatCard number={escalas.length} label="Escalas" />
          <StatCard number={faltas.length} label="Faltas" danger />
          <StatCard number={new Set(escalas.map((x) => x.cidade)).size} label="Cidades" subtle />
        </div>
      ) : (
        <div className="stats-grid three compact">
          <StatCard number={faltas.length} label="Faltas" danger />
        </div>
      )}

      {(podeCadastro || podeDocs) && (
        <div className="card-actions">
          {podeCadastro && <button className="ghost-btn" onClick={openEdit}>Editar</button>}
          {podeCadastro && <button className="ghost-btn" onClick={openFalta}>Nova falta</button>}
          {podeDocs && <button className="ghost-btn perigo-borda" onClick={() => openAtestado()}>Atestado ou licença</button>}
          {podeDocs && <button className="ghost-btn atencao-borda" onClick={() => openFerias()}>Registrar férias</button>}
        </div>
      )}

      {/* Logo depois dos botões, antes do histórico de escalas — de propósito.
          Isto é o que muda com mais frequência e o que alguém vem editar
          (corrigir uma data, por exemplo), e o histórico de escalas de quem
          já tem muita escala passa de dezenas de cartões: lá embaixo, o
          período de férias nunca seria encontrado sem rolar a lista toda.
          Fica visível a todo mundo que já lê falta hoje — não é dado
          admin-only, ao contrário de atestado. */}
      {ferias.length > 0 && (
        <SecaoFicha chave="ferias" titulo="Registro de Férias" n={ferias.length} inicial>
          {ferias.map((f) => (
            <div key={f.id} className="mini-card">
              <div className="between">
                <strong>
                  {new Date(`${f.data_inicio}T12:00:00`).toLocaleDateString('pt-BR')}
                  {' até '}
                  {new Date(`${f.data_fim}T12:00:00`).toLocaleDateString('pt-BR')}
                </strong>
                <span className="chips-row tight">
                  {f.caminho && (
                    <button className="chip-btn" onClick={() => abrirFeriasArquivo(f)}>Abrir</button>
                  )}
                  {podeDocs && (
                    <button className="chip-btn" onClick={() => openFerias(f)}>Editar</button>
                  )}
                  {podeDocs && (
                    <button className="mini-danger" onClick={() => deleteFerias(f)}>Excluir</button>
                  )}
                </span>
              </div>
              {f.observacao && <p>{f.observacao}</p>}
            </div>
          ))}
        </SecaoFicha>
      )}

      {ehTrecho(item) && (
      <SecaoFicha chave="escalas" titulo="Histórico de Escalas" n={escalas.length}>
        {escalas.length === 0 ? (
          <p className="small-muted">Nenhuma escala registrada.</p>
        ) : (
          escalas.map((e) => (
            <div key={e.id} className="mini-card">
              <strong>{e.tipoEquipe}</strong>
              <div className="meta-row">
                {new Date(`${e.data}T12:00:00`).toLocaleDateString('pt-BR')} · {e.cidade.toUpperCase()} · {e.contratante}
              </div>
              <StatusBadge status={e.statusExecucao} motivo={e.motivoNaoExecucao} />
            </div>
          ))
        )}
      </SecaoFicha>
      )}

      <SecaoFicha chave="faltas" titulo="Registro de Faltas" n={faltas.length}>
        {faltas.length === 0 ? (
          <p className="small-muted">Nenhuma falta registrada.</p>
        ) : (
          faltas.map((f) => (
            <CartaoFalta
              key={f.id}
              falta={f}
              titulo={`${rotuloMotivo(f.motivo)}${textoParcial(f, db)}`}
              podeApagar={podeApagarFalta(f)}
              podeObservar={podeApagarFalta(f) || userRole === 'editor'}
              onApagar={() => deleteFalta(f.id)}
              onSalvarObservacao={(texto) => salvarObservacaoFalta(f.id, texto)}
            />
          ))
        )}
      </SecaoFicha>

      {podeDocs && (
        <SecaoFicha
          chave="atestados"
          titulo="Atestados e licenças"
          n={atestados.length}
          alerta={atestados.some((a) => !a.caminho) ? `${atestados.filter((a) => !a.caminho).length} sem arquivo` : null}
        >
          {atestados.length === 0 ? (
            <p className="small-muted">Nenhum atestado nem licença registrado.</p>
          ) : (
            atestados.map((a) => (
              <div key={a.id} className="mini-card">
                <div className="between">
                  <span className="at-item">
                    <small className={`at-tipo${codigoDoc(a) === 'licenca' ? ' lic' : ''}`}>
                      {codigoDoc(a) === 'licenca' ? `Licença${a.subtipo ? ` · ${a.subtipo}` : ''}` : 'Atestado'}
                    </small>
                    <strong>
                      {new Date(`${a.emitido_em}T12:00:00`).toLocaleDateString('pt-BR')}
                      {a.hora_de
                        ? ` · ${horaCurta(a.hora_de)}–${horaCurta(a.hora_ate)}`
                        : a.valido_ate !== a.emitido_em && <>{' até '}{new Date(`${a.valido_ate}T12:00:00`).toLocaleDateString('pt-BR')}</>}
                    </strong>
                  </span>
                  <span className="chips-row tight">
                    {a.caminho ? (
                      <button className="chip-btn" onClick={() => abrirAtestadoArquivo(a)}>Abrir</button>
                    ) : (
                      <span className="tag aten">Sem o arquivo</span>
                    )}
                    <button className="chip-btn" onClick={() => openAtestado(a)}>
                      {a.caminho ? 'Editar' : 'Anexar'}
                    </button>
                  </span>
                </div>
                {a.observacao && <p>{a.observacao}</p>}
              </div>
            ))
          )}
        </SecaoFicha>
      )}

    </div>
  );
}

function VeiculoDrawer({ item, db, userRole, openEdit }) {
  const historico = db.programacoes
    .filter((p) => p.veiculoIds.includes(item.id))
    .sort((a, b) => b.data.localeCompare(a.data));

  return (
    <div className="drawer-body">
      <div className="hero-block">
        <div className="avatar big">🚚</div>
        <div>
          <h3>{item.placa}</h3>
          <div className="meta-row">{item.modelo} · {item.ano}</div>
          <div className="chips-row tight">
            <span className="tag success">{item.status}</span>
            <span className="tag">{item.tipo}</span>
          </div>
        </div>
      </div>

      <div className="stats-grid two compact">
        <StatCard number={historico.length} label="Utilizações" />
        <StatCard number={new Set(historico.map((x) => x.cidade)).size} label="Cidades" subtle />
      </div>

      {userRole === 'admin' && (
        <div className="card-actions">
          <button className="ghost-btn" onClick={openEdit}>Editar</button>
        </div>
      )}

      <div className="drawer-section">
        <strong>Histórico de Uso</strong>
        {historico.length === 0 ? (
          <p className="small-muted">Nenhum uso registrado.</p>
        ) : (
          historico.map((e) => (
            <div key={e.id} className="mini-card">
              <strong>{e.tipoEquipe}</strong>
              <div className="meta-row">{new Date(`${e.data}T12:00:00`).toLocaleDateString('pt-BR')} · {e.cidade.toUpperCase()}</div>
              <div className="meta-row">
                Horários: {e.horarioInicio} às {e.horarioSaida} (Obra: {e.horarioInicioObra} - {e.horarioFimObra})
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

function App() {
  return (
    <>
      <AppInner />
      <DialogosHost />
    </>
  );
}

export default App;