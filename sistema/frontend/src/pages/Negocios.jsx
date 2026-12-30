import { useEffect, useState, useId } from 'react';
import { api } from '../lib/api';
import { avisar } from '../lib/avisos';
import { PageHeader } from '../components/UI';
import DataTable from '../components/DataTable';
import Modal from '../components/Modal';
import Selecao from '../components/Selecao';
import { DecimalInput, DinheiroInput } from '../components/NumberFields';
import { bases, categorias, codigo, demonstrativo, baseTributavel, comissao, custo, estados, imposto, metodos, pagadores, resultado, tipos } from '../../../api/src/lib/negocio.mjs';
import './negocios.css';

const moeda = v => (v / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const endpoint = '/financeiro/negocios';
const hoje = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'America/Sao_Paulo' });
const opcoes = lista => Object.fromEntries(lista.map(i => [i.id, i.nome || i.codigo + ' · ' + i.endereco]));
const valores = { receita: 'Receita total', despesas: 'Despesas', impostos: 'Impostos', lucro: 'Lucro líquido', empresa: 'Líquido da empresa', executivo: 'Repasse líquido' };
const padrao = { baseImposto: 'empresa', status: 'andamento', tipo: 'locacao', percentual: 0, receitas: [], despesas: [] };

function Campo({ nome, options, value, onChange, tipo = 'text', required = true, disabled }) {
  const id = useId();
  const props = { id, value: value ?? '', required, disabled };
  const mudar = e => onChange(e.target.value);
  return <div className="field"><label htmlFor={id}>{nome}</label>
    {options ? <Selecao {...props} onChange={mudar}>{Object.entries(options).sort(([a], [b]) => a === '' ? -1 : b === '' ? 1 : 0).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Selecao>
      : tipo === 'dinheiro' ? <DinheiroInput {...props} onChange={onChange} />
        : tipo === 'decimal' ? <DecimalInput {...props} onChange={onChange} />
          : <input {...props} type={tipo} onChange={mudar} />}
  </div>;
}

function Ficha({ n, set, dados }) {
  const mudar = patch => set({ ...n, ...patch });
  const calculado = imposto(n);
  const resumo = demonstrativo({ ...n, despesas: n.despesas.map(d => d.automatico ? { ...d, valor: calculado / 100 } : d) });
  const nome = opcoes(dados.parceiros)[n.parceiroId] || 'Executivo';
  const temImposto = n.despesas.some(d => d.categoria === 'impostos');
  const incluirDespesa = (automatico = false) => mudar({ despesas: [...n.despesas, {
    categoria: automatico ? 'impostos' : 'planta', pagador: automatico && n.parceiroId ? 'rateio' : 'empresa',
    data: hoje(), status: 'pendente', automatico, valor: automatico ? calculado / 100 : '',
  }] });
  const original = dados.negocios.find(x => x.id === n.id);
  function lancamento(linha, i, lista) {
    const rec = lista === 'receitas';
    const travado = original?.[lista].some(x => x === linha && x.status === (rec ? 'recebido' : 'pago'));
    const editar = patch => mudar({ [lista]: n[lista].map((x, j) => j === i ? { ...linha, ...patch } : x) });
    const campo = (nome, k, tipo, options) => <Campo disabled={travado} nome={nome} tipo={tipo} options={options} value={linha[k]} onChange={v => editar({ [k]: v })} />;
    const rateio = custo(linha.automatico ? { ...linha, valor: calculado / 100 } : linha, n);
    return <section className="neg-linha" key={lista + i}>
      <div className="neg-titulo"><strong>{rec ? 'Receita' : 'Despesa'} {i+1} · {moeda(rec ? comissao(linha) : rateio.empresa + rateio.executivo)}</strong>
        {!travado && <button type="button" className="btn btn-ghost btn-sm" onClick={() => mudar({ [lista]: n[lista].filter((_, j) => j !== i) })}>Remover</button>}
      </div>
      {rec ? <>
        {campo('Descrição', 'descricao')}
        {campo('Cálculo da comissão', 'metodo', null, metodos(n.tipo))}
        {campo(linha.metodo === 'fixo' ? 'Valor fixo' : bases[n.tipo] + ' (R$)', 'base', 'dinheiro')}
        {linha.metodo !== 'fixo' && campo(linha.metodo === 'alugueis' ? 'Nº de aluguéis' : 'Comissão (%)', 'fator', 'decimal')}
      </> : <>
        <Campo nome="Categoria" disabled={travado} options={categorias} value={linha.categoria} onChange={categoria => editar({ categoria, automatico: false, ...(categoria !== 'impostos' ? { pagador: 'empresa' } : {}) })} />
        <Campo disabled={travado} nome="Valor (R$)" tipo="dinheiro" value={linha.automatico ? calculado / 100 : linha.valor} onChange={valor => editar({ valor, automatico: false })} />
        {linha.categoria === 'impostos' ? campo('Quem paga', 'pagador', null, n.parceiroId ? pagadores : { empresa: 'Empresa' }) : <p className="neg-nota">Despesa da empresa: não reduz o repasse ao executivo.</p>}
        {linha.categoria === 'impostos' && !travado && <button type="button" className="btn btn-outline" onClick={() => editar({ automatico: true })}>{linha.automatico ? 'Imposto automático' : 'Recalcular imposto'}</button>}
      </>}
      {campo(rec ? 'Vencimento' : 'Data', 'data', 'date')}
      {campo('Situação', 'status', null, rec ? { previsto: 'Previsto', recebido: 'Recebido' } : { pendente: 'A pagar', pago: 'Pago' })}
      {!rec && <small>Empresa {moeda(rateio.empresa)} · Executivo {moeda(rateio.executivo)}</small>}
    </section>;
  }
  return <>
    <Campo nome="Cliente" options={{ '': 'Selecione', ...opcoes(dados.empresas) }} value={n.empresaId} onChange={empresaId => mudar({ empresaId })} />
    <Campo nome="Imóvel" options={{ '': 'Selecione', ...opcoes(dados.imoveis) }} value={n.imovelId} onChange={imovelId => mudar({ imovelId })} />
    <Campo nome="Tipo de negócio" options={tipos} value={n.tipo} disabled={!!n.receitas.length} onChange={tipo => mudar({ tipo, aliquota: dados.taxas[tipo] ?? 0 })} />
    <Campo nome="Status" options={estados} value={n.status} onChange={status => mudar({ status })} />
    <Campo nome="Data de fechamento" tipo="date" required={n.status === 'fechado'} value={n.fechamento} onChange={fechamento => mudar({ fechamento })} />
    <Campo nome="Executivo comercial" required={false} options={{ '': 'Sem executivo', ...opcoes(dados.parceiros) }} disabled={n.despesas.some(d => d.status === 'pago' && d.pagador !== 'empresa')} value={n.parceiroId} onChange={parceiroId => mudar(parceiroId ? { parceiroId } : { parceiroId, percentual: 0, despesas: n.despesas.map(d => d.pagador === 'empresa' ? d : { ...d, pagador: 'empresa' }) })} />
    {n.parceiroId && <Campo nome="Executivo (%)" tipo="decimal" value={n.percentual} onChange={percentual => mudar({ percentual })} />}
    <p>Divisão da receita bruta · Empresa <strong>{Number((100 - Number(n.percentual)).toFixed(2))}%</strong> · Executivo <strong>{n.percentual || 0}%</strong></p>
    <div className="neg-titulo"><h3>Receitas</h3><button type="button" className="btn btn-outline btn-sm" onClick={() => mudar({ receitas: [...n.receitas, { descricao: 'Comissão de ' + bases[n.tipo].toLowerCase(), metodo: 'percentual', data: hoje(), status: 'previsto' }] })}>+ Receita / parcela</button></div>
    {n.receitas.map((r,i) => lancamento(r,i,'receitas'))}
    <div className="neg-titulo"><h3>Despesas e impostos</h3><button type="button" className="btn btn-outline btn-sm" onClick={() => incluirDespesa()}>+ Despesa</button></div>
    <Campo nome="Base do imposto" options={{ empresa: 'Receita da empresa', total: 'Receita total' }} value={n.baseImposto} onChange={baseImposto => mudar({ baseImposto })} />
    <small>Base de cálculo: {moeda(baseTributavel(n))}. A divisão da receita não altera a comissão contratada.</small>
    <Campo nome="Alíquota (%)" tipo="decimal" value={n.aliquota} onChange={aliquota => mudar({ aliquota })} />
    <div className="field"><span>Imposto calculado</span><strong>{moeda(calculado)}</strong>
      {!temImposto && calculado > 0 && <button type="button" className="btn btn-outline btn-sm" onClick={() => incluirDespesa(true)}>Lançar imposto</button>}
    </div>
    {n.despesas.map((d,i) => lancamento(d,i,'despesas'))}
    <section className="neg-resultado"><h3>Resultado do negócio</h3>
      {temImposto && calculado !== resumo.total.impostos && <p role="status">Imposto lançado diferente do calculado. Confira o valor manual antes de salvar.</p>}
      <p>A receita é dividida antes dos descontos. Só os impostos reduzem o repasse, conforme “Quem paga”; as demais despesas são da empresa.</p>
      {['total', 'empresa', ...(n.parceiroId ? ['executivo'] : [])].map(parte => <section key={parte}>
        <h4>{parte === 'total' ? 'Negócio' : parte === 'empresa' ? 'Empresa' : 'Executivo comercial · ' + nome}</h4>
        {['receita','impostos','despesas','lucro'].map(k => <div key={k}><span>{k === 'receita' ? 'Receita bruta' : k === 'lucro' && parte === 'executivo' ? 'Repasse líquido' : valores[k]}</span><strong>{moeda(resumo[parte][k])}</strong></div>)}
      </section>)}
    </section>
  </>;
}

export default function Negocios({ abrirHistorico }) {
  const [dados, setDados] = useState({ negocios: [], parceiros: [], empresas: [], imoveis: [], taxas: {} });
  const [form, setForm] = useState(null);
  const [taxas, setTaxas] = useState(null);
  const [erro, setErro] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [filtro, filtrar] = useState({ mes: '', tipo: '', parceiroId: '', status: '' });
  const mes = filtro.mes || hoje().slice(0,7);
  async function carregar() {
    try { setDados(await api(endpoint)); } catch (e) { setErro(e.message); } finally { setLoading(false); }
  }
  useEffect(() => { carregar(); }, []);
  function fechar() { setForm(null); setTaxas(null); setErro(''); }
  async function salvar(e) {
    e.preventDefault(); setBusy(true); setErro('');
    try {
      const sufixo = taxas ? '/aliquotas' : form.id ? '/' + form.id : '';
      await api(endpoint + sufixo, { method: sufixo ? 'PUT' : 'POST', body: JSON.stringify(taxas || form) });
      fechar(); avisar(taxas ? 'Alíquotas salvas.' : 'Negócio salvo.'); await carregar();
    } catch (err) { setErro(err.message); avisar(err.message); } finally { setBusy(false); }
  }
  const clientes = opcoes(dados.empresas);
  const locais = opcoes(dados.imoveis);
  const linhas = dados.negocios.filter(n => ['tipo','status','parceiroId'].every(k => !filtro[k] || String(n[k]) === filtro[k]) &&
    (!filtro.mes || [n.fechamento, ...n.receitas.map(r => r.data), ...n.despesas.map(d => d.data)].some(d => d?.startsWith(filtro.mes))))
    .map(n => ({ n, ...resultado(n, filtro.mes) }));
  const totais = { receber: 0, recebido: 0, pagar: 0, lucro: 0 };
  for (const l of linhas.filter(l => l.n.status !== 'cancelado')) {
    for (const k of ['receber','recebido','pagar']) totais[k] += l[k];
    totais.lucro += resultado(l.n, mes).lucro;
  }
  const colunas = [
    { id: 'codigo', header: 'Código', accessorFn: l => codigo(l.n), cell: ({row}) => <button className="btn btn-ghost btn-sm" onClick={() => setForm(row.original.n)}>{codigo(row.original.n)}</button> },
    { id: 'cliente', header: 'Cliente', accessorFn: l => clientes[l.n.empresaId] },
    { id: 'imovel', header: 'Imóvel', accessorFn: l => locais[l.n.imovelId] },
    { id: 'tipo', header: 'Tipo', accessorFn: l => tipos[l.n.tipo] },
    { id: 'status', header: 'Status', accessorFn: l => estados[l.n.status] },
    ...['receita','despesas','impostos','lucro','empresa','executivo'].map(k => ({ id: k, header: valores[k], accessorFn: l => l[k]/100, cell: ({row}) => moeda(row.original[k]) })),
  ];
  const novo = <button className="btn btn-primary" disabled={loading || !!(erro && !form && !taxas)} onClick={() => setForm({ ...padrao, aliquota: dados.taxas.locacao ?? 0 })}>Novo negócio</button>;
  return <div className="collection-page neg-page">
    <PageHeader title="Financeiro" description="Receitas, despesas e resultado por negócio. Clique no negócio para abrir a ficha." actions={<>
      <button className="btn btn-ghost" onClick={abrirHistorico}>Lançamentos avulsos</button>
      <button className="btn btn-outline" disabled={loading} onClick={() => setTaxas(Object.fromEntries(Object.keys(tipos).map(k => [k, dados.taxas[k] ?? 0])))}>Alíquotas</button>{novo}</>} />
    <div className="collection-stats neg-stats">{Object.entries({ receber: 'A receber', recebido: 'Recebido', pagar: 'A pagar', lucro: 'Lucro do mês · ' + mes.split('-').reverse().join('/') }).map(([k, label]) => <div key={k}><span><small>{label}</small><strong>{loading || (erro && !form && !taxas) ? '—' : moeda(totais[k])}</strong></span></div>)}</div>
    <section className="panel collection-panel">
      <DataTable onRowClick={l => setForm(l.n)} columns={colunas} data={linhas} exportName="negocios.csv" loading={loading} error={!form && !taxas ? erro : ''} emptyTitle="Nenhum negócio encontrado" emptyDescription="Cadastre um negócio ou ajuste os filtros." emptyAction={novo} searchPlaceholder="Buscar código, cliente ou imóvel..." toolbar={<>
        <label className="field neg-mes">{!filtro.mes && <span aria-hidden="true">Todos os meses</span>}<input type="month" aria-label="Mês do negócio" value={filtro.mes} onChange={e => filtrar({ ...filtro, mes: e.target.value })} /></label>
        {[['tipo','Todos os tipos', tipos], ['parceiroId','Todos os executivos',opcoes(dados.parceiros)], ['status','Todos os status', estados]].map(([k,label,opts]) => <Selecao key={k} aria-label={label} value={filtro[k]} onChange={e => filtrar({ ...filtro, [k]: e.target.value })}><option value="">{label}</option>{Object.entries(opts).map(([v,l]) => <option key={v} value={v}>{l}</option>)}</Selecao>)}
      </>} />
    </section>
    {(form || taxas) && <Modal wide title={taxas ? 'Alíquotas por tipo de negócio' : form.id ? codigo(form) : 'Novo negócio'} onClose={() => !busy && fechar()} footer={<><button className="btn btn-ghost" disabled={busy} onClick={fechar}>Cancelar</button><button className="btn btn-primary" type="submit" form="negocio" disabled={busy}>Salvar</button></>}>
      <form id="negocio" className="collection-modal-form" onSubmit={salvar}>
        {taxas ? <><p>Percentuais para novos negócios. Os já cadastrados mantêm a alíquota da ficha.</p>{Object.entries(tipos).map(([k,label]) => <Campo key={k} nome={label + ' (%)'} tipo="decimal" value={taxas[k]} onChange={v => setTaxas({ ...taxas, [k]: v })} />)}</> : <Ficha n={form} set={setForm} dados={dados} />}
        {erro && <div className="alert error" role="alert">{erro}</div>}
      </form>
    </Modal>}
  </div>;
}
