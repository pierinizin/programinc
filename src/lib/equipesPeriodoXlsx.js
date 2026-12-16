/* =============================================================================
   Modelo 04 — Equipes por período (Excel)
   -----------------------------------------------------------------------------
   Escolhe "de" e "até"; sai um arquivo com:
     • aba "Por dia": cada dia do período, as equipes que trabalharam e o nome
       de quem estava em cada uma (para ler e imprimir);
     • aba "Por colaborador": uma linha por pessoa por dia, com filtro — para
       achar "onde o Fulano esteve nesta semana" ou montar tabela dinâmica;
     • aba "Resumo": quantos dias cada pessoa esteve em equipe no período.

   Equipe "não realizada" (chuva, manutenção…) entra, com o status em vermelho
   e o motivo. Quem tinha falta do dia inteiro aparece riscado ("faltou");
   meio período da equipe ou ausência de horas aparece como "meio período".
   Recebe o db do trecho (o mesmo da Programação).
   ============================================================================= */

import { MAX_DIAS_EXPORTACAO_MASSA } from '../exportProgramacaoXlsx';

const DIAS = ['DOMINGO', 'SEGUNDA-FEIRA', 'TERÇA-FEIRA', 'QUARTA-FEIRA', 'QUINTA-FEIRA', 'SEXTA-FEIRA', 'SÁBADO'];
const DIAS_CURTOS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
const STATUS = {
  EXECUTANDO: { rotulo: 'Em campo', fundo: 'FFDDEAFC', texto: 'FF14508F' },
  'CONCLUÍDO': { rotulo: 'Concluído', fundo: 'FFDDF3E7', texto: 'FF10693F' },
  'NÃO FOI POSSÍVEL REALIZAR': { rotulo: 'Não realizado', fundo: 'FFFDE2E1', texto: 'FFA4161A' },
};

const br = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const dia = (iso) => new Date(`${iso}T12:00:00`).getDay();
function datasEntre(de, ate) {
  const out = [];
  const d = new Date(`${de}T12:00:00`);
  const fim = new Date(`${ate}T12:00:00`);
  while (d <= fim) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
    d.setDate(d.getDate() + 1);
  }
  return out;
}

const AZUL = 'FF1F2A37';
const CINZA = 'FFF2F4F6';
const BORDA = { style: 'thin', color: { argb: 'FFD5D9DE' } };
const bordas = { top: BORDA, left: BORDA, bottom: BORDA, right: BORDA };
const fonte = { name: 'Calibri', size: 10 };

/**
 * db: { programacoes, colaboradores, veiculos, faltas, contratos }
 * opcoes: { incluirNaoRealizadas: true }
 */
