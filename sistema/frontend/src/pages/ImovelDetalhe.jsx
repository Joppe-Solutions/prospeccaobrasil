import { remanescente, caminhoAtivo, categorias as CATEGORIAS, ehTerreno } from '../lib/ativos';
import { Fragment, useEffect, useRef, useState } from 'react';
import Selecao from '../components/Selecao';
import { useParams, Link, useLocation, useNavigate } from 'react-router-dom';
import { listaBairros, premissasDoCliente } from '../lib/bairros';
import { api, enviarFotos, fmtMoney, fmtNum, mapsUrl, registroProfissional, STATUS, TIPOS_IMOVEL, TIPOS_PARCEIRO, getToken, getUser, useArquivoToken } from '../lib/api';
import PhotoUploader from '../components/PhotoUploader';
import Modal from '../components/Modal';
import { DinheiroInput } from '../components/NumberFields';
import { ArrowSquareOut, PencilSimple, DotsSixVertical, ArrowUp, ArrowDown } from '@phosphor-icons/react';
import Confirmacao from '../components/Confirmacao';
import { PageHeader } from '../components/UI';
import { avisar } from '../lib/avisos';
import { SEGMENTOS } from '../lib/segmentos';
import './documentos.css';

const DOC_TIPOS = [['planta', 'Planta (PDF)'], ['dwg', 'Planta (DWG)'], ['inteligencia', 'Flash de Mercado'], ['pre_analise', 'Pré-Análise'], ['rgi', 'RGI'], ['habite_se', 'Habite-se'], ['avcb', 'AVCB'], ['convencao', 'Convenção Cond.'], ['regimento', 'Regimento'], ['iptu_doc', 'IPTU'], ['doc_locatario', 'Documentação do locatário'], ['outro', 'Outro']];
const DOC_PADRAO = [['planta', 'Planta'], ['inteligencia', 'Flash de Mercado'], ['rgi', 'RGI'], ['avcb', 'AVCB'], ['convencao', 'Condomínio'], ['iptu_doc', 'IPTU']];
const ETAPAS = { apresentado: 'Apresentado', visita: 'Visita', proposta: 'Proposta', negociacao: 'Negociação', fechado: 'Fechado', perdido: 'Perdido' };

const MODALIDADE_PADRAO = { venda: 'venda_ativo', passagem_ponto: 'passagem_ponto' };

