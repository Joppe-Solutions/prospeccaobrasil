import { caminhoAtivo } from '../lib/ativos';
import Negocios from './Negocios';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Selecao from '../components/Selecao';
import { Link } from 'react-router-dom';
import { ArrowRight, ArrowUpRight, Buildings, CurrencyDollar, Paperclip, PencilSimple, Plus, Receipt, Trash, TrendUp, Wallet, Warning } from '@phosphor-icons/react';
import Confirmacao from '../components/Confirmacao';
import { avisar } from '../lib/avisos';
import { api, fmtMoney, useArquivoToken } from '../lib/api';
import { DinheiroInput } from '../components/NumberFields';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import { PageHeader, StatusBadge } from '../components/UI';
import './collections.css';

const TIPOS = { receita: 'Receita', despesa: 'Despesa' };
const CATEGORIAS = { aluguel: 'Aluguel', comissao: 'Comissão', repasse: 'Repasse', imposto: 'Imposto', condominio: 'Condomínio', iptu: 'IPTU', taxa: 'Taxa', deslocamento: 'Deslocamento', documentacao: 'Documentação', anuncio: 'Anúncio', planta: 'Planta', outro: 'Outro' };
const FORMAS = { pix: 'Pix', boleto: 'Boleto', transferencia: 'Transferência', dinheiro: 'Dinheiro', cartao: 'Cartão', outro: 'Outro' };
const STATUS_L = { previsto: { label: 'Previsto', badge: 'pendente' }, pago: { label: 'Pago', badge: 'fechado' }, estornado: { label: 'Estornado', badge: 'perdido' }, vencido: { label: 'Vencido', badge: 'perdido' } };
const EMPTY_L = { tipo: 'receita', categoria: 'aluguel', descricao: '', valor: '', competencia: '', vencimento: '', imovelId: '', empresaId: '', pagador: '', beneficiario: '' };
const fmtData = (v) => v ? String(v).slice(0, 10).split('-').reverse().join('/') : '—';
const isVencido = (l) => l.status === 'previsto' && l.vencimento && String(l.vencimento).slice(0, 10) < new Date().toISOString().slice(0, 10);

export default function Financeiro() {
  const [avulsos, setAvulsos] = useState(false);
  return avulsos ? <Avulsos voltar={() => setAvulsos(false)} /> : <Negocios abrirHistorico={() => setAvulsos(true)} />;
}

