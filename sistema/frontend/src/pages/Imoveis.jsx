import { caminhoAtivo, categorias as CATEGORIAS, ehTerreno } from '../lib/ativos';
import { useCallback, useEffect, useMemo, useState } from 'react';
import Selecao from '../components/Selecao';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { ArrowRight, Buildings, CheckCircle, Handshake, Plus } from '@phosphor-icons/react';
import { api, fmtMoney, fmtNum, STATUS, TIPOS_IMOVEL } from '../lib/api';
import DataTable from '../components/DataTable';
import { PageHeader, StatusBadge } from '../components/UI';
import './collections.css';

const statusDocumentos = i => [...(ehTerreno(i.categoria) ? ['pre_analise'] : []), 'planta', 'inteligencia', 'rgi', 'avcb', 'iptu_doc', ...(Number(i.condominio) > 0 ? ['convencao'] : [])].every(tipo => i.documentos?.some(d => d.tipo === tipo)) ? 'Completa' : 'Pendente';

export default function Imoveis({ terrenos = false }) {
  const base = terrenos ? '/terrenos' : '/imoveis';
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get('status') || '';
  const [list, setList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [status, setStatus] = useState(statusParam && STATUS[statusParam] ? statusParam : '');
  const [tipo, setTipo] = useState('');
  const [categoria, setCategoria] = useState('');
  const load = useCallback(async () => {
    setLoading(true); setError('');
    try { setList(await api(base)); } catch (e) { setError(e.message); } finally { setLoading(false); }
  }, [base]);
  useEffect(() => { load(); }, [load, location.key]);
  useEffect(() => {
    const next = statusParam && STATUS[statusParam] ? statusParam : '';
    setStatus(next);
  }, [statusParam]);
  const updateStatus = (value) => {
    setStatus(value);
    const next = new URLSearchParams(searchParams);
    if (value) next.set('status', value); else next.delete('status');
    setSearchParams(next, { replace: true });
  };
  const filtered = useMemo(() => list.filter(i =>
    (!status || i.status === status) && (!tipo || i.tipo === tipo) && (!categoria || i.categoria === categoria)
  ), [list, status, tipo, categoria]);
  const columns = useMemo(() => [
    { id: 'imovel', header: terrenos ? 'Terreno' : 'Imóvel', accessorFn: i => `${i.codigo} ${i.titulo || ''} ${i.endereco} ${i.numero || ''} ${i.bairro || ''}`, cell: ({ row }) => {
      const i = row.original;
      return <Link className="collection-property" to={caminhoAtivo(i)}>
        {i.fotos?.[0] ? <img className="collection-property-photo" src={`/uploads/${i.fotos[0].arquivo}`} alt="" loading="lazy" /> : <span className="collection-property-photo is-placeholder"><Buildings size={25} weight="light" /></span>}
        <span className="collection-cell-stack"><span className="collection-code">{i.codigo}</span><strong>{i.endereco}{i.numero ? `, ${i.numero}` : ''}</strong><small>{i.bairro || 'Bairro não informado'}</small></span>
      </Link>;
    } },
    { accessorKey: 'categoria', header: 'Categoria', exportValue: i => CATEGORIAS[i.categoria] || i.categoria, cell: ({ getValue }) => getValue() ? <span className="collection-tag">{CATEGORIAS[getValue()] || getValue()}</span> : <span className="muted">—</span> },
    { id: 'localizacao', header: 'Localização', accessorFn: i => `${i.cidade}/${i.uf}`, cell: ({ row }) => <span className="collection-cell-stack"><span>{row.original.cidade}</span><small>{row.original.uf}</small></span> },
    { accessorKey: 'areaTotal', header: terrenos ? 'Área total' : 'ABL', exportPdf: i => i.areaTotal == null ? '—' : fmtNum(i.areaTotal, 'm²'), exportValue: i => i.areaTotal == null ? '' : Number(i.areaTotal), cell: ({ getValue }) => <span className="collection-nowrap">{fmtNum(getValue(), 'm²')}</span> },
    { id: 'custo', header: 'Investimento', exportPdf: i => fmtMoney(i.tipo === 'venda' ? Number(i.precoVenda || 0) : [i.aluguel, i.condominio, i.iptu].reduce((n, v) => n + Number(v || 0), 0)), accessorFn: i => i.tipo === 'venda' ? Number(i.precoVenda || 0) : [i.aluguel, i.condominio, i.iptu].reduce((n, v) => n + Number(v || 0), 0), cell: ({ row, getValue }) => <span className="collection-cell-stack"><strong className="collection-money">{fmtMoney(getValue())}</strong><small>{row.original.tipo === 'venda' ? 'Valor de venda' : 'Custo mensal total'}</small></span> },
    { id: 'documentacao', header: 'Documentação', exportValue: statusDocumentos, cell: ({ row }) => statusDocumentos(row.original) },
    { accessorKey: 'status', header: 'Status', exportValue: i => STATUS[i.status] || i.status, cell: ({ getValue }) => <StatusBadge status={getValue()} label={STATUS[getValue()]} /> },
    { id: 'acoes', header: '', enableSorting: false, enableHiding: false, cell: ({ row }) => <Link className="icon-button" to={caminhoAtivo(row.original)} aria-label={`Abrir imóvel ${row.original.codigo}`}><ArrowRight size={18} /></Link> },
  ], [terrenos]);
  const count = value => loading || error ? '—' : value;

  return <div className="collection-page">
    <PageHeader eyebrow="Portfólio imobiliário" title={terrenos ? 'Terrenos' : 'Imóveis'} description="Os melhores endereços para o próximo grande negócio." actions={<Link className="btn btn-gold" to={base + "/novo/cadastro"} state={{ backgroundLocation: location }}><Plus size={18} weight="bold" /> {terrenos ? 'Novo terreno' : 'Novo imóvel'}</Link>} />
    <div className="collection-stats">
      <div><span className="collection-stat-icon"><Buildings size={21} /></span><span><small>{terrenos ? 'Terrenos' : 'Imóveis'} no portfólio</small><strong>{count(list.length)}</strong></span></div>
      <div><span className="collection-stat-icon is-green"><CheckCircle size={21} /></span><span><small>Disponíveis</small><strong>{count(list.filter(i => i.status === 'disponivel').length)}</strong></span></div>
      <div><span className="collection-stat-icon is-gold"><Handshake size={21} /></span><span><small>Em análise</small><strong>{count(list.filter(i => i.status === 'em_analise').length)}</strong></span></div>
    </div>
    <section className="panel collection-panel">
      <div className="collection-section-head">
        <div><h2>Seu portfólio</h2><p>Consulte, organize e encontre o imóvel certo.</p></div>
      </div>
      <DataTable columns={columns} data={filtered} loading={loading} error={error} searchPlaceholder={terrenos ? 'Buscar terreno, código ou bairro...' : 'Buscar imóvel, código ou bairro...'} exportName={terrenos ? 'terrenos.csv' : 'imoveis.csv'} emptyAction={<Link className="btn btn-primary btn-sm" to={base + "/novo/cadastro"} state={{ backgroundLocation: location }}><Plus size={16} /> {terrenos ? 'Novo terreno' : 'Novo imóvel'}</Link>} emptyTitle={terrenos ? 'Nenhum terreno encontrado' : 'Nenhum imóvel encontrado'} emptyDescription="Ajuste os filtros ou faça um cadastro para começar." toolbar={<>
        <Selecao aria-label="Filtrar por categoria" value={categoria} onChange={e => setCategoria(e.target.value)}><option value="">Todas as categorias</option>{Object.entries(CATEGORIAS).filter(([k]) => ehTerreno(k) === terrenos).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao>
        <Selecao aria-label="Filtrar por tipo de negócio" value={tipo} onChange={e => setTipo(e.target.value)}><option value="">Todos os negócios</option>{Object.entries(TIPOS_IMOVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao>
        <Selecao aria-label="Filtrar por status" value={status} onChange={e => updateStatus(e.target.value)}><option value="">Todos os status</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao>
        {(status || tipo || categoria) && <button className="btn btn-ghost btn-sm" onClick={() => { updateStatus(''); setTipo(''); setCategoria(''); }}>Limpar filtros</button>}
        {error && <button className="btn btn-ghost btn-sm" onClick={load}>Tentar novamente</button>}
      </>} />
    </section>
  </div>;
}