export default function ImovelDetalhe() {
  const arquivoToken = useArquivoToken();
  const location = useLocation();
  const { codigo } = useParams();
  const base = location.pathname.startsWith('/terrenos/') ? '/terrenos' : '/imoveis';
  const caminho = base + '/' + encodeURIComponent(codigo);
  const [i, setI] = useState(null);
  const [empresas, setEmpresas] = useState([]);
  const [modalidade, setModalidade] = useState('');
  const [empSel, setEmpSel] = useState('');
  const [docTipo, setDocTipo] = useState('planta');
  const [docNome, setDocNome] = useState('');
  const [editDoc, setEditDoc] = useState(null);
  const [ordenando, setOrdenando] = useState(false);
  const arrastandoDoc = useRef(null);
  const [docUrl, setDocUrl] = useState('');
  const [despesaForm, setDespesaForm] = useState({ descricao: '', valor: '', data: '' });
  const [gerando, setGerando] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [enviando, setEnviando] = useState(false);
  const docFileRef = useRef();

  const load = () => api(caminho).then(setI).catch((e) => { setI(null); setLoadError(e.status === 404 ? '404 · Registro não encontrado' : e.message); });
  useEffect(() => {
    setLoadError('');
    load();
    api('/empresas').then(setEmpresas).catch(() => setEmpresas([]));
  }, [caminho]);
  const flash = (m) => avisar(m);
  const [estorno, setEstorno] = useState(null); // despesa a estornar
  const nav = useNavigate();
  const [excluir, setExcluir] = useState(null); // null | { erro, ocupado }
  const [novoSegmento, setNovoSegmento] = useState(null); // null = lista fechada; '' = lista aberta sem escolha
  const [segOcupado, setSegOcupado] = useState(''); // chave do segmento em geração/regeneração
  const [excluirSeg, setExcluirSeg] = useState(null);

  if (loadError) return <div className="empty">{loadError} <Link to={base}>Voltar à lista</Link></div>;
  if (!i) return <div className="empty">Carregando…</div>;
  const isAdmin = getUser()?.role === 'admin';
  async function confirmarExclusao() {
    setExcluir({ ocupado: true });
    try { await api(caminho, { method: 'DELETE' }); nav(ehTerreno(i.categoria) ? '/terrenos' : '/imoveis', { replace: true }); }
    catch (e) { setExcluir({ erro: e.message }); }
  }
  async function arquivar() {
    setExcluir({ ocupado: true });
    try { await api(caminho, { method: 'PUT', body: JSON.stringify({ status: 'inativo' }) }); setExcluir(null); await load(); flash('Imóvel marcado como inativo'); }
    catch (e) { setExcluir({ erro: e.message }); }
  }
  const custo = [i.aluguel, i.condominio, i.iptu].map(Number).filter(Boolean).reduce((a, b) => a + b, 0);
  const foto = i.fotos.find(f => f.principal) || i.fotos[0];
  const analise = i.analises[0];
  const ai = analise?.conteudoJson ? JSON.parse(analise.conteudoJson) : null;

  async function uploadFotos(files) {
    setEnviando(true);
    try { await enviarFotos(caminho, files); await load(); flash('Fotos enviadas'); }
    catch (e) { flash(e.message || 'Falha ao enviar fotos'); } finally { setEnviando(false); }
  }
  const acaoFoto = (key, acao) => api(`${caminho}/fotos/${key}${acao === 'capa' ? '/principal' : ''}`, { method: acao === 'capa' ? 'POST' : 'DELETE' })
    .then(load).catch(e => flash(e.message || 'Não foi possível atualizar a foto'));
  async function addDoc(e) {
    e.preventDefault();
    const fd = new FormData();
    fd.append('tipo', docTipo); fd.append('nome', docNome); fd.append('url', docUrl);
    if (e.currentTarget.elements.publicar?.checked) fd.append('publicar', 'true');
    if (docFileRef.current.files[0]) fd.append('arquivo', docFileRef.current.files[0]);
    try {
      const res = await fetch(`/api${caminho}/documentos`, { method: 'POST', headers: { Authorization: `Bearer ${getToken()}` }, body: fd });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) return flash(json.error || 'Falha ao adicionar documento');
      setDocNome(''); setDocUrl(''); docFileRef.current.value = '';
      load(); flash('Documento adicionado');
    } catch { flash('Falha ao adicionar documento'); }
  }
  async function ordenarDocs(origem, destino) {
    if (ordenando || origem === destino || origem < 0 || destino < 0 || origem >= i.documentos.length || destino >= i.documentos.length) return;
    const docs = [...i.documentos];
    docs.splice(destino, 0, docs.splice(origem, 1)[0]);
    setI(atual => ({ ...atual, documentos: docs }));
    setOrdenando(true);
    try {
      await api(`${caminho}/documentos/ordem`, { method: 'PUT', body: JSON.stringify({ ids: docs.map(d => d.id) }) });
      flash('Ordem dos documentos salva');
    } catch (e) { await load(); flash(e.message || 'Não foi possível salvar a ordem'); }
    finally { setOrdenando(false); }
  }
  async function renomearDoc(e) {
    e.preventDefault();
    try { await api(`${caminho}/documentos/${editDoc.id}`, { method: 'PATCH', body: JSON.stringify({ nome: editDoc.nome }) }); setEditDoc(null); await load(); flash('Documento renomeado'); } catch (e) { flash(e.message); }
  }
  // Apresentações por segmento: gerar, regenerar e excluir não alteram o imóvel nem a apresentação principal
  async function operarSegmento(chave, acao) {
    setSegOcupado(chave);
    try {
      const r = await api(`${caminho}/apresentacoes-segmento${acao === 'gerar' ? '' : `/${chave}${acao === 'regenerar' ? '/regenerar' : ''}`}`, { method: acao === 'excluir' ? 'DELETE' : 'POST', ...(acao === 'gerar' ? { body: JSON.stringify({ segmento: chave }) } : {}) });
      setNovoSegmento(null); await load();
      flash(acao === 'excluir' ? 'Apresentação excluída' : r.concorrentes ? `Apresentação ${r.codigo} ${acao === 'gerar' ? 'gerada' : 'atualizada'}` : `Apresentação ${r.codigo} ${acao === 'gerar' ? 'gerada' : 'atualizada'} sem a lista de concorrentes: a consulta não respondeu. Regenere em alguns minutos.`);
    } catch (e) { flash(e.message || 'Não foi possível concluir a operação'); } finally { setSegOcupado(''); }
  }
  async function gerarIA() {
    setGerando(true);
    try {
      await api(`${caminho}/analise`, { method: 'POST' });
      await load(); flash('Análise gerada');
    } catch (e) { flash(e.message || 'Falha ao gerar análise'); } finally { setGerando(false); }
  }
  async function addOportunidade(empresaId = empSel) {
    if (!empresaId) return;
    try {
      await api('/oportunidades', { method: 'POST', body: JSON.stringify({ imovelId: i.id, empresaId: +empresaId, modalidade: modalidade || MODALIDADE_PADRAO[i.tipo] || 'locacao_direta' }) });
      setEmpSel(''); setModalidade(''); load(); flash('Apresentação registrada em Ações das operações');
    } catch (e) { flash(e.message || 'Falha ao registrar apresentação'); }
  }
  async function addDespesa(e) {
    e.preventDefault();
    if (!despesaForm.descricao || !despesaForm.valor) return;
    try {
      await api(`${caminho}/despesas`, { method: 'POST', body: JSON.stringify(despesaForm) });
      setDespesaForm({ descricao: '', valor: '', data: '' });
      load(); flash('Despesa adicionada');
    } catch (e) { flash(e.message || 'Falha ao adicionar despesa'); }
  }
  async function estornarDespesa(despesaId, motivo) {
    setEstorno(null);
    try {
      await api(`${caminho}/despesas/${despesaId}/estornar`, { method: 'POST', body: JSON.stringify({ motivo }) });
      load(); flash('Despesa estornada');
    } catch (e) { flash(e.message || 'Falha ao estornar despesa'); }
  }
  async function copiarLink(caminho = '', aviso = 'Link público copiado') {
    try {
      await navigator.clipboard.writeText(caminho.startsWith('/apresentacao/') ? `${window.location.origin}${caminho}` : `${window.location.origin}/apresentacao${caminhoAtivo(i)}${caminho}`);
      flash(aviso);
    } catch { flash('Não foi possível copiar o link'); }
  }
  const mapa = mapsUrl(i);
  const padrao = ehTerreno(i.categoria) ? [...DOC_PADRAO, ['pre_analise', 'Pré-Análise']] : DOC_PADRAO;
  const m2 = v => fmtNum(v, 'm²');
  const dimensoes = [
    ...(ehTerreno(i.categoria) ? [['Área total do lote original', m2(i.areaLoteOriginal ?? i.areaTotal)], ...(i.areaLoteOriginal != null && Number(i.areaLoteOriginal) !== Number(i.areaTotal) ? [['Área total do terreno', m2(i.areaTotal)]] : []), ['Área de recuo', m2(i.areaRecuo)], ['Área remanescente', m2(remanescente(i))], ['Área edificada', m2(i.areaConstruida)], ['Largura', fmtNum(i.medidasTerreno ? JSON.parse(i.medidasTerreno).largura ?? i.frenteImovel : i.frenteImovel, 'm')], ['Profundidade', fmtNum(i.profundidade, 'm')], ['Perímetro', fmtNum(i.perimetro, 'm')], ...(i.categoria === 'terreno_galpao' ? [['Área Útil', m2(i.areaUtil)]] : [])] : [['Área Bruta Locável (ABL)', m2(i.areaTotal)], ['Área Útil', m2(i.areaUtil)]]),
    ...(i.areas || []).map(a => [a.nome, m2(a.area)]),
    ['Pé direito', fmtNum(i.peDireito, 'mts')], ...(ehTerreno(i.categoria) ? [] : [['Frente', fmtNum(i.frenteImovel, 'mts')]]), ['Vagas', fmtNum(i.vagas)],
    ['Acessibilidade', i.acessibilidade || '—'], ['Infraestrutura', i.infraestrutura || '—'], ['Restrições de uso', i.restricoesUso || '—'],
  ];
  const termos = [
    ['CDU', fmtMoney(i.cdu)], ['Aluguel', fmtMoney(i.aluguel)], ['IPTU', fmtMoney(i.iptu)], ['Condomínio', fmtMoney(i.condominio)],
    ['Custo mensal total', fmtMoney(custo)], ['Carência', fmtNum(i.carenciaMeses, 'meses')],
    ['Preço de venda', fmtMoney(i.precoVenda)], ['Período de contrato', i.periodoContrato || '—'],
  ];

  return (
    <>
      {editDoc && <Modal title="Renomear documento" onClose={() => setEditDoc(null)}><form onSubmit={renomearDoc} className="inline-form"><div className="field grow"><label htmlFor="novo-nome-doc">Nome</label><input id="novo-nome-doc" required maxLength={255} value={editDoc.nome} onChange={e => setEditDoc({ ...editDoc, nome: e.target.value })} /></div><button className="btn btn-primary">Salvar</button></form></Modal>}
      <Confirmacao pedido={excluirSeg && { titulo: 'Excluir apresentação?', texto: `${excluirSeg.codigo} · ${excluirSeg.nome}. O link público desta apresentação deixa de abrir. O imóvel e a apresentação principal não mudam.`, rotulo: 'Excluir', perigo: true }} onClose={() => setExcluirSeg(null)} onConfirm={() => { const { segmento } = excluirSeg; setExcluirSeg(null); operarSegmento(segmento, 'excluir'); }} />
      <Confirmacao pedido={estorno && { titulo: 'Estornar despesa?', texto: `${estorno.descricao} · ${fmtMoney(estorno.valor)}. A despesa fica no histórico como estornada.`, rotulo: 'Estornar', perigo: true, campo: 'Motivo (opcional)' }} onClose={() => setEstorno(null)} onConfirm={motivo => estornarDespesa(estorno.id, motivo)} />
      {excluir && <Modal title="Excluir imóvel?" description={`${i.codigo} — ${i.endereco}${i.numero ? `, ${i.numero}` : ''}`} onClose={() => !excluir.ocupado && setExcluir(null)}
        footer={<><button className="btn btn-ghost" disabled={excluir.ocupado} onClick={() => setExcluir(null)}>Cancelar</button>
          {excluir.erro && i.status !== 'inativo' && <button className="btn btn-outline" disabled={excluir.ocupado} onClick={arquivar}>Marcar como inativo</button>}
          {!excluir.erro && <button className="btn btn-danger" disabled={excluir.ocupado} onClick={confirmarExclusao}>{excluir.ocupado ? 'Excluindo...' : 'Excluir definitivamente'}</button>}</>}>
        <div className="collection-modal-form">
          {excluir.erro ? <div className="alert error" role="alert">{excluir.erro}</div>
            : <p>O imóvel, as fotos, os documentos, as análises e as despesas vinculadas serão apagados e não podem ser recuperados. Se ele já teve negociação, prefira marcá-lo como inativo.</p>}
        </div>
      </Modal>}
      <PageHeader title={`${i.codigo} — ${i.endereco}${i.numero ? `, ${i.numero}` : ''}`} actions={<div className="page-actions">
          <a className="btn btn-primary" href={`/apresentacao${caminhoAtivo(i)}`} target="_blank" rel="noopener">Apresentação</a>
          <a className="btn btn-ghost" href={`/apresentacao${caminhoAtivo(i)}/pdf`} target="_blank" rel="noopener">PDF</a>
          <button className="btn btn-ghost" onClick={() => copiarLink()}>Copiar link</button>
          <Link className="btn btn-ghost" to={`${caminhoAtivo(i)}/editar`} state={{ backgroundLocation: location }}>Editar</Link>
          {isAdmin && <button className="btn btn-ghost collection-delete" onClick={() => setExcluir({})}>Excluir</button>}
      </div>} />

      <div className="panel"><div className="detail-head">
        {foto ? <img className="detail-photo" src={`/uploads/${foto.arquivo}`} /> : <div className="detail-photo" />}
        <div className="detail-info">
          <h1>{i.titulo || `${i.endereco}${i.numero ? `, ${i.numero}` : ''}`}</h1>
          <div className="sub">{[i.bairro, i.cidade].filter(Boolean).join(' – ')} – {i.uf}{i.cep ? ` · CEP ${i.cep}` : ''}</div>
          <div className="chips">
            <span className={`badge ${i.status}`}>{STATUS[i.status]}</span>
            <span className="badge disponivel">{TIPOS_IMOVEL[i.tipo] || i.tipo}</span>
            {i.categoria && <span className="badge apresentado">{CATEGORIAS[i.categoria] || i.categoria}</span>}
            {i.periodoContrato && <span className="badge negociacao">{i.periodoContrato}</span>}
          </div>
          <dl className="detail-summary">
            <div><dt>{ehTerreno(i.categoria) ? 'Área total' : 'ABL'}</dt><dd>{fmtNum(i.areaTotal, 'm²')}</dd></div>
            <div><dt>Custo mensal total</dt><dd>{fmtMoney(custo)}</dd></div>
            {i.tipo === 'venda' && <div><dt>Venda</dt><dd>{fmtMoney(i.precoVenda)}</dd></div>}
          </dl>
          {mapa && <a className="text-link" href={mapa} target="_blank" rel="noopener noreferrer">Ver no Google Maps <ArrowSquareOut size={14} /></a>}
          {i.descricao && <p className="detail-description">{i.descricao}</p>}
        </div>
      </div></div>

      <div className="panel">
        <div className="detail-columns">
          {[['Dimensões', dimensoes], ['Termos comerciais', termos]].map(([titulo, itens]) => <section key={titulo}>
            <h2>{titulo}</h2>
            <dl className="detail-list">{itens.map(([l, v]) => <Fragment key={l}><dt>{l}</dt><dd>{v}</dd></Fragment>)}</dl>
          </section>)}
        </div>
      </div>

      <div className="panel">
        <h2>Vínculos</h2>
        <dl className="detail-links">
          <div>
            <dt>Proprietário</dt>
            <dd><strong>{i.proprietarioRel?.nome || i.proprietario || '—'}</strong>{(i.proprietarioRel?.telefone || i.telProprietario) && <small>{i.proprietarioRel?.telefone || i.telProprietario}</small>}</dd>
          </div>
          <div>
            <dt>Operador do ponto</dt>
            <dd><strong>{i.operador?.nome || '—'}</strong>{i.operador && <small>{[i.operador.marca, i.operador.telefone].filter(Boolean).join(' · ')}</small>}</dd>
          </div>
          <div>
            <dt>Executivo comercial</dt>
            <dd><strong>{i.parceiro?.nome || '—'}</strong>{i.parceiro && <small>{[TIPOS_PARCEIRO[i.parceiro.tipo], registroProfissional(i.parceiro), i.parceiro.telefone].filter(Boolean).join(' · ')}</small>}</dd>
          </div>
          {i.observacoes && <div className="detail-links-wide"><dt>Observações na apresentação</dt><dd className="detail-prewrap">{i.observacoes}</dd></div>}
        </dl>
      </div>

      {isAdmin && <div className="panel">
        <h2>Despesas do imóvel</h2>
        <form onSubmit={addDespesa} className="inline-form">
          <div className="field grow"><label htmlFor="desp-descricao">Descrição</label><input id="desp-descricao" required value={despesaForm.descricao} onChange={e => setDespesaForm({ ...despesaForm, descricao: e.target.value })} placeholder="Ex.: chaveiro, limpeza" /></div>
          <div className="field"><label htmlFor="desp-valor">Valor</label><DinheiroInput id="desp-valor" required value={despesaForm.valor} onChange={v => setDespesaForm({ ...despesaForm, valor: v })} /></div>
          <div className="field"><label htmlFor="desp-data">Data</label><input id="desp-data" type="date" value={despesaForm.data} onChange={e => setDespesaForm({ ...despesaForm, data: e.target.value })} /></div>
          <button className="btn btn-ghost" type="submit">Adicionar despesa</button>
        </form>
        {(i.despesas || []).length > 0 ? (
          <table className="detail-table"><thead><tr><th>Descrição</th><th>Valor</th><th>Data</th><th className="col-acoes" /></tr></thead>
            <tbody>{i.despesas.map(d => (
              <tr key={d.id} className={d.estornada ? 'is-estornada' : undefined}>
                <td>{d.descricao}{d.estornada && <span className="badge perdido">Estornada</span>}</td>
                <td>{fmtMoney(d.valor)}</td>
                <td>{d.data ? String(d.data).slice(0, 10).split('-').reverse().join('/') : '—'}</td>
                <td>{!d.estornada && <button className="btn btn-ghost btn-sm collection-delete" onClick={() => setEstorno(d)}>Estornar</button>}</td>
              </tr>
            ))}</tbody>
            <tfoot><tr><td><b>Total</b></td><td colSpan={3}><b>{fmtMoney(i.despesas.filter(d => !d.estornada).reduce((s, d) => s + Number(d.valor || 0), 0))}</b></td></tr></tfoot>
          </table>
        ) : <p className="muted">Nenhuma despesa registrada.</p>}
      </div>}

      <div className="panel">
        <div className="panel-head">
          <h2>Fotos</h2>
          {i.fotos.length > 0 && <div className="page-actions">
            <a className="btn btn-ghost btn-sm" href={`/apresentacao${caminhoAtivo(i)}/fotos`} target="_blank" rel="noopener noreferrer">Abrir galeria pública <ArrowSquareOut size={14} /></a>
            <button className="btn btn-ghost btn-sm" onClick={() => copiarLink('/fotos', 'Link da galeria copiado')}>Copiar link da galeria</button>
          </div>}
        </div>
        <PhotoUploader busy={enviando} onAdd={uploadFotos} onCover={key => acaoFoto(key, 'capa')} onRemove={key => acaoFoto(key, 'remover')}
          items={i.fotos.map(f => ({ key: String(f.id), src: `/uploads/${f.arquivo}`, capa: f.principal }))} />
      </div>

      <div className="panel">
        <h2>Documentos</h2>
        <p>Documentação: <strong>{padrao.filter(([tipo]) => tipo !== 'convencao' || Number(i.condominio) > 0).every(([tipo]) => i.documentos.some(d => d.tipo === tipo)) ? 'Completa' : 'Pendente'}</strong></p>
        <ul>{padrao.map(([tipo, nome]) => <li key={tipo}>{nome}: {i.documentos.some(d => d.tipo === tipo) ? 'Recebido' : tipo === 'convencao' && !(Number(i.condominio) > 0) ? 'Quando aplicável' : 'Pendente'}</li>)}</ul>
        <form onSubmit={addDoc} className="inline-form">
          <div className="field"><label htmlFor="doc-tipo">Tipo</label><Selecao id="doc-tipo" value={docTipo} onChange={e => setDocTipo(e.target.value)}>{DOC_TIPOS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Selecao></div>
          <div className="field grow"><label htmlFor="doc-nome">Nome <span className="collection-optional">Opcional</span></label><input id="doc-nome" value={docNome} onChange={e => setDocNome(e.target.value)} /></div>
          <div className="field grow"><label htmlFor="doc-url">Link <span className="collection-optional">Opcional</span></label><input id="doc-url" value={docUrl} onChange={e => setDocUrl(e.target.value)} placeholder="https://" /></div>
          <div className="field"><label htmlFor="doc-arquivo">Arquivo</label><input id="doc-arquivo" ref={docFileRef} type="file" /></div>
          {docTipo === 'pre_analise' && ehTerreno(i.categoria) && <label><input type="checkbox" name="publicar" /> Publicar Pré-Análise na apresentação</label>}
          <button className="btn btn-ghost">Adicionar documento</button>
        </form>
        {i.documentos.length === 0 && <p className="muted">Nenhum documento anexado.</p>}
        {i.documentos.length > 1 && <p className="muted">Arraste os documentos para ordená-los ou use as setas. A apresentação segue essa ordem.</p>}
        <table className="detail-table document-order"><tbody>
          {i.documentos.map((d, index) => (
            <tr key={d.id} onDragOver={e => { if (arrastandoDoc.current !== null && !ordenando) e.preventDefault(); }} onDrop={e => { e.preventDefault(); const origem = i.documentos.findIndex(doc => doc.id === arrastandoDoc.current); arrastandoDoc.current = null; ordenarDocs(origem, index); }}>
              <td className="document-order-controls">
                <span className="document-drag" draggable={!ordenando} onDragStart={e => { arrastandoDoc.current = d.id; e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(d.id)); }} onDragEnd={() => { arrastandoDoc.current = null; }} aria-hidden="true" title="Arrastar para reorganizar"><DotsSixVertical size={20} /></span>
                <button type="button" className="icon-button" aria-label={`Mover ${d.nome} para cima`} disabled={ordenando || index === 0} onClick={() => ordenarDocs(index, index - 1)}><ArrowUp size={16} /></button>
                <button type="button" className="icon-button" aria-label={`Mover ${d.nome} para baixo`} disabled={ordenando || index === i.documentos.length - 1} onClick={() => ordenarDocs(index, index + 1)}><ArrowDown size={16} /></button>
              </td>
              <td><b>{DOC_TIPOS.find(t => t[0] === d.tipo)?.[1] || d.tipo}</b>{d.tipo === 'pre_analise' && ehTerreno(i.categoria) && <label><input type="checkbox" checked={d.publicar} onChange={e => api(`${caminho}/documentos/${d.id}`, { method: 'PATCH', body: JSON.stringify({ publicar: e.target.checked }) }).then(load).catch(err => flash(err.message))} /> Exibir na apresentação</label>}</td>
              <td>{d.url || d.arquivo ? <a href={d.url || `/uploads/${d.arquivo}?token=${arquivoToken}`} target="_blank" rel="noopener noreferrer">{d.nome}</a> : d.nome}</td>
              <td className="col-acoes"><button type="button" className="btn btn-ghost btn-sm" aria-label={`Renomear ${d.nome}`} onClick={() => setEditDoc({ id: d.id, nome: d.nome })}><PencilSimple size={18} /></button><button className="btn btn-ghost btn-sm collection-delete" onClick={() => api(`${caminho}/documentos/${d.id}`, { method: 'DELETE' }).then(load)}>Excluir</button></td>
            </tr>
          ))}
        </tbody></table>
      </div>

      <div className="panel">
        <div className="panel-head">
          <h2>Apresentações por segmento</h2>
          <div className="page-actions"><button className="btn btn-gold btn-sm" disabled={Boolean(segOcupado)} aria-expanded={novoSegmento !== null} onClick={() => setNovoSegmento(novoSegmento === null ? '' : null)}>Nova apresentação</button></div>
        </div>
        <p className="muted">A apresentação do imóvel adaptada ao segmento do cliente: a 2ª folha ganha os concorrentes mapeados em um raio de 1 km. Uma por segmento; o código é o do imóvel com o sufixo do segmento.</p>
        {novoSegmento !== null && <form className="inline-form" onSubmit={e => { e.preventDefault(); if (novoSegmento) operarSegmento(novoSegmento, 'gerar'); }}>
          <div className="field grow"><label htmlFor="seg-novo">Segmento</label><Selecao id="seg-novo" required value={novoSegmento} onChange={e => setNovoSegmento(e.target.value)}>
            <option value="">Selecionar segmento…</option>
            {SEGMENTOS.map(s => { const feita = i.apresentacoesSegmento?.some(a => a.segmento === s.chave); return <option key={s.chave} value={s.chave} disabled={feita}>{s.nome} · {i.codigo}-{s.sufixo}{feita ? ' (já gerada)' : ''}</option>; })}
          </Selecao></div>
          <button className="btn btn-primary" disabled={!novoSegmento || Boolean(segOcupado)}>{segOcupado && segOcupado === novoSegmento ? 'Gerando… pode levar até 1 minuto' : 'Gerar apresentação'}</button>
          <button type="button" className="btn btn-ghost" disabled={Boolean(segOcupado)} onClick={() => setNovoSegmento(null)}>Cancelar</button>
        </form>}
        {i.apresentacoesSegmento?.length ? <table className="detail-table"><thead><tr><th>Código</th><th>Segmento</th><th>Concorrentes em 1 km</th><th>Gerada em</th><th className="col-acoes" /></tr></thead>
          <tbody>{i.apresentacoesSegmento.map(a => <tr key={a.segmento}>
            <td><b>{a.codigo}</b></td>
            <td>{a.nome}</td>
            <td>{a.concorrentes ? a.concorrentes.total : <span className="muted">Consulta indisponível: regenere</span>}</td>
            <td>{new Date(a.geradoEm).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</td>
            <td className="col-acoes"><div className="page-actions">
              <a className="btn btn-ghost btn-sm" href={a.url} target="_blank" rel="noopener noreferrer">Abrir</a>
              <a className="btn btn-ghost btn-sm" href={`${a.url}/pdf`} target="_blank" rel="noopener noreferrer">PDF</a>
              <button className="btn btn-ghost btn-sm" onClick={() => copiarLink(a.url, `Link de ${a.codigo} copiado`)}>Copiar link</button>
              <button className="btn btn-ghost btn-sm" disabled={Boolean(segOcupado)} onClick={() => operarSegmento(a.segmento, 'regenerar')}>{segOcupado === a.segmento ? 'Regenerando…' : 'Regenerar'}</button>
              <button className="btn btn-ghost btn-sm collection-delete" disabled={Boolean(segOcupado)} aria-label={`Excluir apresentação ${a.codigo}`} onClick={() => setExcluirSeg(a)}>Excluir</button>
            </div></td>
          </tr>)}</tbody></table> : <p className="muted">Nenhuma apresentação por segmento gerada para este imóvel.</p>}
      </div>

      <div className="panel ai-box">
        <div className="panel-head">
          <h2>Flash de Mercado</h2>
          <div className="page-actions">
            {analise && <a className="btn btn-ghost btn-sm" href={`/inteligencia/${analise.id}?token=${arquivoToken}`} target="_blank" rel="noopener noreferrer">Documento completo <ArrowSquareOut size={14} /></a>}
            <button className="btn btn-gold btn-sm" onClick={gerarIA} disabled={gerando}>{gerando ? 'Gerando…' : analise ? 'Regenerar análise' : 'Gerar análise'}</button>
          </div>
        </div>
        {analise ? (
          <div className="ai-body">
            <div className="score-ring" style={{ '--score': `${analise.score}%` }}><span>{analise.score}</span></div>
            <div className="ai-text">
              {ai.aviso && <p className="ai-aviso">{ai.aviso}</p>}
              <p>{analise.resumo}</p>
              <h4>Pontos fortes</h4>
              <ul>{ai.pontosFortes.map((p, x) => <li key={x}>{p}</li>)}</ul>
              <h4 className="is-atencao">Atenção</h4>
              <ul>{ai.pontosAtencao.map((p, x) => <li key={x}>{p}</li>)}</ul>
              <h4>Segmentos recomendados</h4>
              <div>{ai.segmentosRecomendados.map((s, x) => <span className="tag" key={x}>{s}</span>)}</div>
              <p className="ai-rodape">{ai.recomendacao} · modelo: {analise.modelo}</p>
            </div>
          </div>
        ) : <p className="ai-vazio">Gere a análise automática deste ponto: score, pontos fortes e segmentos recomendados.</p>}
      </div>

      <div className="panel">
        <h2>Clientes por bairro de interesse</h2><p className="muted">Clientes com interesse neste bairro e área compatível. Quando não for possível verificar a área, o cadastro aparece para conferência. Ao apresentar, a negociação passa a ser acompanhada em <Link to="/oportunidades">Ações das operações</Link>.</p>
        {(() => {
          const apresentadas = new Set(i.oportunidades.map(o => o.empresaId));
          const ativos = empresas.filter(e => e.status !== 'inativo');
          const sugeridos = !['disponivel', 'em_analise'].includes(i.status) ? [] : ativos.map(e => ({ e, p: premissasDoCliente(e, i) }))
            .filter(({ e, p }) => ['compativel', 'parcial'].includes(p.nivel) && !apresentadas.has(e.id))
            .sort((a, b) => (a.p.nivel === b.p.nivel ? a.e.nome.localeCompare(b.e.nome) : a.p.nivel === 'compativel' ? -1 : 1));
          const marca = (ok, rotulo) => ok == null ? null : <span className={`match-crit ${ok ? 'ok' : 'no'}`}>{ok ? '✓' : '✗'} {rotulo}</span>;
          return <>
            {sugeridos.length ? <ul className="match-clientes">{sugeridos.map(({ e, p }) => <li key={e.id}>
              <span><strong>{e.nome}</strong><small>{[e.segmento, listaBairros(e.regioesInteresse).join(', ')].filter(Boolean).join(' · ') || 'Sem premissas'}</small></span>
              <span className="match-crits"><span className={`badge ${p.nivel === 'compativel' ? 'disponivel' : 'negociacao'}`}>{p.nivel === 'compativel' ? 'Compatível' : 'Conferir área'}</span>{marca(p.bairro, 'Bairro')}{marca(p.area, 'Área')}{p.motivo && <span className="match-crit no">{p.motivo}</span>}</span>
              <button className="btn btn-primary btn-sm" onClick={() => addOportunidade(e.id)} aria-label={`Apresentar para ${e.nome}`}>Apresentar</button>
            </li>)}</ul> : <p className="muted">Nenhum cliente disponível para apresentar tem interesse neste bairro e área compatível ou pendente de conferência.</p>}
            <div className="inline-form">
              <div className="field grow"><label htmlFor="apr-empresa">Apresentar para outro cliente</label><Selecao id="apr-empresa" value={empSel} onChange={e => setEmpSel(e.target.value)}>
                <option value="">Selecionar cliente…</option>
                {ativos.filter(e => !apresentadas.has(e.id)).map(e => <option key={e.id} value={e.id}>{e.nome} — {e.segmento || 'sem segmento'}</option>)}
              </Selecao></div>
              <div className="field"><label htmlFor="apr-modalidade">Modalidade</label><Selecao id="apr-modalidade" value={modalidade} onChange={e => setModalidade(e.target.value)}><option value="">{{ venda: 'Ativos à venda', passagem_ponto: 'Passagem de ponto comercial' }[i.tipo] || 'Locação direta'}</option><option value="locacao_direta">Locação direta</option><option value="passagem_ponto">Passagem de ponto comercial</option><option value="venda_ativo">Ativos à venda</option></Selecao></div>
              <button className="btn btn-primary" disabled={!empSel} onClick={() => addOportunidade()}>Registrar apresentação</button>
            </div>
          </>;
        })()}
        {i.oportunidades.length > 0 && (
          <table className="detail-table"><thead><tr><th>Empresa</th><th>Contato</th><th>Etapa</th><th>Proposta</th><th>Apresentação</th><th>Data</th></tr></thead>
            <tbody>{i.oportunidades.map(o => (
              <tr key={o.id}>
                <td><Link to={`/oportunidades?empresaId=${o.empresaId}`}>{o.empresa.nome}</Link></td>
                <td>{[o.empresa.contatoNome, o.empresa.telefone || o.empresa.email].filter(Boolean).join(' · ') || '—'}</td>
                <td><span className={`badge ${o.etapa}`}>{ETAPAS[o.etapa] || o.etapa}</span></td>
                <td>{{ sem_proposta: '—', em_elaboracao: 'Em elaboração', enviada: 'Enviada', em_analise: 'Em análise', contraproposta: 'Contraproposta', aceita: 'Aceita', recusada: 'Recusada' }[o.propostaStatus || 'sem_proposta']}{o.propostaEnviadaEm && <small className="detail-sub">{new Date(`${o.propostaEnviadaEm}T12:00:00`).toLocaleDateString('pt-BR')}</small>}</td>
                <td><a href={`/apresentacao${caminhoAtivo(i)}`} target="_blank" rel="noreferrer">Abrir</a></td>
                <td>{new Date(o.criadoEm).toLocaleDateString('pt-BR')}</td>
              </tr>
            ))}</tbody></table>
        )}
      </div>
    </>
  );
}