function Avulsos({ voltar }) {
  const [data, setData] = useState({ total: 0, qtd: 0, porImovel: [], despesas: [] });
  const [resumo, setResumo] = useState(null);
  const [lancamentos, setLancamentos] = useState([]);
  const [imoveis, setImoveis] = useState([]);
  const [empresas, setEmpresas] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [modal, setModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState(EMPTY_L);
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const [baixa, setBaixa] = useState(null);
  const [baixaForm, setBaixaForm] = useState({ pagoEm: '', valorPago: '', formaPagamento: 'pix' });

  const load = useCallback(async () => {
    setLoading(true); setError('');
    try {
      const [d, r, l] = await Promise.all([
        api('/financeiro'), api('/financeiro/resumo'), api('/financeiro/lancamentos'),
      ]);
      setData(d); setResumo(r); setLancamentos(l);
    } catch (e) { setError(e.message); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  const openCreate = async (tipo = 'receita') => {
    setEditing(null); setForm({ ...EMPTY_L, tipo }); setFormError(''); setModal(true);
    try { setImoveis(await api('/ativos')); } catch { /* opcional */ }
    try { setEmpresas(await api('/empresas')); } catch { /* opcional */ }
  };

  const save = async (e) => {
    e.preventDefault(); setFormError(''); setBusy(true);
    try {
      await api(editing ? `/financeiro/lancamentos/${editing.id}` : '/financeiro/lancamentos', {
        method: editing ? 'PUT' : 'POST',
        body: JSON.stringify({
          ...form,
          valor: String(form.valor).replace(',', '.'),
          imovelId: form.imovelId || null,
          empresaId: form.empresaId || null,
          competencia: form.competencia || null,
          vencimento: form.vencimento || null,
          pagador: form.pagador || null,
          beneficiario: form.beneficiario || null,
        }),
      });
      setModal(false); setEditing(null); avisar(editing ? 'Lançamento atualizado.' : 'Lançamento registrado.'); await load();
    } catch (e2) { setFormError(e2.message); } finally { setBusy(false); }
  };

  const openEdit = (l) => {
    setEditing(l);
    setForm({
      tipo: l.tipo, categoria: l.categoria, descricao: l.descricao,
      valor: String(l.valor), competencia: l.competencia ? String(l.competencia).slice(0, 10) : '',
      vencimento: l.vencimento ? String(l.vencimento).slice(0, 10) : '',
      imovelId: l.imovelId || '', empresaId: l.empresaId || '',
      pagador: l.pagador || '', beneficiario: l.beneficiario || '',
    });
    setFormError(''); setModal(true);
    api('/ativos').then(setImoveis).catch(() => {});
    api('/empresas').then(setEmpresas).catch(() => {});
  };

  const duplicar = async (l) => {
    setBusy(true); setFormError('');
    try {
      await api(`/financeiro/lancamentos/${l.id}/duplicar`, { method: 'POST' });
      avisar('Lançamento duplicado.'); await load();
    } catch (e2) { setFormError(e2.message); } finally { setBusy(false); }
  };

  const uploadComprovante = async (l, file) => {
    if (!file) return;
    setBusy(true); setFormError('');
    try {
      const fd = new FormData(); fd.append('comprovante', file);
      await api(`/financeiro/lancamentos/${l.id}/comprovante`, { method: 'POST', body: fd });
      avisar('Comprovante anexado.'); await load();
    } catch (e2) { setFormError(e2.message); } finally { setBusy(false); }
  };

  const abrirBaixa = (l) => {
    setBaixaForm({ pagoEm: '', valorPago: String(l.valor), formaPagamento: 'pix' });
    setFormError(''); setBaixa(l);
  };
  const confirmarBaixa = async (e) => {
    e.preventDefault(); setFormError(''); setBusy(true);
    try {
      await api(`/financeiro/lancamentos/${baixa.id}/baixar`, {
        method: 'POST',
        body: JSON.stringify({ pagoEm: baixaForm.pagoEm || null, valorPago: baixaForm.valorPago, formaPagamento: baixaForm.formaPagamento }),
      });
      setBaixa(null); avisar('Baixa registrada.'); await load();
    } catch (e2) { setFormError(e2.message); } finally { setBusy(false); }
  };
  const [pedido, setPedido] = useState(null); // { tipo: 'excluir' | 'estornar', l }
  const excluirLancamento = async (l) => {
    setBusy(true); setFormError('');
    try { await api(`/financeiro/lancamentos/${l.id}`, { method: 'DELETE' }); avisar('Lançamento excluído.'); await load(); }
    catch (e2) { setFormError(e2.message); return false; } finally { setBusy(false); }
  };
  const estornar = async (l, motivo) => {
    setBusy(true); setFormError('');
    try {
      await api(`/financeiro/lancamentos/${l.id}/estornar`, { method: 'POST', body: JSON.stringify({ motivo }) });
      avisar('Lançamento estornado.'); await load();
    } catch (e2) { setFormError(e2.message); return false; } finally { setBusy(false); }
  };

  const columns = useMemo(() => [
    {
      id: 'imovel',
      header: 'Imóvel',
      accessorFn: d => `${d.imovel?.codigo || ''} ${d.imovel?.endereco || ''} ${d.imovel?.bairro || ''}`,
      cell: ({ row }) => {
        const i = row.original.imovel;
        return <Link className="collection-cell-stack collection-title-link" to={caminhoAtivo(row.original.imovel)}>
          <span className="collection-code">{i?.codigo || '—'}</span>
          <strong>{i?.endereco || 'Imóvel'}{i?.numero ? `, ${i.numero}` : ''}</strong>
          <small>{[i?.bairro, i?.cidade].filter(Boolean).join(' · ') || '—'}</small>
        </Link>;
      },
    },
    { accessorKey: 'descricao', header: 'Despesa', cell: ({ getValue }) => <strong>{getValue()}</strong> },
    {
      id: 'valor',
      accessorFn: (d) => Number(d.valor) || 0,
      header: 'Valor',
      cell: ({ getValue }) => <span className="collection-money">{fmtMoney(getValue())}</span>,
    },
    {
      id: 'data',
      header: 'Data',
      accessorFn: d => d.data || d.criadoEm,
      cell: ({ getValue }) => fmtData(getValue()),
    },
  ], []);

  const arquivoToken = useArquivoToken();
  const colLanc = useMemo(() => [
    { accessorKey: 'descricao', header: 'Lançamento', cell: ({ row }) => {
      const l = row.original;
      return <span className="collection-cell-stack">
        <strong>{l.descricao}</strong>
        <small>{TIPOS[l.tipo]} · {CATEGORIAS[l.categoria] || l.categoria}{l.imovel ? ` · ${l.imovel.codigo}` : ''}{l.empresa ? ` · ${l.empresa.nome}` : ''}{(l.pagador || l.beneficiario) ? ` · ${[l.pagador && `pg: ${l.pagador}`, l.beneficiario && `pgto: ${l.beneficiario}`].filter(Boolean).join(' / ')}` : ''}</small>
      </span>;
    } },
    { accessorKey: 'tipo', header: 'Tipo', cell: ({ getValue }) => TIPOS[getValue()] || getValue() },
    { id: 'vencimento', accessorFn: (l) => l.vencimento || '', header: 'Vencimento', cell: ({ getValue }) => fmtData(getValue()) },
    { id: 'valor', accessorFn: (l) => Number(l.valor) || 0, header: 'Valor', cell: ({ getValue, row }) => (
      <span className="collection-money" style={row.original.tipo === 'despesa' ? { color: '#c96a5a' } : { color: '#4f9e78' }}>{row.original.tipo === 'despesa' ? '−' : '+'}{fmtMoney(getValue())}</span>
    ) },
    { accessorKey: 'status', header: 'Status', cell: ({ getValue, row }) => {
      const l = row.original;
      const key = isVencido(l) ? 'vencido' : getValue();
      const s = STATUS_L[key] || { label: key, badge: key };
      return <StatusBadge status={s.badge} label={s.label + (l.status === 'pago' && l.valorPago ? ` · ${fmtMoney(l.valorPago)}` : '')} />;
    } },
    { id: 'acoes', header: '', enableSorting: false, enableHiding: false, cell: ({ row }) => {
      const l = row.original;
      return <div className="collection-row-actions">
        {l.comprovante && <a className="icon-button" href={`/uploads/${encodeURIComponent(l.comprovante)}?token=${arquivoToken}`} target="_blank" rel="noopener noreferrer" title="Ver comprovante" aria-label={`Comprovante de ${l.descricao}`}><ArrowUpRight size={16} /></a>}
        {l.status === 'previsto' && <>
          <button className="icon-button" title="Baixar (registrar pagamento)" aria-label={`Baixar ${l.descricao}`} onClick={() => abrirBaixa(l)}><Receipt size={17} /></button>
          <button className="icon-button" title="Editar" aria-label={`Editar ${l.descricao}`} onClick={() => openEdit(l)}><PencilSimple size={16} /></button>
        </>}
        {l.status !== 'estornado' && <>
          <label className="icon-button" title="Anexar comprovante" aria-label={`Anexar comprovante a ${l.descricao}`} style={{ cursor: 'pointer' }}>
            <Paperclip size={16} />
            <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" style={{ display: 'none' }} onChange={e => uploadComprovante(l, e.target.files?.[0])} />
          </label>
          <button className="icon-button" title="Duplicar" aria-label={`Duplicar ${l.descricao}`} onClick={() => duplicar(l)}>⧉</button>
          <button className="icon-button collection-delete" title="Estornar" aria-label={`Estornar ${l.descricao}`} onClick={() => setPedido({ tipo: 'estornar', l: l })}>↩</button>
          {l.status === 'previsto' && <button className="icon-button collection-delete" title="Excluir (lançado por engano)" aria-label={`Excluir ${l.descricao}`} onClick={() => setPedido({ tipo: 'excluir', l: l })}><Trash size={16} /></button>}
        </>}
      </div>;
    } },
  ], [arquivoToken]);

  const count = v => (loading || error ? '—' : v);

  return <div className="collection-page">
    <Confirmacao pedido={pedido && (pedido.tipo === 'excluir'
      ? { titulo: 'Excluir lançamento previsto?', texto: `"${pedido.l.descricao}" será apagado. Esta ação não pode ser desfeita.`, rotulo: 'Excluir', perigo: true }
      : { titulo: 'Estornar lançamento?', texto: `"${pedido.l.descricao}" fica no histórico como estornado.`, rotulo: 'Estornar', perigo: true, campo: 'Motivo (opcional)' })}
      busy={busy} erro={formError} onClose={() => { setPedido(null); setFormError(''); }}
      onConfirm={async motivo => { const ok = pedido.tipo === 'excluir' ? await excluirLancamento(pedido.l) : await estornar(pedido.l, motivo); if (ok !== false) setPedido(null); }} />
    <PageHeader
      eyebrow="Controle financeiro"
      title="Financeiro"
      description="Lançamentos avulsos e despesas por imóvel, separados dos resultados por negócio."
      actions={<div style={{ display: 'flex', gap: 10 }}>
        <button className="btn btn-outline" onClick={voltar}>Negócios</button>
        <button className="btn btn-ghost" onClick={() => openCreate('despesa')}><Plus size={18} weight="bold" /> Nova despesa</button>
        <button className="btn btn-gold" onClick={() => openCreate('receita')}><Plus size={18} weight="bold" /> Nova receita</button>
      </div>}
    />
        {formError && !modal && !baixa && <div className="alert error" role="alert">{formError}</div>}
    <div className="collection-stats">
      <div>
        <span className="collection-stat-icon is-green"><TrendUp size={21} /></span>
        <span><small>Total a receber</small><strong>{count(fmtMoney(resumo?.receitaPrevista))}</strong></span>
      </div>
      <div>
        <span className="collection-stat-icon is-green"><Receipt size={21} /></span>
        <span><small>Total recebido</small><strong>{count(fmtMoney(resumo?.receitaRealizada))}</strong></span>
      </div>
      <div>
        <span className="collection-stat-icon is-red"><Receipt size={21} /></span>
        <span><small>Total a pagar</small><strong>{count(fmtMoney(resumo?.despesaPrevista))}</strong></span>
      </div>
      <div>
        <span className="collection-stat-icon"><Wallet size={21} /></span>
        <span><small>Total pago</small><strong>{count(fmtMoney(resumo?.despesaRealizada))}</strong></span>
      </div>
      <div>
        <span className="collection-stat-icon is-gold"><CurrencyDollar size={21} /></span>
        <span><small>Resultado líquido</small><strong>{count(fmtMoney(resumo?.resultadoRealizado))}</strong></span>
      </div>
      <div>
        <span className="collection-stat-icon is-red"><Warning size={21} /></span>
        <span><small>Valores vencidos</small><strong>{count(`${resumo?.vencidos?.qtd ?? 0} · ${fmtMoney(resumo?.vencidos?.total)}`)}</strong></span>
      </div>
    </div>

    <section className="panel collection-panel" style={{ marginBottom: 18 }}>
      <div className="collection-section-head">
        <div><h2>Lançamentos</h2><p>Receitas e despesas com baixa e estorno — histórico preservado.</p></div>
        <span className="collection-section-symbol"><CurrencyDollar size={22} /></span>
      </div>
      <DataTable
        columns={colLanc}
        data={lancamentos}
        loading={loading}
        error={error}
        searchPlaceholder="Buscar lançamento..."
        exportName="lancamentos.csv"
        emptyTitle="Nenhum lançamento"
        emptyDescription="Registre receitas e despesas no botão Novo lançamento."
      />
    </section>

    {!!resumo?.porImovel?.length && (
      <section className="panel collection-panel" style={{ marginBottom: 18 }}>
        <div className="collection-section-head">
          <div><h2>Resultado financeiro por imóvel</h2><p>Comissão líquida = receita bruta − despesas − impostos − repasses.</p></div>
          <span className="collection-section-symbol"><Buildings size={22} /></span>
        </div>
        <DataTable
          columns={[
            { id: 'imovel', header: 'Imóvel', accessorFn: r => `${r.imovel?.codigo || ''} ${r.imovel?.titulo || ''}`, cell: ({ row }) => (
              <Link className="collection-cell-stack collection-title-link" to={caminhoAtivo(row.original.imovel)}>
                <span className="collection-code">{row.original.imovel?.codigo || '—'}</span>
                <strong>{row.original.imovel?.titulo || 'Imóvel'}</strong>
              </Link>
            ) },
            { id: 'receita', accessorFn: r => r.receita, header: 'Receita bruta', cell: ({ getValue }) => <span className="collection-money">{fmtMoney(getValue())}</span> },
            { id: 'despesa', accessorFn: r => r.despesa, header: 'Despesas', cell: ({ getValue }) => <span className="collection-money">{fmtMoney(getValue())}</span> },
            { id: 'impostos', accessorFn: r => r.impostos, header: 'Impostos', cell: ({ getValue }) => <span className="collection-money">{fmtMoney(getValue())}</span> },
            { id: 'repasses', accessorFn: r => r.repasses, header: 'Repasses', cell: ({ getValue }) => <span className="collection-money">{fmtMoney(getValue())}</span> },
            { id: 'comissao', accessorFn: r => r.comissaoLiquida, header: 'Comissão líquida', cell: ({ getValue }) => <strong className="collection-money">{fmtMoney(getValue())}</strong> },
            { accessorKey: 'situacao', header: 'Situação', cell: ({ getValue }) => <StatusBadge status={getValue() === 'concluido' ? 'fechado' : 'pendente'} label={getValue() === 'concluido' ? 'Concluído' : 'Pendente'} /> },
          ]}
          data={resumo.porImovel}
          loading={loading}
          search={false}
          exportName="resultado-por-imovel.csv"
          emptyTitle="Sem resultados"
        />
      </section>
    )}

    {!!data.porImovel?.length && (
      <section className="panel collection-panel" style={{ marginBottom: 18 }}>
        <div className="collection-section-head">
          <div><h2>Custos de imóvel (legado)</h2><p>Despesas cadastradas no detalhe de cada imóvel.</p></div>
          <span className="collection-section-symbol"><CurrencyDollar size={22} /></span>
        </div>
        <div className="collection-stats" style={{ margin: 0 }}>
          {data.porImovel.slice(0, 6).map(row => (
            <Link key={row.imovel?.id || row.imovel?.codigo} to={caminhoAtivo(row.imovel)} style={{ textDecoration: 'none', color: 'inherit' }}>
              <span className="collection-stat-icon"><Buildings size={18} /></span>
              <span>
                <small>{row.imovel?.codigo} · {row.qtd} lançamento{row.qtd === 1 ? '' : 's'}</small>
                <strong>{fmtMoney(row.total)}</strong>
              </span>
            </Link>
          ))}
        </div>
      </section>
    )}

    <section className="panel collection-panel">
      <div className="collection-section-head">
        <div><h2>Despesas por imóvel</h2><p>Custos registrados no detalhe de cada imóvel.</p></div>
      </div>
      <DataTable
        columns={columns}
        data={data.despesas || []}
        loading={loading}
        error={error}
        searchPlaceholder="Buscar imóvel ou despesa..."
        exportName="financeiro.csv"
        emptyTitle="Nenhuma despesa registrada"
        emptyDescription="Abra um imóvel e registre planta, deslocamento e outros custos."
        toolbar={error && <button className="btn btn-ghost btn-sm" onClick={load}>Tentar novamente</button>}
      />
    </section>

    {modal && <Modal
      title={editing ? 'Editar lançamento' : `Nova ${form.tipo === 'despesa' ? 'despesa' : 'receita'}`}
      description={editing ? 'Somente lançamentos previstos podem ser editados.' : 'Receita ou despesa com vencimento e vínculo opcional a imóvel/empresa.'}
      onClose={() => !busy && (setModal(false), setEditing(null))}
      footer={<><button className="btn btn-ghost" disabled={busy} onClick={() => (setModal(false), setEditing(null))}>Cancelar</button><button className="btn btn-primary" type="submit" form="lanc-form" disabled={busy}>{busy ? 'Salvando...' : editing ? 'Salvar alterações' : 'Registrar lançamento'}<ArrowRight size={17} /></button></>}
    >
      <form id="lanc-form" className="collection-modal-form" onSubmit={save}>
        {formError && <div className="alert error" role="alert">{formError}</div>}
        <div className="field"><label htmlFor="l-tipo">Tipo</label><Selecao id="l-tipo" value={form.tipo} onChange={e => setForm({ ...form, tipo: e.target.value })}>{Object.entries(TIPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao></div>
        <div className="field"><label htmlFor="l-cat">Categoria</label><Selecao id="l-cat" value={form.categoria} onChange={e => setForm({ ...form, categoria: e.target.value })}>{Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao></div>
        <div className="field"><label htmlFor="l-desc">Descrição <span className="required">*</span></label><input id="l-desc" required value={form.descricao} onChange={e => setForm({ ...form, descricao: e.target.value })} placeholder="Ex.: Comissão locação PB-001" /></div>
        <div className="field"><label htmlFor="l-valor">Valor (R$) <span className="required">*</span></label><DinheiroInput id="l-valor" required value={form.valor} onChange={v => setForm({ ...form, valor: v })} /></div>
        <div className="field"><label htmlFor="l-comp">Competência</label><input id="l-comp" type="date" value={form.competencia} onChange={e => setForm({ ...form, competencia: e.target.value })} /></div>
        <div className="field"><label htmlFor="l-venc">Vencimento</label><input id="l-venc" type="date" value={form.vencimento} onChange={e => setForm({ ...form, vencimento: e.target.value })} /></div>
        <div className="field"><label htmlFor="l-pagador">Pagador</label><input id="l-pagador" value={form.pagador} onChange={e => setForm({ ...form, pagador: e.target.value })} placeholder="Quem paga / é cobrado" /></div>
        <div className="field"><label htmlFor="l-benef">Beneficiário</label><input id="l-benef" value={form.beneficiario} onChange={e => setForm({ ...form, beneficiario: e.target.value })} placeholder="Quem recebe o valor" /></div>
        <div className="field"><label htmlFor="l-imovel">Imóvel</label><Selecao id="l-imovel" value={form.imovelId} onChange={e => setForm({ ...form, imovelId: e.target.value })}><option value="">Nenhum</option>{imoveis.map(i => <option key={i.id} value={i.id}>{i.codigo} — {i.titulo || i.endereco}</option>)}</Selecao></div>
        <div className="field"><label htmlFor="l-empresa">Empresa</label><Selecao id="l-empresa" value={form.empresaId} onChange={e => setForm({ ...form, empresaId: e.target.value })}><option value="">Nenhuma</option>{empresas.map(em => <option key={em.id} value={em.id}>{em.nome}</option>)}</Selecao></div>
      </form>
    </Modal>}

    {baixa && <Modal
      title={`Baixar: ${baixa.descricao}`}
      description="Registra o pagamento/recebimento. O lançamento é preservado no histórico."
      onClose={() => !busy && setBaixa(null)}
      footer={<><button className="btn btn-ghost" disabled={busy} onClick={() => setBaixa(null)}>Cancelar</button><button className="btn btn-primary" type="submit" form="baixa-form" disabled={busy}>{busy ? 'Baixando...' : 'Confirmar baixa'}<Receipt size={17} /></button></>}
    >
      <form id="baixa-form" className="collection-modal-form" onSubmit={confirmarBaixa}>
        {formError && <div className="alert error" role="alert">{formError}</div>}
        <div className="field"><label htmlFor="b-data">Data do pagamento</label><input id="b-data" type="date" value={baixaForm.pagoEm} onChange={e => setBaixaForm({ ...baixaForm, pagoEm: e.target.value })} /><small className="collection-optional">Em branco = hoje</small></div>
        <div className="field"><label htmlFor="b-valor">Valor pago (R$)</label><DinheiroInput id="b-valor" value={baixaForm.valorPago} onChange={v => setBaixaForm({ ...baixaForm, valorPago: v })} /></div>
        <div className="field"><label htmlFor="b-forma">Forma</label><Selecao id="b-forma" value={baixaForm.formaPagamento} onChange={e => setBaixaForm({ ...baixaForm, formaPagamento: e.target.value })}>{Object.entries(FORMAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao></div>
      </form>
    </Modal>}
  </div>;
}