function montarEquipesPeriodo(ExcelJS, db, de, ate, { incluirNaoRealizadas = true, empresa = 'INCOVIA' } = {}) {
  const pessoa = Object.fromEntries((db.colaboradores || []).map((c) => [c.id, c]));
  const veiculo = Object.fromEntries((db.veiculos || []).map((v) => [v.id, v]));
  const contrato = Object.fromEntries((db.contratos || []).map((k) => [k.id, k]));
  const faltaDe = new Map();
  (db.faltas || []).forEach((f) => faltaDe.set(`${f.colaboradorId}|${f.data}`, f));

  const datas = datasEntre(de, ate);
  const equipesDoDia = (d) => (db.programacoes || [])
    .filter((p) => p.data === d)
    .filter((p) => incluirNaoRealizadas || p.statusExecucao !== 'NÃO FOI POSSÍVEL REALIZAR')
    .sort((a, b) => String(a.cidade || '').localeCompare(String(b.cidade || ''), 'pt-BR')
      || String(a.tipoEquipe || '').localeCompare(String(b.tipoEquipe || ''), 'pt-BR'));

  /* Quem estava na equipe: encarregado primeiro, depois os outros por nome.
     Falta do dia inteiro fica marcada; meio período também. */
  function membros(p) {
    const ids = [...new Set([p.encarregadoId, ...(p.membroIds || [])].filter(Boolean))];
    return ids.map((id) => {
      const c = pessoa[id] || { nome: '(removido)', funcao: '' };
      const f = faltaDe.get(`${id}|${p.data}`);
      let obs = '';
      if (f && (f.programacao_id === p.id || f.ausente_de)) obs = 'meio período';
      else if (f && !f.programacao_id) obs = 'faltou';
      return { id, nome: c.nome, funcao: c.funcao || '', enc: id === p.encarregadoId, obs };
    }).sort((a, b) => (b.enc - a.enc) || a.nome.localeCompare(b.nome, 'pt-BR'));
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'Incovia';

  /* ------------------------------------------------ aba 1: por dia */
  const ws = wb.addWorksheet('Por dia', { views: [{ state: 'frozen', ySplit: 4 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  ws.columns = [
    { width: 26 }, { width: 18 }, { width: 22 }, { width: 16 }, { width: 26 }, { width: 40 }, { width: 7 }, { width: 14 }, { width: 15 },
  ];
  const NC = 9;
  const todasPessoas = new Set();
  let nEquipes = 0;
  datas.forEach((d) => equipesDoDia(d).forEach((p) => { nEquipes += 1; membros(p).forEach((m) => { if (m.obs !== 'faltou') todasPessoas.add(m.id); }); }));
  const diasComObra = datas.filter((d) => equipesDoDia(d).length).length;

  ws.mergeCells(1, 1, 1, NC);
  Object.assign(ws.getCell(1, 1), { value: `${empresa} — EQUIPES POR PERÍODO · ${br(de)} a ${br(ate)}` });
  ws.getCell(1, 1).font = { ...fonte, size: 14, bold: true, color: { argb: 'FFFFFFFF' } };
  ws.getCell(1, 1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
  ws.getCell(1, 1).alignment = { vertical: 'middle', indent: 1 };
  ws.getRow(1).height = 28;
  ws.mergeCells(2, 1, 2, NC);
  ws.getCell(2, 1).value = `${diasComObra} ${diasComObra === 1 ? 'dia' : 'dias'} com equipe · ${nEquipes} ${nEquipes === 1 ? 'equipe' : 'equipes'} no total · ${todasPessoas.size} colaboradores diferentes · exportado em ${new Date().toLocaleString('pt-BR')}`;
  ws.getCell(2, 1).font = { ...fonte, italic: true, color: { argb: 'FF56616A' } };
  ws.getCell(2, 1).alignment = { indent: 1 };

  const CAB = ['EQUIPE / SERVIÇO', 'CIDADE', 'CONTRATANTE', 'CONTRATO', 'ENCARREGADO', 'COLABORADORES', 'QTD', 'VEÍCULOS', 'STATUS'];
  CAB.forEach((t, i) => {
    const c = ws.getCell(4, i + 1);
    c.value = t;
    c.font = { ...fonte, bold: true, size: 9, color: { argb: 'FF3A4550' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6E9ED' } };
    c.alignment = { vertical: 'middle', horizontal: i === 6 ? 'center' : 'left', indent: i === 6 ? 0 : 1 };
    c.border = bordas;
  });
  ws.getRow(4).height = 20;

  let r = 5;
  datas.forEach((d) => {
    const eqs = equipesDoDia(d);
    const nPessoas = new Set(eqs.flatMap((p) => membros(p).filter((m) => m.obs !== 'faltou').map((m) => m.id))).size;
    ws.mergeCells(r, 1, r, NC);
    const faixa = ws.getCell(r, 1);
    faixa.value = eqs.length
      ? `${DIAS[dia(d)]} · ${br(d)}   —   ${eqs.length} ${eqs.length === 1 ? 'equipe' : 'equipes'}, ${nPessoas} ${nPessoas === 1 ? 'pessoa' : 'pessoas'}`
      : `${DIAS[dia(d)]} · ${br(d)}   —   sem equipe programada`;
    faixa.font = { ...fonte, bold: true, size: 11, color: { argb: eqs.length ? 'FF1F2A37' : 'FF8A929B' } };
    faixa.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: eqs.length ? 'FFFFE9A8' : CINZA } };
    faixa.alignment = { vertical: 'middle', indent: 1 };
    faixa.border = bordas;
    ws.getRow(r).height = 22;
    r += 1;

    eqs.forEach((p, k) => {
      const ms = membros(p);
      const enc = ms.find((m) => m.enc);
      const outros = ms.filter((m) => !m.enc);
      const st = STATUS[p.statusExecucao] || STATUS.EXECUTANDO;
      const k2 = contrato[p.contrato_id];
      const placas = (p.veiculoIds || []).map((id) => veiculo[id]?.placa).filter(Boolean);
      // Colaboradores: um por linha dentro da célula; quem faltou em vermelho.
      const rich = [];
      outros.forEach((m, i) => {
        if (i) rich.push({ text: '\n' });
        rich.push({ text: m.nome, font: { ...fonte, color: { argb: m.obs === 'faltou' ? 'FFC62828' : 'FF1F2A37' }, strike: m.obs === 'faltou' } });
        if (m.obs) rich.push({ text: `  (${m.obs})`, font: { ...fonte, size: 9, italic: true, color: { argb: m.obs === 'faltou' ? 'FFC62828' : 'FF8A5A00' } } });
      });
      const valores = [
        p.tipoEquipe || '', p.cidade || '', p.contratante || '', k2?.numero || '',
        enc ? enc.nome : '—', rich.length ? { richText: rich } : '—',
        ms.filter((m) => m.obs !== 'faltou').length, placas.join('\n'),
        p.statusExecucao === 'NÃO FOI POSSÍVEL REALIZAR' && p.motivoNaoExecucao ? `${st.rotulo}\n${p.motivoNaoExecucao}` : st.rotulo,
      ];
      valores.forEach((v, i) => {
        const c = ws.getCell(r, i + 1);
        c.value = v;
        if (!v?.richText) c.font = { ...fonte, bold: i === 4 };
        c.alignment = { vertical: 'top', wrapText: true, horizontal: i === 6 ? 'center' : 'left', indent: i === 6 ? 0 : 1 };
        c.border = bordas;
        if (k % 2 === 1) c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFBFC' } };
      });
      const st9 = ws.getCell(r, 9);
      st9.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.fundo } };
      st9.font = { ...fonte, bold: true, color: { argb: st.texto } };
      ws.getRow(r).height = Math.max(18, Math.max(outros.length, placas.length, 1) * 14 + 4);
      r += 1;
    });
    r += 1; // respiro entre os dias
  });

  /* ------------------------------------------------ aba 2: por colaborador */
  const wc = wb.addWorksheet('Por colaborador', { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  wc.columns = [
    { header: 'DATA', key: 'data', width: 12 },
    { header: 'DIA', key: 'dia', width: 6 },
    { header: 'COLABORADOR', key: 'nome', width: 30 },
    { header: 'FUNÇÃO', key: 'funcao', width: 26 },
    { header: 'NA EQUIPE COMO', key: 'papel', width: 15 },
    { header: 'EQUIPE / SERVIÇO', key: 'equipe', width: 26 },
    { header: 'CIDADE', key: 'cidade', width: 18 },
    { header: 'CONTRATANTE', key: 'contratante', width: 22 },
    { header: 'CONTRATO', key: 'contrato', width: 16 },
    { header: 'STATUS DA EQUIPE', key: 'status', width: 16 },
    { header: 'PRESENÇA', key: 'presenca', width: 14 },
  ];
  wc.getRow(1).eachCell((c) => {
    c.font = { ...fonte, bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    c.alignment = { vertical: 'middle', indent: 1 };
  });
  wc.getRow(1).height = 20;
  datas.forEach((d) => equipesDoDia(d).forEach((p) => membros(p).forEach((m) => {
    const row = wc.addRow({
      data: new Date(`${d}T12:00:00`), dia: DIAS_CURTOS[dia(d)], nome: m.nome, funcao: m.funcao,
      papel: m.enc ? 'Encarregado' : 'Membro', equipe: p.tipoEquipe || '', cidade: p.cidade || '',
      contratante: p.contratante || '', contrato: contrato[p.contrato_id]?.numero || '',
      status: (STATUS[p.statusExecucao] || STATUS.EXECUTANDO).rotulo,
      presenca: m.obs === 'faltou' ? 'Faltou' : m.obs === 'meio período' ? 'Meio período' : 'Presente',
    });
    row.font = fonte;
    row.getCell('data').numFmt = 'dd/mm/yyyy';
    if (m.obs === 'faltou') row.getCell('presenca').font = { ...fonte, bold: true, color: { argb: 'FFC62828' } };
    if (m.obs === 'meio período') row.getCell('presenca').font = { ...fonte, bold: true, color: { argb: 'FF8A5A00' } };
  })));
  wc.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: wc.columns.length } };

  /* ------------------------------------------------ aba 3: resumo */
  const wr = wb.addWorksheet('Resumo', { views: [{ state: 'frozen', ySplit: 1 }], pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0, paperSize: 9 } });
  wr.columns = [
    { header: 'COLABORADOR', key: 'nome', width: 30 },
    { header: 'FUNÇÃO', key: 'funcao', width: 26 },
    { header: 'DIAS EM EQUIPE', key: 'dias', width: 15 },
    { header: 'COMO ENCARREGADO', key: 'enc', width: 18 },
    { header: 'FALTAS NA EQUIPE', key: 'faltas', width: 17 },
    { header: 'CIDADES', key: 'cidades', width: 40 },
  ];
  wr.getRow(1).eachCell((c) => {
    c.font = { ...fonte, bold: true, size: 9, color: { argb: 'FFFFFFFF' } };
    c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: AZUL } };
    c.alignment = { vertical: 'middle', indent: 1 };
  });
  const porPessoa = new Map();
  datas.forEach((d) => equipesDoDia(d).forEach((p) => membros(p).forEach((m) => {
    const x = porPessoa.get(m.id) || { nome: m.nome, funcao: m.funcao, dias: new Set(), enc: 0, faltas: 0, cidades: new Set() };
    if (m.obs === 'faltou') x.faltas += 1; else { x.dias.add(d); if (p.cidade) x.cidades.add(p.cidade); }
    if (m.enc) x.enc += 1;
    porPessoa.set(m.id, x);
  })));
  [...porPessoa.values()].sort((a, b) => b.dias.size - a.dias.size || a.nome.localeCompare(b.nome, 'pt-BR')).forEach((x) => {
    const row = wr.addRow({ nome: x.nome, funcao: x.funcao, dias: x.dias.size, enc: x.enc || '', faltas: x.faltas || '', cidades: [...x.cidades].join(', ') });
    row.font = fonte;
    ['dias', 'enc', 'faltas'].forEach((k) => { row.getCell(k).alignment = { horizontal: 'center' }; });
    if (x.faltas) row.getCell('faltas').font = { ...fonte, bold: true, color: { argb: 'FFC62828' } };
  });
  wr.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: 6 } };

  const nome = `equipes-por-periodo-${br(de).replace(/\//g, '-')}-a-${br(ate).replace(/\//g, '-')}.xlsx`;
  return { wb, nome, nEquipes, nPessoas: todasPessoas.size };
}

/** Monta e baixa o arquivo. Devolve um resumo para o aviso da tela. */
export async function exportEquipesPeriodo(db, de, ate) {
  if (!de || !ate || ate < de) throw new Error('Selecione um período válido.');
  const nDias = datasEntre(de, ate).length;
  if (nDias > MAX_DIAS_EXPORTACAO_MASSA) {
    throw new Error(`O período tem ${nDias} dias — o máximo por exportação é ${MAX_DIAS_EXPORTACAO_MASSA}. Escolha um período menor.`);
  }
  const { default: ExcelJS } = await import('exceljs');
  const { wb, nome, nEquipes, nPessoas } = montarEquipesPeriodo(ExcelJS, db, de, ate);
  const buffer = await wb.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = nome;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return { nEquipes, nPessoas };
}

export { montarEquipesPeriodo };
