import { useCallback, useEffect, useMemo, useState } from 'react';
import Selecao from '../components/Selecao';
import { Link, useLocation } from 'react-router-dom';
import { Buildings, MapPin, PencilSimple, Plus, Storefront, Trash, UsersThree } from '@phosphor-icons/react';
import { api, fmtNum, getUser } from '../lib/api';
import Modal from '../components/Modal';
import { listaBairros } from '../lib/bairros';
import DataTable from '../components/DataTable';
import { Avatar, PageHeader, StatusBadge } from '../components/UI';
import './collections.css';

export default function Empresas() {
  const location = useLocation();
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [segmento, setSegmento] = useState('');
  const [excluindo, setExcluindo] = useState(null);
  const [erroExclusao, setErroExclusao] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const isAdmin = getUser()?.role === 'admin';
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setList(await api('/empresas')); } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load, location.key]);
  const segmentos = useMemo(() => [...new Set(list.map(e => e.segmento).filter(Boolean))].sort(), [list]);
  const filtered = useMemo(() => list.filter(e => !segmento || e.segmento === segmento), [list, segmento]);
  const columns = useMemo(() => [
    { id: 'empresa', header: 'Empresa', exportPdf: e => `Nome da Empresa: ${e.nome}\nCNPJ: ${e.cnpj || '—'}`, accessorFn: e => `${e.nome} ${e.cnpj || ''}`, cell: ({ row }) => <div className="collection-identity"><Avatar name={row.original.nome} /><span className="collection-cell-stack"><Link className="collection-title-link" to={`/empresas/${row.original.id}/editar`} state={{ backgroundLocation: location }}>Nome da Empresa: {row.original.nome}</Link><small>CNPJ: {row.original.cnpj || '—'}</small></span></div> },
    { accessorKey: 'segmento', header: 'Segmento', cell: ({ getValue }) => getValue() ? <span className="collection-tag">{getValue()}</span> : <span className="muted">Não informado</span> },
    { id: 'contato', header: 'Contato', exportPdf: e => `Nome: ${e.contatoNome || '—'}\nE-mail: ${e.email || '—'}\nTelefone: ${e.telefone || '—'}`, exportValue: e => `Nome: ${e.contatoNome || '—'} | Email: ${e.email || '—'} | Telefone: ${e.telefone || '—'}`, accessorFn: e => `${e.contatoNome || ''} ${e.email || ''} ${e.telefone || ''}`, cell: ({ row }) => <span className="collection-cell-stack"><span>Nome: {row.original.contatoNome || '—'}</span><small>E-mail: {row.original.email || '—'}</small><small>Telefone: {row.original.telefone || '—'}</small></span> },
    { accessorKey: 'contatoCargo', header: 'Cargo' },
    { id: 'area', header: 'Premissas', exportValue: e => e.areaMinima == null && e.areaMaxima == null ? '—' : `${fmtNum(e.areaMinima)} – ${fmtNum(e.areaMaxima)} m²`, accessorFn: e => `${e.areaMinima || ''} ${e.areaMaxima || ''}`, cell: ({ row }) => <span className="collection-nowrap">{row.original.areaMinima || row.original.areaMaxima ? `${fmtNum(row.original.areaMinima)} – ${fmtNum(row.original.areaMaxima)} m²` : '—'}</span> },
    { accessorKey: 'regioesInteresse', header: 'Regiões de Interesse', exportValue: e => listaBairros(e.regioesInteresse).join(', '), cell: ({ getValue }) => { const b = listaBairros(getValue()); return b.length ? <span className="collection-bairros" title={b.join(', ')}>{b.slice(0, 3).map(n => <span key={n} className="collection-tag">{n}</span>)}{b.length > 3 && <small>+{b.length - 3}</small>}</span> : <span className="muted">—</span>; } },
    { accessorKey: 'status', header: 'Status', cell: ({ getValue }) => <StatusBadge status={getValue()} label={getValue() === 'ativo' ? 'Ativa' : getValue() === 'inativo' ? 'Inativa' : getValue()} /> },
    { id: 'operacoes', header: 'Ações das operações', accessorFn: e => e._count?.oportunidades || 0, cell: ({ row, getValue }) => <Link className="collection-title-link" to={`/oportunidades?empresaId=${row.original.id}`}>{getValue() === 0 ? 'Nenhuma' : getValue() === 1 ? '1 ação' : `${getValue()} ações`}</Link> },
    { id: 'acoes', header: '', enableSorting: false, enableHiding: false, cell: ({ row }) => <div className="collection-row-actions"><Link className="icon-button" to={`/empresas/${row.original.id}/editar`} state={{ backgroundLocation: location }} aria-label={`Editar ${row.original.nome}`}><PencilSimple size={18} /></Link>{isAdmin && <button className="icon-button collection-delete" aria-label={`Excluir ${row.original.nome}`} onClick={() => { setErroExclusao(''); setExcluindo(row.original); }}><Trash size={18} /></button>}</div> },
  ], [location, isAdmin]);
  async function excluir() {
    setOcupado(true); setErroExclusao('');
    try { await api(`/empresas/${excluindo.id}`, { method: 'DELETE' }); setExcluindo(null); await load(); }
    catch (e) { setErroExclusao(e.message); } finally { setOcupado(false); }
  }
  const count = value => loading || error ? '—' : value;
  return <div className="collection-page">
    <PageHeader eyebrow="Cadastros" title="Clientes" description="Redes e operadoras, empresas, investidores e demais interessados." actions={<Link className="btn btn-gold" to="/empresas/nova" state={{ backgroundLocation: location }}><Plus size={18} weight="bold" /> Nova empresa</Link>} />
    <div className="collection-stats"><div><span className="collection-stat-icon"><Buildings size={21} /></span><span><small>Empresas cadastradas</small><strong>{count(list.length)}</strong></span></div><div><span className="collection-stat-icon is-green"><UsersThree size={21} /></span><span><small>Relacionamentos ativos</small><strong>{count(list.filter(e => e.status === 'ativo').length)}</strong></span></div><div><span className="collection-stat-icon is-gold"><Storefront size={21} /></span><span><small>Segmentos de atuação</small><strong>{count(segmentos.length)}</strong></span></div></div>
    <section className="panel collection-panel"><div className="collection-section-head"><div><h2>Sua rede de negócios</h2><p>Perfis de expansão e contatos em um só lugar.</p></div><span className="collection-section-symbol"><MapPin size={20} /></span></div>
      <DataTable columns={columns} data={filtered} loading={loading} error={error} searchPlaceholder="Buscar empresa, segmento ou contato..." exportName="empresas.csv" exportLineHeight={1.45} emptyAction={<Link className="btn btn-primary btn-sm" to="/empresas/nova" state={{ backgroundLocation: location }}><Plus size={16} /> Nova empresa</Link>} emptyTitle="Nenhuma empresa encontrada" emptyDescription="Cadastre uma empresa com as premissas (área e bairros) para cruzar com o portfólio." toolbar={<><Selecao aria-label="Filtrar segmento" value={segmento} onChange={e => setSegmento(e.target.value)}><option value="">Todos os segmentos</option>{segmentos.map(s => <option key={s}>{s}</option>)}</Selecao>{segmento && <button className="btn btn-ghost btn-sm" onClick={() => setSegmento('')}>Limpar filtro</button>}{error && <button className="btn btn-ghost btn-sm" onClick={load}>Tentar novamente</button>}</>} />
    </section>
    {excluindo && <Modal title="Excluir cliente?" description={excluindo.nome} onClose={() => !ocupado && setExcluindo(null)} footer={<><button className="btn btn-ghost" disabled={ocupado} onClick={() => setExcluindo(null)}>Cancelar</button>{!erroExclusao && <button className="btn btn-danger" disabled={ocupado} onClick={excluir}>{ocupado ? 'Excluindo...' : 'Excluir'}</button>}</>}>
      <div className="collection-modal-form">{erroExclusao ? <div className="alert error" role="alert">{erroExclusao}</div> : <p>O cadastro será apagado. Clientes com ações das operações não podem ser excluídos: edite e marque como inativo para preservar o histórico.</p>}</div>
    </Modal>}
  </div>;
}
